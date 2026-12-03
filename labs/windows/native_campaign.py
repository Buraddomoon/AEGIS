"""One Windows campaign in an explicitly provisioned disposable controller database."""

import argparse
import json
from pathlib import Path
from secrets import token_urlsafe
from uuid import uuid4

from aegis.config import settings
from aegis.db import engine, session_factory
from aegis.domain.validation import digest
from aegis.integrations.windows_telemetry import Observation, matches
from aegis.lab_runner.protocol import WindowsJobView
from aegis.main import app
from aegis.models import CampaignRun, Laboratory, RunnerDispatch, User
from aegis.security import hasher
from aegis.seed import seed
from aegis.windows_labs import DEFINITION_ID
from aegis.worker import claim_next, process_run
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text
from sqlalchemy.engine import make_url


def body(response, expected):
    if response.status_code != expected:
        raise RuntimeError(f"Falha em {response.request.url.path}: HTTP {response.status_code}.")
    return response.json()


def login(client, role, password):
    result = body(
        client.post("/api/v1/auth/login", json={"username": role, "password": password}), 200
    )
    client.headers["x-csrf-token"] = result["csrf_token"]


def verify_evidence(detail):
    (row,) = detail["executions"]
    if detail["state"] != "COMPLETED" or row["runner_cleanup"] is None:
        raise RuntimeError(
            "Execução ou cleanup Windows ainda não comprovados. Preserve a tentativa."
        )
    view = WindowsJobView.model_validate(row["runner_cleanup"]["content"])
    (received,) = row["events"]
    observation = Observation.model_validate(received["raw"])
    verifier = {
        "computer": detail["scope"]["telemetry"]["computer"],
        "executor_sid": detail["scope"]["telemetry"]["executor_sid"],
    }
    if not matches(observation, view, **verifier):
        raise RuntimeError("Evento 4663 original não corresponde ao recibo e ativo.")
    if matches(observation.model_copy(update={"object_name": str(uuid4())}), view, **verifier):
        raise RuntimeError("O filtro aceitou a negativa de correlação.")
    if (
        detail["synthetic"]
        or detail["scope"]["mode"] != "windows"
        or received["kind"] != "telemetry"
        or received["rule_id"] is not None
        or received["sha256"] != digest(received["raw"])
        or received["synthetic"]
        or row["result"]["outcome"] != "INCONCLUSIVE"
        or row["result"]["alerts_available"]
        or not row["result"]["telemetry_available"]
        or any(link["event_id"] != received["id"] for link in row["evidence"])
        or view.state != "SUCCEEDED"
        or view.cleanup_state != "CLEANED"
        or view.receipt.artifact_bytes != 43
    ):
        raise RuntimeError("Resultado ou cleanup divergiu da prova esperada.")
    for key in ("runner_dispatch", "runner_receipt", "runner_cleanup"):
        record = row[key]
        value = record["spec"] if key == "runner_dispatch" else record["content"]
        expected = record["spec_hash"] if key == "runner_dispatch" else record["sha256"]
        if digest(value) != expected:
            raise RuntimeError("Integridade do registro de execução divergiu.")
    return {
        "state": detail["state"],
        "verdict": row["result"]["outcome"],
        "cleanup": view.cleanup_state,
        "synthetic": detail["synthetic"],
        "artifact_bytes": view.receipt.artifact_bytes,
        "event_id": observation.event_id,
        "negative_correlation": True,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", type=Path, required=True)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--confirm-one-effect", action="store_true")
    action.add_argument("--verify-existing", action="store_true")
    arguments = parser.parse_args()
    if arguments.verify_existing:
        print(
            json.dumps(verify_evidence(json.loads(arguments.evidence.read_text(encoding="utf-8"))))
        )
        return
    database = make_url(settings().database_url)
    if (
        database.host != "127.0.0.1"
        or database.database != "windows32"
        or database.username != "windows32"
    ):
        raise RuntimeError("Controlador exige banco descartável próprio da #32 em loopback.")
    if arguments.evidence.exists():
        raise RuntimeError("Evidência anterior presente. Preserve-a e não repita a campanha.")
    with engine().connect() as connection:
        if connection.scalar(text("SELECT to_regclass('public.alembic_version')")):
            raise RuntimeError("Banco controlador já utilizado. Preserve o estado da tentativa.")
    command.upgrade(Config("alembic.ini"), "head")
    passwords = {role: token_urlsafe(30) for role in ("administrator", "operator")}
    with session_factory()() as db:
        for role, password in passwords.items():
            db.add(User(username=role, role=role, password_hash=hasher.hash(password), active=True))
        db.flush()
        seed(db)
        db.commit()

    options = {"headers": {"x-aegis-request": "browser"}, "base_url": settings().public_origin}
    with TestClient(app, **options) as admin, TestClient(app, **options) as operator:
        login(admin, "administrator", passwords["administrator"])
        login(operator, "operator", passwords["operator"])
        profile = body(admin.get("/api/v1/labs/windows/connection"), 200)
        confirm = {"confirm": True}
        lab_id, asset_id = profile["laboratory_id"], profile["asset_id"]
        lab_route = f"/api/v1/labs/{lab_id}"
        body(
            admin.post(
                "/api/v1/labs/windows/register",
                json={
                    **confirm,
                    "configuration_hash": profile["configuration_hash"],
                },
            ),
            201,
        )
        preflight = body(admin.post(lab_route + "/preflight", json=confirm), 200)
        if not preflight["success"]:
            raise RuntimeError(
                "Preflight Windows não confirmou a identidade. Nenhum efeito solicitado."
            )
        body(admin.patch(lab_route + "/authorization", json={"authorized": True}), 200)
        campaign = body(
            operator.post(
                "/api/v1/campaigns",
                json={
                    "name": "Primeiro marcador Windows",
                    "objective": "Observar uma escrita benigna própria.",
                    "laboratory_id": lab_id,
                    "asset_id": asset_id,
                    "test_ids": [DEFINITION_ID],
                },
            ),
            201,
        )
        run = body(
            operator.post(
                f"/api/v1/campaigns/{campaign['id']}/runs",
                json={
                    "idempotency_key": uuid4().hex,
                },
            ),
            201,
        )
        run_id = run["id"]
        run_route = f"/api/v1/executions/{run_id}"
        body(
            admin.post(
                run_route + "/approve",
                json={
                    "confirm_scope_hash": run["scope_hash"],
                    "validity_minutes": 2,
                    "max_duration_seconds": 60,
                    "confirm_real_execution": True,
                },
            ),
            200,
        )
        with arguments.evidence.open("x", encoding="utf-8") as stream:
            json.dump(
                {"stage": "authorized", "run_id": run_id, "scope_hash": run["scope_hash"]}, stream
            )
        body(operator.post(run_route + "/start", json=confirm), 200)
        if claim_next() != run_id:
            raise RuntimeError("O worker não adquiriu a execução Windows aprovada.")
        process_run(run_id)
        detail = body(admin.get(run_route), 200)
        arguments.evidence.write_text(
            json.dumps(detail, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        body(admin.patch(lab_route + "/authorization", json={"authorized": False}), 200)
        for client in (operator, admin):
            result = client.post("/api/v1/auth/logout")
            if result.status_code not in (200, 204):
                raise RuntimeError("Sessão própria ainda não encerrada.")
        with session_factory()() as db:
            for user in db.scalars(select(User)):
                user.active = False
            counts = [
                db.scalar(select(func.count()).select_from(table))
                for table in (CampaignRun, RunnerDispatch)
            ]
            still_reserved = db.get(Laboratory, lab_id).active_run_id is not None
            db.commit()
        verified = verify_evidence(detail)
        if counts != [1, 1] or still_reserved:
            raise RuntimeError("Contagem ou reserva do ensaio divergiu.")
        print(json.dumps({**verified, "runs": counts[0], "dispatches": counts[1]}))


if __name__ == "__main__":
    main()
