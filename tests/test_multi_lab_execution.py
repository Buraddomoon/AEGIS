# ruff: noqa: F811
"""Two in-memory HTTP runner fixtures, temporary artifacts; no native lab traffic."""

import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import httpx
import pytest
from aegis import linux_labs, worker_heartbeat
from aegis.config import settings
from aegis.db import session_factory
from aegis.integrations.linux_runner import LinuxRunnerClient, RunnerUnavailable
from aegis.lab_runner.engine import Runner
from aegis.lab_runner.protocol import JobView, RunnerIdentity
from aegis.lab_runner.server import create_app
from aegis.models import Approval, CampaignRun, Laboratory, RunnerCleanup, RunnerDispatch, now
from aegis.models import TestExecution as Execution
from aegis.worker import claim_next, process_run
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_lab_registry_api import register
from test_linux_campaigns import linux, login, queued  # noqa: F401


@pytest.fixture
def multi(linux, tmp_path, monkeypatch):
    client, lab, first = linux
    assert (
        client.patch(
            f"/api/v1/labs/{lab['id']}/authorization", json={"authorized": False}
        ).status_code
        == 200
    )
    original = linux_labs.connection()
    original.client_key.chmod(0o600)
    second_work, second_state = tmp_path / "second-work", tmp_path / "second-state"
    second_work.mkdir(mode=0o700)
    second_state.mkdir(mode=0o700)
    second = Runner(
        RunnerIdentity(runner_id=uuid4(), laboratory_id=uuid4(), asset_id=uuid4()),
        second_work,
        second_state,
    )
    configs = [
        original,
        original.model_copy(
            update={
                "runner_id": second.identity.runner_id,
                "laboratory_id": second.identity.laboratory_id,
                "asset_id": second.identity.asset_id,
                "url": "https://192.168.253.3:8443",
            }
        ),
    ]
    entries = [
        {
            "id": f"closed-{i}",
            "revision": 1,
            "owner": "Fixture only",
            "isolation": "Temporary fixture with in-memory HTTP; no native laboratory.",
            "connection": config.model_dump(mode="json"),
        }
        for i, config in enumerate(configs)
    ]
    path = tmp_path / "multi.json"
    path.write_text(json.dumps({"format": "aegis-linux-registry/1", "entries": entries}))
    path.chmod(0o600)
    monkeypatch.setattr(settings(), "linux_runner_registry", path)
    servers = [
        TestClient(create_app(instance), base_url="https://testserver")
        for instance in (first, second)
    ]
    calls = []

    def factory(lab_id):
        config = next(c for c in configs if str(c.laboratory_id) == lab_id)
        server = servers[configs.index(config)]

        def dispatch(request):
            calls.append((lab_id, request.method, request.url.path))
            result = server.request(
                request.method,
                request.url.path,
                content=request.content,
                headers=dict(request.headers),
            )
            return httpx.Response(result.status_code, content=result.content)

        return LinuxRunnerClient(config, transport=httpx.MockTransport(dispatch))

    monkeypatch.setattr(linux_labs, "deployment_client", factory)
    records = []
    try:
        listing = client.get("/api/v1/labs/linux/connections")
        assert listing.status_code == 200, listing.text
        for entry in listing.json()["items"]:
            record = register(client, entry)
            result = client.post(f"/api/v1/labs/{record['id']}/preflight", json={"confirm": True})
            assert result.json()["success"], result.text
            assert (
                client.patch(
                    f"/api/v1/labs/{record['id']}/authorization", json={"authorized": True}
                ).status_code
                == 200
            )
            records.append(record)
        yield client, records, (first, second), path, entries, calls
    finally:
        for server in servers:
            server.close()
        second.close()


def test_two_claims_dispatch_and_cleanup_stay_with_their_original_lab(multi):
    client, labs, runners, _, _, calls = multi
    runs = [queued((client, lab, runner)) for lab, runner in zip(labs, runners, strict=True)]
    # Both laboratories have independent durable reservations, even before processing.
    assert {claim_next(), claim_next()} == {r["id"] for r in runs}
    for run in runs:
        process_run(run["id"])
    with session_factory()() as db:
        for run, lab, runner in zip(runs, labs, runners, strict=True):
            stored = db.get(CampaignRun, run["id"])
            assert stored.state == "COMPLETED"
            assert db.get(Laboratory, lab["id"]).active_run_id is None
            dispatch = db.scalar(
                select(RunnerDispatch).where(
                    RunnerDispatch.spec["laboratory_id"].astext == lab["id"]
                )
            )
            assert dispatch.spec["asset_id"] == str(runner.identity.asset_id)
            assert dispatch.spec["runner_id"] == str(runner.identity.runner_id)
            cleanup = db.scalar(
                select(RunnerCleanup).where(RunnerCleanup.execution_id == dispatch.execution_id)
            )
            assert cleanup.content["cleanup_state"] == "CLEANED"
            assert cleanup.content["spec"] == dispatch.spec
    for lab in labs:
        own = [path for lab_id, method, path in calls if lab_id == lab["id"] and method == "POST"]
        assert sum(path.endswith("/start") for path in own) == 1
        assert sum(path.endswith("/cleanup") for path in own) == 1


def test_drift_rejects_one_queued_lab_without_dispatching_or_blocking_other(multi):
    client, labs, runners, path, entries, calls = multi
    runs = [queued((client, lab, runner)) for lab, runner in zip(labs, runners, strict=True)]
    entries[0]["revision"] += 1
    path.write_text(json.dumps({"format": "aegis-linux-registry/1", "entries": entries}))
    assert claim_next() is None
    assert claim_next() == runs[1]["id"]
    process_run(runs[1]["id"])
    with session_factory()() as db:
        assert db.get(CampaignRun, runs[0]["id"]).state == "REJECTED"
        assert db.get(CampaignRun, runs[1]["id"]).state == "COMPLETED"
        assert db.get(Laboratory, labs[0]["id"]).active_run_id is None
    assert not any(lab_id == labs[0]["id"] and method == "POST" for lab_id, method, _ in calls)


def test_concurrent_claims_and_dispatches_keep_the_original_approval_and_generation(multi):
    client, labs, runners, _, _, calls = multi
    runs = [queued((client, lab, runner)) for lab, runner in zip(labs, runners, strict=True)]
    run_id = runs[0]["id"]
    with session_factory()() as db:
        approval = db.scalar(select(Approval).where(Approval.run_id == run_id))
        deadline = db.get(CampaignRun, run_id).deadline_at
        original_approval = (approval.scope_hash, approval.used_at, approval.expires_at)

    claims_ready = Barrier(3)

    def claim():
        claims_ready.wait(timeout=5)
        return claim_next()

    dispatches_ready = Barrier(2)

    def reserve_dispatch():
        with session_factory()() as db:
            run = db.get(CampaignRun, run_id)
            item = db.scalar(select(Execution).where(Execution.run_id == run_id))
            dispatches_ready.wait(timeout=5)
            dispatch = linux_labs.ensure_dispatch(db, run, item)
            db.commit()
            return dispatch.id

    with ThreadPoolExecutor(max_workers=3) as pool:
        claims = [pool.submit(claim) for _ in range(3)]
        assert {future.result(timeout=10) for future in claims} == {None, *(r["id"] for r in runs)}
        dispatches = [pool.submit(reserve_dispatch) for _ in range(2)]
        dispatch_id, duplicate_id = [future.result(timeout=10) for future in dispatches]
    assert dispatch_id == duplicate_id

    with session_factory()() as db:
        dispatch = db.get(RunnerDispatch, dispatch_id)
        execution_id = dispatch.execution_id
        view = JobView(
            spec=dispatch.spec,
            spec_hash=dispatch.spec_hash,
            generation=uuid4(),
            state="PREPARED",
            cleanup_state="PENDING",
            reason=None,
            receipt=None,
            receipt_sha256=None,
        )
        linux_labs.persist_view(db, execution_id, view)
        db.commit()

    with session_factory()() as db:
        with pytest.raises(ValueError, match="Geração mudou"):
            linux_labs.persist_view(
                db, execution_id, view.model_copy(update={"generation": uuid4()})
            )
        dispatch = db.get(RunnerDispatch, dispatch_id)
        approval = db.scalar(select(Approval).where(Approval.run_id == run_id))
        assert dispatch.generation == str(view.generation)
        assert dispatch.spec["scope_hash"] == runs[0]["scope_hash"]
        assert dispatch.spec["asset_id"] == str(runners[0].identity.asset_id)
        assert (approval.scope_hash, approval.used_at, approval.expires_at) == original_approval
        assert db.get(CampaignRun, run_id).deadline_at == deadline <= approval.expires_at
        assert db.get(Laboratory, labs[0]["id"]).active_run_id == run_id
    assert not any(method == "POST" for _, method, _ in calls)


@pytest.mark.parametrize("fault", ["lost_ack", "active_job", "partition"])
def test_uncertain_cleanup_keeps_only_the_affected_lab_reserved(multi, monkeypatch, fault):
    client, labs, runners, _, _, _ = multi
    runs = [queued((client, lab, runner)) for lab, runner in zip(labs, runners, strict=True)]
    affected_id, other_id = (lab["id"] for lab in labs)
    request = LinuxRunnerClient.request
    starts, dispatched, injected = [], [], []
    partitioned = False

    def request_with_faults(remote, method, path, data=None):
        nonlocal partitioned
        lab_id = str(remote.config.laboratory_id)
        if partitioned and lab_id == affected_id:
            raise RunnerUnavailable("Runner da fixture permanece inacessível.")
        if method == "POST" and path == "/v1/jobs":
            with session_factory()() as db:
                dispatch = db.scalar(
                    select(RunnerDispatch).where(RunnerDispatch.execution_id == data["job_id"])
                )
                assert dispatch is not None and dispatch.spec == data
                dispatched.append(lab_id)
        if method == "POST" and path.endswith("/start"):
            starts.append(lab_id)
            raise RunnerUnavailable("Fixture encerra o start antes de qualquer efeito.")
        if (
            not injected
            and method == "POST"
            and lab_id == affected_id
            and path.endswith("/cleanup")
        ):
            injected.append(lab_id)
            if fault == "partition":
                partitioned = True
                raise RunnerUnavailable("A partição começou durante o cleanup.")
            if fault == "lost_ack":
                request(remote, method, path, data)
                raise RunnerUnavailable("Resposta de cleanup não chegou na fixture.")
            view = request(remote, "GET", path.removesuffix("/cleanup"))
            return {**view, "state": "RUNNING", "cleanup_state": "CLEANED"}
        return request(remote, method, path, data)

    monkeypatch.setattr(LinuxRunnerClient, "request", request_with_faults)
    for run in runs:
        assert claim_next() == run["id"]
        process_run(run["id"])
    assert dispatched == starts == [affected_id, other_id]
    assert injected == [affected_id]

    with session_factory()() as db:
        assert db.get(CampaignRun, runs[0]["id"]).state == "CLEANUP_FAILED"
        assert db.get(Laboratory, affected_id).active_run_id == runs[0]["id"]
        assert db.get(Laboratory, other_id).active_run_id is None
        dispatches = {row.spec["laboratory_id"]: row for row in db.scalars(select(RunnerDispatch))}
        assert list(db.scalars(select(RunnerCleanup.execution_id))) == [
            dispatches[other_id].execution_id
        ]
        affected = dispatches[affected_id]
        execution_id, generation = affected.execution_id, affected.generation

    if partitioned:
        monkeypatch.setattr(worker_heartbeat, "KEY", f"aegis:fixture:heartbeat:{uuid4()}")
        with worker_heartbeat.client() as redis:
            redis.set(worker_heartbeat.KEY, now().isoformat(), ex=worker_heartbeat.TTL_SECONDS)
            try:
                assert client.get("/api/v1/connectors").json()["worker_online"] is True
                refused = client.post(f"/api/v1/labs/{affected_id}/recover", json={"confirm": True})
                assert refused.status_code == 409, refused.text
            finally:
                redis.delete(worker_heartbeat.KEY)
        with session_factory()() as db:
            assert db.get(Laboratory, affected_id).active_run_id == runs[0]["id"]
            assert (
                db.scalar(select(RunnerCleanup).where(RunnerCleanup.execution_id == execution_id))
                is None
            )
        partitioned = False

    result = client.post(f"/api/v1/labs/{affected_id}/recover", json={"confirm": True})
    assert result.status_code == 200, result.text
    assert result.json()["active_run_id"] is None
    assert starts == [affected_id, other_id]
    with session_factory()() as db:
        proven = db.scalar(select(RunnerCleanup).where(RunnerCleanup.execution_id == execution_id))
        assert proven.content["generation"] == generation
        assert proven.content["state"] == "CANCELLED"
