"""Host-only preview and separately authorized GitHub check publication."""

import argparse
import getpass
import hmac
import json
import re
import warnings

import httpx
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from aegis import cicd_api, workspace_db
from aegis.config import require_normal_operation
from aegis.db import session_factory
from aegis.domain.validation import digest
from aegis.integrations.github_ci import Policy, load_policy
from aegis.models import AuditEvent, CampaignRun, User, now
from aegis.security import audit

API = "https://api.github.com"
INTENT = "github_ci.check_intent"
PUBLISHED = "github_ci.check_published"


def installation_client(token: str) -> httpx.Client:
    # Installation tokens are opaque. Check only that they fit an HTTP header.
    if not token or not token.isascii() or not token.isprintable() or " " in token:
        raise HTTPException(422, "Token de instalação inválido.")
    return httpx.Client(
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2026-03-10",
        },
        timeout=5,
        trust_env=False,
        follow_redirects=False,
    )


def plan(db: Session, run: CampaignRun, policy: Policy) -> dict:
    actor = db.get(User, policy.responsible_id)
    if (
        policy.expires_at <= now()
        or workspace_db.role(db, actor, policy.workspace_id) not in ("operator", "administrator")
        or cicd_api.linked_event(db, policy) is None
    ):
        raise HTTPException(409, "Publicação CI/CD sem escopo vigente e vinculado.")
    result = cicd_api.result(db, run, policy)
    if "conclusion" not in result:
        raise HTTPException(409, "A execução vinculada ainda não terminou.")
    return {
        "format": "aegis-github-check/1",
        "repository_id": policy.repository_id,
        "destination": f"{API}/repos/{policy.repository}/check-runs",
        "policy_expires_at": policy.expires_at.isoformat(),
        "report_sha256": result["report_sha256"],
        "payload": {
            "name": "ÆGIS Demo regression",
            "head_sha": policy.commit,
            "external_id": run.id,
            "status": "completed",
            "conclusion": result["conclusion"],
            "output": {
                "title": "Validação sintética ÆGIS",
                "summary": "mode=demo, synthetic=true. Resultado limitado à simulação aprovada.",
            },
        },
    }


def response_data(response: httpx.Response, status: int) -> dict:
    if response.status_code == status:
        try:
            data = response.json()
            if isinstance(data, dict):
                return data
        except ValueError:
            pass
    raise HTTPException(502, f"Resposta inesperada da API GitHub (HTTP {response.status_code}).")


def publish(policy: Policy, authorized_sha256: str, client: httpx.Client) -> int:
    with session_factory()() as db:
        run = cicd_api.lock_run(db, policy)
        document = plan(db, run, policy)
        if not hmac.compare_digest(digest(document), authorized_sha256):
            raise HTTPException(409, "Hash do plano diverge da publicação autorizada.")
        if db.scalar(
            select(AuditEvent.id)
            .where(
                AuditEvent.workspace_id == policy.workspace_id,
                AuditEvent.action == INTENT,
                AuditEvent.resource_id == run.id,
            )
            .limit(1)
        ):
            raise HTTPException(409, "Tentativa anterior registrada. Reconcilie pelo external_id.")
        if policy != load_policy():
            raise HTTPException(409, "Política CI/CD mudou desde a revisão.")
        installation = response_data(client.get(f"{API}/installation/repositories"), 200)
        match installation:
            case {"total_count": 1, "repositories": [{"id": repo_id, "full_name": repo_name}]} if (
                repo_id == policy.repository_id and repo_name == policy.repository
            ):
                pass
            case _:
                raise HTTPException(
                    409, "A instalação GitHub deve acessar somente o repositório revisado."
                )
        if policy.expires_at <= now() or policy != load_policy():
            raise HTTPException(409, "Política CI/CD mudou ou expirou antes da publicação.")
        audit(db, policy.responsible_id, INTENT, run.id, plan_sha256=authorized_sha256)
        db.commit()

        # GitHub does not guarantee idempotency for creation. The committed
        # intent survives a lost response, process failure or a receipt failure.
        check = response_data(client.post(document["destination"], json=document["payload"]), 201)
        check_id = check.get("id")
        if (
            type(check_id) is not int
            or check_id <= 0
            or any(
                check.get(field) != document["payload"][field]
                for field in ("head_sha", "external_id", "name", "status", "conclusion")
            )
        ):
            raise HTTPException(
                502, "Comprovante do check GitHub divergente. Reconcilie pelo external_id."
            )
        audit(
            db,
            policy.responsible_id,
            PUBLISHED,
            run.id,
            plan_sha256=authorized_sha256,
            check_id=check_id,
        )
        db.commit()
        return check_id


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["plan", "publish"])
    parser.add_argument("--authorized-sha256")
    args = parser.parse_args()
    approved = args.authorized_sha256
    if args.action == "publish" and (
        approved is None or not re.fullmatch(r"[0-9a-f]{64}", approved)
    ):
        parser.error("Informe --authorized-sha256 com o hash revisado.")
    try:
        require_normal_operation()
        policy = load_policy()
        if args.action == "plan":
            with session_factory()() as db:
                document = plan(db, cicd_api.lock_run(db, policy), policy)
            print(json.dumps({"plan": document, "sha256": digest(document)}, ensure_ascii=False))
            return
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            token = getpass.getpass("Token de instalação GitHub App: ")
        with installation_client(token) as client:
            print(json.dumps({"check_id": publish(policy, approved, client)}))
    except HTTPException as error:
        raise SystemExit(str(error.detail)) from None
    except (getpass.GetPassWarning, EOFError):
        raise SystemExit("A publicação exige um terminal com entrada protegida.") from None
    except SQLAlchemyError:
        raise SystemExit(
            "Falha no banco. Confira a auditoria antes de qualquer nova ação."
        ) from None
    except httpx.HTTPError:
        raise SystemExit(
            "Transporte GitHub falhou. Confira a auditoria antes de qualquer nova ação."
        ) from None


if __name__ == "__main__":
    main()
