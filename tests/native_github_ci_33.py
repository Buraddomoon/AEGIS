"""One isolated synthetic run and one explicitly authorized GitHub Check Run."""

import json
import os
import re
import socket
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from threading import Thread

import httpx
import uvicorn
from aegis import cicd_api, github_check, worker
from aegis.config import settings
from aegis.db import session_factory
from aegis.domain.validation import digest
from aegis.integrations.github_ci import EventTarget, Policy, load_policy
from aegis.main import app
from aegis.models import LEGACY_WORKSPACE_ID, now
from test_github_ci_contract import event_body, reviewed_policy, signature
from test_github_ci_flow import audit_rows

REPOSITORY = "Buraddomoon/AEGIS"
REPOSITORY_ID = 1427417400
REF = "refs/heads/codex/issue-33-acceptance"


@contextmanager
def loopback() -> Iterator[httpx.Client]:
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        server = uvicorn.Server(
            uvicorn.Config(app, lifespan="off", ws="none", access_log=False, log_level="warning")
        )
        thread = Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 10
            while not server.started and thread.is_alive() and time.monotonic() < deadline:
                time.sleep(0.05)
            assert server.started, "Disposable API did not start"
            with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False) as client:
                yield client
        finally:
            server.should_exit = True
            thread.join(timeout=10)
            assert not thread.is_alive(), "Disposable API did not stop"


def create_policy(admin, tmp_path: Path, monkeypatch, commit: str) -> Policy:
    coordinates = EventTarget(
        repository_id=REPOSITORY_ID, repository=REPOSITORY, event="push", ref=REF, commit=commit
    )
    lab = admin.get("/api/v1/labs").json()["items"][0]
    campaign = admin.post(
        "/api/v1/campaigns",
        json={
            "name": "Aceite sintético CI/CD #33",
            "objective": "Verificar um Check Run de uma única regressão sintética.",
            "laboratory_id": lab["id"],
            "test_ids": ["demo-shell"],
        },
    )
    assert campaign.status_code == 201
    campaign_id = campaign.json()["id"]
    requested = admin.post(
        f"/api/v1/campaigns/{campaign_id}/runs",
        json={"idempotency_key": coordinates.run_key()},
    )
    assert requested.status_code == 201
    run = requested.json()
    approved = admin.post(
        f"/api/v1/executions/{run['id']}/approve",
        json={
            "confirm_scope_hash": run["scope_hash"],
            "validity_minutes": 5,
            "max_duration_seconds": 60,
        },
    )
    assert approved.status_code == 200
    path = tmp_path / "github-policy.json"
    path.touch(mode=0o600)
    path.write_text(
        json.dumps(
            {
                **reviewed_policy(now()),
                **coordinates.coordinates(),
                "workspace_id": LEGACY_WORKSPACE_ID,
                "campaign_id": campaign_id,
                "run_id": run["id"],
                "approval_id": approved.json()["id"],
                "responsible_id": run["requested_by"],
                "scope_hash": run["scope_hash"],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(settings(), "github_ci_policy", path)
    return load_policy()


def test_one_approved_demo_regression(admin, tmp_path, monkeypatch):
    mode = os.environ["AEGIS_33_MODE"]
    assert mode in {"live", "offline"}
    commit = os.environ["GITHUB_SHA"]
    if mode == "live":
        assert os.environ["GITHUB_REPOSITORY"] == REPOSITORY
        assert os.environ["GITHUB_REPOSITORY_ID"] == str(REPOSITORY_ID)
        assert os.environ["GITHUB_EVENT_NAME"] == "push"
        assert os.environ["GITHUB_REF"] == REF
        assert os.environ["GITHUB_RUN_ATTEMPT"] == "1"
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes())
        assert event["created"] and not event["forced"] and event["after"] == commit

    policy = create_policy(admin, tmp_path, monkeypatch, commit)
    with loopback() as api:
        request = event_body(policy, now())
        headers = {"x-aegis-signature": signature(policy, request)}
        for _ in range(2):
            received = api.post("/api/v1/cicd/github", content=request, headers=headers)
            assert received.status_code == 200 and received.json()["run_id"] == policy.run_id
            assert received.json()["state"] == "QUEUED"
        assert worker.claim_next() == policy.run_id
        worker.process_run(policy.run_id)
        assert worker.claim_next() is None
        request = event_body(policy, now(), action="status")
        received = api.post(
            "/api/v1/cicd/github",
            content=request,
            headers={"x-aegis-signature": signature(policy, request)},
        )
        assert received.status_code == 200
        result = received.json()

    assert result["commit"] == commit and result["run_id"] == policy.run_id
    assert result["synthetic"] is True and result["mode"] == "demo"
    assert result["state"] == "COMPLETED" and result["conclusion"] == "success"
    report = admin.get(result["report_path"]).json()
    assert report["integrity_sha256"] == result["report_sha256"]
    assert report["summary"]["outcomes"] == {"DETECTED": 1}
    assert len(audit_rows(cicd_api.ENQUEUED)) == 1

    with session_factory()() as db:
        document = github_check.plan(db, cicd_api.lock_run(db, policy), policy)
    assert document["repository_id"] == REPOSITORY_ID
    assert document["destination"] == f"https://api.github.com/repos/{REPOSITORY}/check-runs"
    assert document["report_sha256"] == result["report_sha256"]
    assert document["payload"] == {
        "name": "ÆGIS Demo regression",
        "head_sha": commit,
        "external_id": policy.run_id,
        "status": "completed",
        "conclusion": "success",
        "output": {
            "title": "Validação sintética ÆGIS",
            "summary": "mode=demo, synthetic=true. Resultado limitado à simulação aprovada.",
        },
    }
    evidence = {
        "mode": mode,
        "synthetic": True,
        "head_sha": commit,
        "run_id": policy.run_id,
        "report_sha256": result["report_sha256"],
        "plan_sha256": digest(document),
        "state": result["state"],
        "conclusion": result["conclusion"],
    }
    if mode == "live":
        token = os.environ.pop("AEGIS_33_INSTALLATION_TOKEN")
        assert re.fullmatch(r"[A-Za-z0-9_-]{1,1024}", token)
        with httpx.Client(
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2026-03-10",
            },
            timeout=5,
            trust_env=False,
            follow_redirects=False,
        ) as client:
            evidence["check_id"] = github_check.publish(policy, evidence["plan_sha256"], client)
        assert len(audit_rows(github_check.INTENT)) == 1
        (receipt,) = audit_rows(github_check.PUBLISHED)
        assert receipt.details["check_id"] == evidence["check_id"]
    print(json.dumps(evidence))
