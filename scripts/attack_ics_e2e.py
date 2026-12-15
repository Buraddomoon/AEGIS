"""Browse both ATT&CK domains in an isolated Demo without starting a worker."""

import json
import os
import secrets
import subprocess
import sys
import time
import urllib.request
import uuid
from pathlib import Path

from aegis.config import settings
from aegis.domain.validation import digest
from aegis.models import User
from aegis.security import hasher
from aegis.seed import seed
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

TABLES = (
    "attack_catalog_releases",
    "attack_catalog_state",
    "attack_techniques",
    "campaigns",
    "campaign_runs",
    "test_executions",
    "approvals",
    "validation_results",
    "detection_evidence",
    "scheduled_reports",
)


def inventory(engine):
    with engine.connect() as db:
        return {
            table: digest(
                list(
                    db.scalars(
                        text(f"SELECT to_jsonb(entry)::text FROM {table} AS entry ORDER BY 1")
                    )
                )
            )
            for table in TABLES
        }


def wait_ready(origin, api):
    for _ in range(80):
        if api.poll() is not None:
            break
        try:
            with urllib.request.urlopen(origin + "/api/v1/health/live", timeout=1) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(0.15)
    raise RuntimeError("API de teste indisponível; consulte api.log no diretório do ensaio")


def main():
    if not os.environ.get("DATABASE_URL") or not os.environ.get("REDIS_URL"):
        raise RuntimeError("Configure o PostgreSQL e o Redis descartáveis do ensaio")
    root = Path(__file__).resolve().parents[1]
    schema = "aegis_ics_" + uuid.uuid4().hex
    output = root / ".local/issue-40" / schema
    output.mkdir(parents=True, mode=0o700)
    os.chdir(root)
    origin = "http://localhost:19442"
    username, password = "aegis-ics-" + uuid.uuid4().hex[:12], secrets.token_urlsafe(24)
    configuration = settings()
    engine = create_engine(configuration.database_url)
    scoped = engine.url.set(query={"options": f"-csearch_path={schema}"}).render_as_string(
        hide_password=False
    )
    test_engine = create_engine(scoped)
    env = {
        **os.environ,
        "DATABASE_URL": scoped,
        "REDIS_URL": configuration.redis_url.rsplit("/", 1)[0] + "/13",
        "PUBLIC_ORIGIN": origin,
    }
    with engine.begin() as db:
        db.execute(text(f'CREATE SCHEMA "{schema}"'))
    try:
        configuration.database_url = scoped
        command.upgrade(Config("alembic.ini"), "head")
        with Session(test_engine) as db:
            seed(db)
            db.add(
                User(username=username, password_hash=hasher.hash(password), role="administrator")
            )
            db.commit()
        before = inventory(test_engine)
        with (output / "api.log").open("w") as log:
            with subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "aegis.main:app",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    "19442",
                ],
                env=env,
                stdout=log,
                stderr=log,
            ) as api:
                try:
                    wait_ready(origin, api)
                    subprocess.run(
                        ["node", "attack-ics-e2e.mjs"],
                        input=json.dumps(
                            {
                                "username": username,
                                "password": password,
                                "origin": origin,
                                "output": str(output),
                            }
                        ),
                        text=True,
                        cwd=root / "apps/web",
                        env=env,
                        check=True,
                        timeout=90,
                    )
                    assert before == inventory(test_engine)
                finally:
                    if api.poll() is None:
                        api.terminate()
                        try:
                            api.wait(timeout=8)
                        except subprocess.TimeoutExpired:
                            api.kill()
        print(
            json.dumps({"schema": schema, "tables_unchanged": list(before), "output": str(output)})
        )
    finally:
        test_engine.dispose()
        with engine.begin() as db:
            db.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()
        print(f"Schema descartável removido: {schema}")


if __name__ == "__main__":
    main()
