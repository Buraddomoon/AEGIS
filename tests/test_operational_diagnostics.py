import uuid
from datetime import timedelta
from unittest.mock import Mock

import pytest
from aegis import worker, worker_heartbeat
from aegis.db import session_factory
from aegis.domain.states import State
from aegis.models import (
    Approval,
    AuditEvent,
    CampaignRun,
    Laboratory,
    TelemetryCollection,
    now,
)
from aegis.models import TestExecution as ExecutionRecord
from aegis.operations import diagnostics
from conftest import create_queued
from redis.exceptions import ConnectionError
from sqlalchemy import func, select, text

PATH = "/api/v1/operations/diagnostics"


def login(client, role):
    client.cookies.clear()
    return client.post(
        "/api/v1/auth/login",
        headers={"x-aegis-request": "browser"},
        json={"username": role, "password": "Test-only-randomized-scope-23!"},
    )


def test_access_and_read_only_snapshot(client, monkeypatch):
    assert client.get(PATH).status_code == 401
    assert login(client, "viewer").status_code == 200
    assert client.get(PATH).status_code == 403
    assert login(client, "operator").status_code == 200
    assert client.post(PATH).status_code == 405

    snapshot = diagnostics._snapshot

    def checked(db, instant):
        for key, value in (
            ("transaction_isolation", "repeatable read"),
            ("transaction_read_only", "on"),
            ("statement_timeout", "1s"),
            ("lock_timeout", "250ms"),
        ):
            assert db.scalar(text(f"SHOW {key}")) == value
        return snapshot(db, instant)

    monkeypatch.setattr(diagnostics, "_snapshot", checked)
    with session_factory()() as db:
        prior = db.scalar(select(func.count()).select_from(AuditEvent))
        response = client.get(PATH, headers={"X-Request-ID": "caller-controlled"})
        assert response.status_code == 200, response.text
        body = response.json()
        assert str(uuid.UUID(body["request_id"])) == response.headers["X-Request-ID"]
        assert response.headers["Cache-Control"] == "no-store"
        assert body["queue"]["oldest_seconds"] is None
        assert body["findings"] == []
        assert db.scalar(select(func.count()).select_from(AuditEvent)) == prior


@pytest.mark.parametrize(
    ("value", "status"),
    [
        (None, "missing"),
        (0, "recent"),
        (15, "stale"),
        (-90, "invalid"),
        (b"timestamp-unavailable", "invalid"),
        (b"9" * 65, "invalid"),
        (b"2026-11-10T10:10:10", "invalid"),
        (ConnectionError("redact-this-password"), "redis_unavailable"),
    ],
)
def test_heartbeat_distinguishes_stale_missing_and_source_failure(monkeypatch, value, status):
    client = Mock()
    client.__enter__ = Mock(return_value=client)
    client.__exit__ = Mock(return_value=False)
    if isinstance(value, Exception):
        client.getrange.side_effect = value
    else:
        client.getrange.return_value = (
            (now() - timedelta(seconds=value)).isoformat().encode()
            if isinstance(value, int)
            else value
        )
    monkeypatch.setattr(worker_heartbeat, "client", lambda: client)
    heartbeat = worker_heartbeat.read()
    client.getrange.assert_called_once_with(worker_heartbeat.KEY, 0, 64)
    assert heartbeat["status"] == status
    assert (heartbeat["age_seconds"] is not None) == (status in {"recent", "stale"})


def test_queue_age_uses_approval_and_caps_counts_and_details(admin):
    initial = create_queued(admin)
    with session_factory()() as db:
        run = db.get(CampaignRun, initial["id"])
        run.created_at = now() - timedelta(days=2)
        approval = db.scalar(select(Approval).where(Approval.run_id == run.id))
        assert approval.used_at is not None
        db.commit()
    response = admin.get(PATH).json()
    assert response["queue"]["count"] == 1
    assert response["queue"]["oldest_seconds"] < 30
    assert response["findings"] == []

    with session_factory()() as db:
        run = db.get(CampaignRun, initial["id"])
        instant = now()
        for _ in range(diagnostics.GROUP_LIMIT):
            db.add(
                CampaignRun(
                    campaign_id=run.campaign_id,
                    laboratory_id=run.laboratory_id,
                    requested_by=run.requested_by,
                    idempotency_key=uuid.uuid4().hex,
                    state=State.QUEUED,
                    scope_hash=run.scope_hash,
                    scope=run.scope,
                    deadline_at=instant - timedelta(seconds=1),
                    error="never expose stored error detail",
                )
            )
        db.scalar(select(Approval).where(Approval.run_id == run.id)).used_at = instant - timedelta(
            seconds=35
        )
        db.commit()
    body = admin.get(PATH).json()
    queue = body["queue"]
    assert queue["count"] == diagnostics.GROUP_LIMIT
    assert queue["truncated"] and queue["depth_warning"] and queue["details_truncated"]
    assert 35 <= queue["oldest_seconds"] < 60
    findings = body["findings"]
    assert len(findings) == diagnostics.DETAIL_LIMIT
    assert findings[0]["run_id"] == initial["id"]
    assert all(item["code"] == "queue_wait" for item in findings)
    assert all(item["deadline_expired"] and item["wait_seconds"] is None for item in findings[1:])
    assert "never expose" not in str(body)


def test_reports_retained_cleanup_run_progress_errors_and_collection_facts(admin):
    initial = create_queued(admin)
    run_id = initial["id"]
    with session_factory()() as db:
        run = db.get(CampaignRun, run_id)
        run.state = State.COLLECTING
        run.heartbeat_at = now() - timedelta(seconds=35)
        db.commit()
    snapshot = admin.get(PATH).json()
    assert snapshot["stale_runs"]["count"] == 1
    assert snapshot["findings"][0]["code"] == "run_heartbeat"

    with session_factory()() as db:
        run = db.get(CampaignRun, run_id)
        run.state = State.CLEANUP_FAILED
        run.ended_at = now()
        run.error = "private transport response"
        test_ids = db.scalars(
            select(ExecutionRecord.id)
            .where(ExecutionRecord.run_id == run_id)
            .order_by(ExecutionRecord.id)
        ).all()
        # Stored non-Demo collection records are fixtures. No connector is called.
        run.synthetic = False
        run.scope = {
            **run.scope,
            "telemetry": {"policy": {"ingestion_wait_seconds": 10.5, "secret": "never-copy-scope"}},
        }
        for execution_id, (complete, provider, recorded_at) in zip(
            test_ids,
            [
                (True, "wazuh-indexer", now()),
                (False, "wazuh-indexer", now()),
                (False, "unavailable", now()),
                (False, "wazuh-indexer", now() - timedelta(hours=25)),
            ],
            strict=True,
        ):
            db.add(
                TelemetryCollection(
                    execution_id=execution_id,
                    provider=provider,
                    schema_id="test",
                    started_at=recorded_at - timedelta(seconds=3),
                    ended_at=recorded_at,
                    attempts=2,
                    complete=complete,
                    telemetry_available=complete,
                    alerts_available=complete,
                    window_satisfied=False,
                    reason="never-copy-collector-content",
                )
            )
        db.commit()

    body = admin.get(PATH).json()
    assert body["cleanup"]["count"] == 1
    assert body["recent_collections"]["count"] == 2
    cleanup, *collections = body["findings"]
    assert cleanup["code"] == "cleanup_retained"
    assert cleanup["run_id"] == run_id and cleanup["lab_id"] == initial["laboratory_id"]
    assert {item["execution_id"] for item in collections} == set(test_ids[1:3])
    assert any(item["without_source"] for item in collections)
    assert all(
        item["elapsed_seconds"] == 3 and item["wait_seconds"] == 10.5 for item in collections
    )
    assert "never-copy" not in str(body) and "private transport" not in str(body)

    with session_factory()() as db:
        db.get(Laboratory, initial["laboratory_id"]).active_run_id = None
        db.commit()
    assert admin.get(PATH).json()["cleanup"]["count"] == 0
    with session_factory()() as db:
        db.get(CampaignRun, run_id).state = State.TIMED_OUT
        db.commit()
    assert admin.get(PATH).json()["recent_errors"]["count"] == 1


def test_demo_incomplete_collection_is_operational_and_remains_synthetic(admin):
    initial = create_queued(admin)
    assert worker.claim_next() == initial["id"]
    worker.process_run(initial["id"])
    body = admin.get(PATH).json()
    assert body["recent_collections"]["count"] == 1
    (item,) = body["findings"]
    assert item["code"] == "collection_incomplete" and item["synthetic"]
    assert item["elapsed_seconds"] is None and item["window_satisfied"] is None
    report = admin.get(f"/api/v1/reports/{initial['id']}")
    assert report.status_code == 200
    assert report.json()["synthetic"] is True


def test_db_lock_returns_sanitized_unavailable_with_request_correlation(admin, caplog):
    with session_factory()() as db:
        db.execute(text("LOCK TABLE telemetry_collections IN ACCESS EXCLUSIVE MODE"))
        response = admin.get(PATH, headers={"X-Request-ID": "do-not-log-user-input"})
    assert response.status_code == 503
    request_id = response.headers["X-Request-ID"]
    assert response.json()["error"]["request_id"] == request_id
    assert request_id in caplog.text
    assert "do-not-log-user-input" not in caplog.text
    assert "telemetry_collections" not in caplog.text + response.text
    assert admin.get(PATH).status_code == 200
