import json
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import httpx
import pytest
from aegis import cicd_api, github_check, security, worker
from aegis.config import settings
from aegis.db import session_factory
from aegis.domain.validation import digest
from aegis.integrations.github_ci import EventTarget, load_policy
from aegis.main import app
from aegis.models import LEGACY_WORKSPACE_ID, Approval, AuditEvent, CampaignRun, User, now
from fastapi import HTTPException
from fastapi.testclient import TestClient
from redis.exceptions import RedisError
from sqlalchemy import select
from test_github_ci_contract import event_body, reviewed_policy, signature
from test_workspace_isolation import workspaces as workspace_fixture

workspaces = workspace_fixture


@pytest.fixture
def prepared(admin, monkeypatch, tmp_path):
    data = reviewed_policy(now())
    target = EventTarget.model_validate({key: data[key] for key in EventTarget.model_fields})
    lab = admin.get("/api/v1/labs").json()["items"][0]
    campaign = admin.post(
        "/api/v1/campaigns",
        json={
            "name": "Regressão sintética",
            "objective": "Validar a mudança revisada na fixture local.",
            "laboratory_id": lab["id"],
            "test_ids": ["demo-powershell"],
        },
    )
    assert campaign.status_code == 201, campaign.text
    campaign_id = campaign.json()["id"]
    requested = admin.post(
        f"/api/v1/campaigns/{campaign_id}/runs", json={"idempotency_key": target.run_key()}
    )
    assert requested.status_code == 201, requested.text
    run = requested.json()
    path = tmp_path / "reviewed.json"

    def approve():
        response = admin.post(
            f"/api/v1/executions/{run['id']}/approve",
            json={"confirm_scope_hash": run["scope_hash"], "max_duration_seconds": 60},
        )
        assert response.status_code == 200, response.text
        return response.json()["id"]

    def configure(**overrides):
        path.write_text(json.dumps({**data, **overrides}))
        path.chmod(0o600)
        return load_policy()

    monkeypatch.setattr(settings(), "github_ci_policy", path)
    data.update(
        workspace_id=LEGACY_WORKSPACE_ID,
        campaign_id=campaign_id,
        run_id=run["id"],
        scope_hash=run["scope_hash"],
        responsible_id=run["requested_by"],
    )
    return configure, approve


def signed_request(policy, body=None, **changes):
    with TestClient(app) as service:
        body = body or event_body(policy, now(), **changes)
        return service.post(
            "/api/v1/cicd/github",
            content=body,
            headers={"x-aegis-signature": signature(policy, body)},
        )


def audit_rows(action):
    with session_factory()() as db:
        return db.scalars(select(AuditEvent).where(AuditEvent.action == action)).all()


def test_approval_is_required_and_duplicate_delivery_creates_one_durable_job(prepared, admin):
    configure, approve = prepared
    policy = configure()
    assert signed_request(policy, action="status").status_code == 404
    assert signed_request(policy).status_code == 409
    assert not audit_rows(cicd_api.ENQUEUED)
    policy = configure(approval_id=approve())
    body = event_body(policy, now())
    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(executor.map(lambda _: signed_request(policy, body), range(2)))
    assert [(r.status_code, r.json()["state"]) for r in responses] == [(200, "QUEUED")] * 2
    assert signed_request(policy).json()["run_id"] == policy.run_id
    assert worker.claim_next() == policy.run_id
    worker.process_run(policy.run_id)
    assert worker.claim_next() is None

    status = signed_request(policy, action="status").json()
    report = admin.get(status["report_path"]).json()
    assert status["commit"] == policy.commit and status["run_id"] == report["run"]["id"]
    assert status["synthetic"] is report["synthetic"] is True
    assert status["mode"] == report["run"]["scope"]["mode"] == "demo"
    assert status["report_sha256"] == report["integrity_sha256"]
    assert status["state"] == "COMPLETED"
    with session_factory()() as db:
        assert db.get(Approval, policy.approval_id).used_at is not None
    (link,) = audit_rows(cicd_api.ENQUEUED)
    assert link.resource_id == policy.run_id and link.details["commit"] == policy.commit
    assert "hmac_key" not in link.details


def test_human_can_cancel_before_worker_and_replay_cannot_restart(prepared, admin):
    configure, approve = prepared
    policy = configure(approval_id=approve())
    assert signed_request(policy).status_code == 200
    cancelled = admin.post(f"/api/v1/executions/{policy.run_id}/cancel")
    assert cancelled.status_code == 200, cancelled.text
    retry = signed_request(policy).json()
    assert (retry["state"], retry["conclusion"]) == ("CANCELLED", "cancelled")
    assert worker.claim_next() is None
    assert len(audit_rows(cicd_api.ENQUEUED)) == 1


@pytest.mark.parametrize("mismatch", ["workspace", "identity", "expiry", "real", "manual-start"])
def test_denies_invalidated_or_non_demo_approval(prepared, admin, mismatch):
    configure, approve = prepared
    approval_id = approve()
    policy = configure(approval_id=approval_id)
    if mismatch == "workspace":
        policy = configure(
            approval_id=approval_id, workspace_id="12345678-1234-1234-1234-1234567890ab"
        )
    elif mismatch == "manual-start":
        started = admin.post(f"/api/v1/executions/{policy.run_id}/start", json={"confirm": True})
        assert started.status_code == 200, started.text
    else:
        with session_factory()() as db:
            if mismatch == "identity":
                db.get(User, policy.responsible_id).active = False
            elif mismatch == "expiry":
                db.get(Approval, approval_id).expires_at = now() - timedelta(seconds=1)
            elif mismatch == "real":
                db.get(CampaignRun, policy.run_id).synthetic = False
            db.commit()
    denied = signed_request(policy)
    assert denied.status_code == (404 if mismatch == "workspace" else 409), denied.text
    assert not audit_rows(cicd_api.ENQUEUED)
    if mismatch != "manual-start":
        assert worker.claim_next() is None


def test_real_shared_limiter_fails_closed_after_budget_of_requests(prepared):
    configure, approve = prepared
    policy = configure(approval_id=approve())
    with TestClient(app) as service:
        body = event_body(policy, now(), action="status")
        headers = {"x-aegis-signature": signature(policy, body)}
        responses = [
            service.post("/api/v1/cicd/github", content=body, headers=headers) for _ in range(31)
        ]
    assert [response.status_code for response in responses] == [404] * 30 + [429]
    assert responses[-1].headers["retry-after"] == "60"
    assert worker.claim_next() is None


def test_dispatch_refuses_redis_outage(prepared, monkeypatch):
    configure, approve = prepared
    policy = configure(approval_id=approve())

    def unavailable():
        raise RedisError("fixture outage")

    monkeypatch.setattr(security, "redis_client", unavailable)
    assert signed_request(policy).status_code == 503
    assert not audit_rows(cicd_api.ENQUEUED)


def test_runtime_role_can_claim_linked_job_with_rls(prepared, workspaces):
    configure, approve = prepared
    approval_id = approve()
    wrong_workspace = configure(approval_id=approval_id, workspace_id=workspaces)
    assert signed_request(wrong_workspace).status_code == 404
    policy = configure(approval_id=approval_id)
    assert signed_request(policy).status_code == 200
    assert worker.claim_next() == policy.run_id
    worker.process_run(policy.run_id)
    result = signed_request(policy, action="status").json()
    assert result["state"] == "COMPLETED" and result["run_id"] == policy.run_id


@pytest.mark.parametrize(
    ("state", "outcomes", "expected"),
    [
        ("COMPLETED", ["DETECTED"], "success"),
        ("COMPLETED", ["DETECTED", "OBSERVED_NOT_ALERTED"], "failure"),
        ("COMPLETED", ["DETECTED", "INCONCLUSIVE"], "action_required"),
        ("COMPLETED", ["NO_TELEMETRY"], "action_required"),
        ("COMPLETED", [], "action_required"),
        ("FAILED", ["DETECTED"], "failure"),
        ("CLEANUP_FAILED", ["DETECTED"], "failure"),
        ("TIMED_OUT", ["DETECTED"], "timed_out"),
        ("CANCELLED", ["DETECTED"], "cancelled"),
    ],
)
def test_check_conclusion(state, outcomes, expected):
    executions = [{"state": "COMPLETED", "result": {"outcome": value}} for value in outcomes]
    assert cicd_api.conclusion(state, executions) == expected


def test_installation_token_is_opaque_and_header_safe():
    for token in ["fixture-opaque-token", "fixture.header.payload.signature" + "x" * 1024]:
        with github_check.installation_client(token) as client:
            assert client.headers["authorization"] == f"Bearer {token}"
            assert not client.follow_redirects and not client.trust_env
    for token in ["", "not a token", "token\r\nX-Header: value"]:
        with pytest.raises(HTTPException, match="Token de instalação inválido"):
            github_check.installation_client(token)


@pytest.mark.parametrize("ambiguous", [False, True])
def test_check_is_fixed_to_authorized_repo_and_fenced_across_retry(prepared, ambiguous):
    configure, approve = prepared
    policy = configure(approval_id=approve())
    assert signed_request(policy).status_code == 200
    assert worker.claim_next() == policy.run_id
    worker.process_run(policy.run_id)
    with session_factory()() as db:
        document = github_check.plan(db, cicd_api.lock_run(db, policy), policy)
    calls = []
    repo_id = policy.repository_id + 1
    repo_count = 1

    def transport(request):
        calls.append((request.method, str(request.url)))
        if request.method == "GET":
            return httpx.Response(
                200,
                json={
                    "total_count": repo_count,
                    "repositories": [{"id": repo_id, "full_name": policy.repository}],
                },
            )
        assert json.loads(request.content) == document["payload"]
        assert "report_sha256" not in request.content.decode()
        assert len(audit_rows(github_check.INTENT)) == 1
        if ambiguous:
            raise httpx.ReadTimeout("lost response")
        return httpx.Response(201, json={**document["payload"], "id": 567})

    with httpx.Client(transport=httpx.MockTransport(transport)) as client:
        with pytest.raises(HTTPException, match="Hash"):
            github_check.publish(policy, "0" * 64, client)
        assert calls == []
        with pytest.raises(HTTPException, match="somente o repositório"):
            github_check.publish(policy, digest(document), client)
        repo_id = policy.repository_id
        repo_count = 2
        with pytest.raises(HTTPException, match="somente o repositório"):
            github_check.publish(policy, digest(document), client)
        assert not audit_rows(github_check.INTENT)
        repo_count = 1
        if ambiguous:
            with pytest.raises(httpx.ReadTimeout):
                github_check.publish(policy, digest(document), client)
            assert not audit_rows(github_check.PUBLISHED)
        else:
            assert github_check.publish(policy, digest(document), client) == 567
            (receipt,) = audit_rows(github_check.PUBLISHED)
            assert receipt.details["check_id"] == 567
        with pytest.raises(HTTPException, match="Tentativa anterior"):
            github_check.publish(policy, digest(document), client)
    assert calls == [
        ("GET", "https://api.github.com/installation/repositories"),
        ("GET", "https://api.github.com/installation/repositories"),
        ("GET", "https://api.github.com/installation/repositories"),
        ("POST", "https://api.github.com/repos/example/rules/check-runs"),
    ]
