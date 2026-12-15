"""Exercise Elastic scope/approval and collection persistence against disposable fixtures."""

from dataclasses import replace
from datetime import timedelta

import pytest
from aegis import telemetry
from aegis.db import session_factory
from aegis.domain.validation import Outcome, validate
from aegis.integrations.elastic import ElasticSecurityProvider
from aegis.models import RunnerDispatch, TelemetryCollection, now
from aegis.models import TestExecution as Execution
from aegis.worker import claim_next
from sqlalchemy import func, select
from test_elastic_security import CONTEXT, hit, mock_elastic, page
from test_elastic_security import elastic_profile_file as elastic_profile_file
from test_linux_campaigns import linux as linux
from test_linux_campaigns import queued, requested


@pytest.fixture
def configured(linux, elastic_profile_file):
    _, lab, runner = linux
    fixture = elastic_profile_file
    fixture.value["policy"]["laboratory_id"] = lab["id"]
    fixture.value["policy"]["asset_id"] = str(runner.identity.asset_id)
    fixture.save()
    return linux, fixture


def connector(client):
    result = client.get("/api/v1/connectors")
    result.raise_for_status()
    return next(item for item in result.json()["items"] if item["id"] == "elastic-security")


def test_scope_and_collection_summary_use_host_profile(configured, monkeypatch):
    linux, fixture = configured
    client, lab, _ = linux
    assert connector(client)["status"] == "configured_unverified"
    run = queued(linux)
    planned = run["scope"]["telemetry"]
    assert planned["provider"] == "elastic-security"
    assert run["scope"]["test_definitions"][0]["expected_rule"] == CONTEXT.expected_rule
    assert run["scope"]["ingestion_window_seconds"] == 30
    assert str(fixture.key) not in str(planned)
    assert claim_next() == run["id"]
    with session_factory()() as db:
        stored = db.scalar(select(Execution).where(Execution.run_id == run["id"]))
        timestamp = now() - timedelta(seconds=1)
        context = replace(
            CONTEXT,
            execution_id=stored.id,
            laboratory_id=lab["id"],
            asset_id=stored.asset_id,
            marker=stored.marker,
            behavior=run["scope"]["test_definitions"][0]["behavior"],
            started_at=timestamp,
            ended_at=timestamp,
        )
    calls = []

    def mocked_provider(profile):
        policy = profile.profile.policy

        def search(kind, _):
            return page(kind, [hit(policy, context, kind)] if kind == "alert" else [])

        return ElasticSecurityProvider(profile, transport=mock_elastic(policy, calls, search))

    monkeypatch.setattr(telemetry, "ElasticSecurityProvider", mocked_provider)
    result = telemetry.collect_real(run["id"], context, lambda: None)
    assert validate(context, result, True).outcome == Outcome.DETECTED
    with session_factory()() as db:
        saved = db.scalar(select(TelemetryCollection))
        assert saved.provider == "elastic-security"
        assert saved.schema_id == "elastic-security-9.4/1"
        assert saved.configuration_hash == planned["configuration_hash"]
        assert saved.attempts == 1 and saved.alerts_available
        assert db.scalar(select(func.count()).select_from(RunnerDispatch)) == 0
    assert len(calls) == 6
    exported = client.get(f"/api/v1/reports/{run['id']}")
    exported.raise_for_status()
    report = exported.json()
    assert "Coleta Elastic Security registrada" in report["limitations"][0]
    assert report["run"]["executions"][0]["collection"]["alerts_available"] is True
    assert str(fixture.key) not in exported.text


def test_profile_drift_rejects_queued_scope_before_dispatch(configured, monkeypatch):
    linux, fixture = configured
    run = queued(linux)
    fixture.value["revision"] += 1
    fixture.save()
    monkeypatch.setattr(
        telemetry, "ElasticSecurityProvider", lambda _: pytest.fail("upstream probe on stale scope")
    )
    assert claim_next() is None
    client = linux[0]
    detail = client.get("/api/v1/executions/" + run["id"]).json()
    assert detail["state"] == "REJECTED"
    assert detail["scope"]["telemetry"] == run["scope"]["telemetry"]
    with session_factory()() as db:
        assert db.scalar(select(func.count()).select_from(RunnerDispatch)) == 0


def test_missing_profile_is_disconnected_and_does_not_change_existing_scope(configured):
    linux, fixture = configured
    run = requested(linux)
    assert run["scope"]["telemetry"]["provider"] == "elastic-security"
    fixture.path.unlink()
    client = linux[0]
    assert connector(client)["status"] == "disconnected"
    assert requested(linux)["scope"]["telemetry"] == {"provider": "unavailable"}
    detail = client.get("/api/v1/executions/" + run["id"]).json()
    assert detail["scope"]["telemetry"] == run["scope"]["telemetry"]
