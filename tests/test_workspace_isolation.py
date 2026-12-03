"""Two workspaces on PostgreSQL with the actual restricted runtime grants."""

from datetime import timedelta

import aegis.db as database
import pytest
from aegis import scheduled_reports, scheduling, worker, workspace_db
from aegis.cli import create_workspace
from aegis.models import LEGACY_WORKSPACE_ID, CampaignRun, Schedule, now, uid
from aegis.operations.runtime_grants import RUNTIME_PERMISSIONS
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from test_rule_links import import_rule, review_body
from test_scheduling import approve, proposal

HEADER = "X-Aegis-Workspace"
PREFIX = "/api/v1"


@pytest.fixture
def workspaces(db_ready, pg_engine, monkeypatch):
    identifier = "aegis_workspace_test_" + uid().replace("-", "")
    with Session(pg_engine) as db:
        other = create_workspace(db, "Segundo laboratório sintético", "administrator")
    with pg_engine.begin() as connection:
        schema = connection.scalar(text("SELECT current_schema()"))
        assert schema.startswith("aegis_test_") and schema.isidentifier()
        connection.exec_driver_sql(f'CREATE ROLE "{identifier}" NOLOGIN NOBYPASSRLS')
        for statement in RUNTIME_PERMISSIONS:
            connection.exec_driver_sql(
                statement.replace("SCHEMA public", f'SCHEMA "{schema}"').replace(
                    "aegis_app", f'"{identifier}"'
                )
            )
    runtime = create_engine(
        pg_engine.url, connect_args={"options": f"-csearch_path={schema}"}, pool_size=4
    )

    @event.listens_for(runtime, "connect")
    def use_runtime_role(connection, _):
        connection.autocommit = True
        connection.execute(f'SET SESSION AUTHORIZATION "{identifier}"')
        connection.autocommit = False

    monkeypatch.setattr(database, "engine", lambda: runtime)
    try:
        yield other
    finally:
        runtime.dispose()
        with pg_engine.begin() as connection:
            connection.exec_driver_sql(f'DROP OWNED BY "{identifier}"')
            connection.exec_driver_sql(f'DROP ROLE "{identifier}"')


def login(username):
    from aegis.main import app

    client = TestClient(app)
    result = client.post(
        f"{PREFIX}/auth/login",
        headers={"x-aegis-request": "browser"},
        json={"username": username, "password": "Test-only-randomized-scope-23!"},
    )
    assert result.status_code == 200, result.text
    client.headers["x-csrf-token"] = result.json()["csrf_token"]
    return client


def create_campaign(client, lab_id, **extra):
    return client.post(
        f"{PREFIX}/campaigns",
        json={
            "name": "Campanha privada",
            "objective": "Verificar isolamento de campanhas e provas.",
            "laboratory_id": lab_id,
            "test_ids": ["demo-shell"],
            **extra,
        },
    )


def queued(client, lab_id, **extra):
    campaign = create_campaign(client, lab_id, **extra)
    assert campaign.status_code == 201, campaign.text
    response = client.post(
        f"{PREFIX}/campaigns/{campaign.json()['id']}/runs",
        json={"idempotency_key": "same-key-both-workspaces"},
    )
    assert response.status_code == 201, response.text
    run = response.json()
    assert (
        client.post(
            f"{PREFIX}/executions/{run['id']}/approve",
            json={"confirm_scope_hash": run["scope_hash"], "max_duration_seconds": 60},
        ).status_code
        == 200
    )
    assert (
        client.post(f"{PREFIX}/executions/{run['id']}/start", json={"confirm": True}).status_code
        == 200
    )
    return run


def test_api_query_join_indirect_ids_reports_and_pool(workspaces):
    with login("administrator") as admin, login("viewer") as viewer:
        legacy_lab = admin.get(f"{PREFIX}/labs").json()["items"][0]["id"]
        legacy_asset = admin.get(f"{PREFIX}/assets").json()["items"][0]["id"]
        legacy_rule, legacy_version = import_rule(admin)
        legacy = queued(admin, legacy_lab)

        admin.headers[HEADER] = workspaces
        other_lab = admin.get(f"{PREFIX}/labs").json()["items"][0]["id"]
        assert other_lab != legacy_lab
        assert create_campaign(admin, legacy_lab).status_code == 404
        assert create_campaign(admin, other_lab, asset_id=legacy_asset).status_code == 404
        assert admin.get(f"{PREFIX}/assets/{legacy_asset}/history").status_code == 404
        other_rule, other_version = import_rule(admin)
        assert other_rule["id"] != legacy_rule["id"]
        assert other_version["sha256"] == legacy_version["sha256"]
        assert admin.get(f"{PREFIX}/rules").json()["total"] == 1
        assert admin.get(f"{PREFIX}/rules/{legacy_rule['id']}/versions").status_code == 404
        assert (
            admin.post(
                f"{PREFIX}/rules/{other_rule['id']}/test-links", json=review_body(legacy_version)
            ).status_code
            == 404
        )
        other = queued(admin, other_lab)
        for run in (legacy, other):
            assert worker.claim_next() == run["id"]
            worker.process_run(run["id"])

        for workspace, own, hidden in (
            (workspaces, other, legacy),
            (LEGACY_WORKSPACE_ID, legacy, other),
            (workspaces, other, legacy),
        ):
            admin.headers[HEADER] = workspace
            listed = admin.get(f"{PREFIX}/executions")
            assert listed.headers["Cache-Control"] == "no-store"
            assert [x["id"] for x in listed.json()["items"]] == [own["id"]]
            assert listed.json()["total"] == 1
            own_report = admin.get(f"{PREFIX}/reports/{own['id']}")
            assert own_report.status_code == 200 and own_report.json()["synthetic"] is True
            for fmt in ("json", "html", "pdf"):
                assert admin.get(f"{PREFIX}/reports/{hidden['id']}?format={fmt}").status_code == 404
            assert admin.get(f"{PREFIX}/executions/{hidden['id']}").status_code == 404
            assert (
                admin.get(
                    f"{PREFIX}/coverage/compare",
                    params={"before": own["id"], "after": hidden["id"]},
                ).status_code
                == 404
            )
            coverage = admin.get(f"{PREFIX}/coverage").json()
            assert coverage["total_runs"] == 1
            assert coverage["trend"][0]["run_id"] == own["id"]
            diagnostics = admin.get(f"{PREFIX}/operations/diagnostics")
            assert diagnostics.status_code == 200
            audit = admin.get(f"{PREFIX}/audit").json()["items"]
            assert {x["resource_id"] for x in audit if x["action"] == "report.export"} == {
                own["id"]
            }
        assert viewer.get(f"{PREFIX}/labs", headers={HEADER: workspaces}).status_code == 403
        assert viewer.get(f"{PREFIX}/labs", headers={HEADER: "*"}).status_code == 400
        assert viewer.get(f"{PREFIX}/labs", headers={HEADER: uid()}).status_code == 403


def test_policy_stays_local_across_commit_and_pool_reuse(workspaces):
    with database.session_factory()() as db:
        assert db.scalar(text("SELECT row_security_active('laboratories')")) is True
        connection_id = db.scalar(text("SELECT pg_backend_pid()"))
        scope_column = text("SELECT workspace_id FROM laboratories")
        assert db.scalars(scope_column).all() == [LEGACY_WORKSPACE_ID]
        workspace_db.scope(db, workspaces)
        assert db.scalars(scope_column).all() == [workspaces]
        with pytest.raises(DBAPIError, match="row-level security"):
            db.execute(
                text("""
                INSERT INTO audit_events (id, created_at, action, resource_id, details, workspace_id)
                VALUES (:id, now(), 'fixture', 'fixture', '{}', :legacy)
            """),
                {"id": uid(), "legacy": LEGACY_WORKSPACE_ID},
            )
        db.rollback()
        assert db.scalars(scope_column).all() == [workspaces]
    with database.session_factory()() as db:
        assert db.scalar(text("SELECT pg_backend_pid()")) == connection_id
        assert db.scalars(scope_column).all() == [LEGACY_WORKSPACE_ID]


def test_membership_roles_revocation_and_scoped_worker_recovery(workspaces):
    with login("administrator") as admin, login("viewer") as viewer:
        admin.headers[HEADER] = workspaces
        viewer.headers[HEADER] = workspaces
        viewer_id = viewer.get(f"{PREFIX}/auth/me").json()["id"]
        actor_id = admin.get(f"{PREFIX}/auth/me").json()["id"]
        listing = f"{PREFIX}/workspace/members"
        assert (
            admin.patch(
                f"{listing}/{actor_id}", json={"role": "viewer", "confirm": True}
            ).status_code
            == 409
        )
        assert (
            admin.post(
                listing, json={"username": "viewer", "role": "operator", "confirm": True}
            ).status_code
            == 201
        )
        assert viewer.get(f"{PREFIX}/workspaces").json()["items"][0]["role"] == "operator"
        assert viewer.get(listing).status_code == 403
        lab = viewer.get(f"{PREFIX}/labs").json()["items"][0]["id"]
        campaign = create_campaign(viewer, lab).json()
        run = viewer.post(
            f"{PREFIX}/campaigns/{campaign['id']}/runs", json={"idempotency_key": uid()}
        ).json()
        assert (
            admin.post(
                f"{PREFIX}/executions/{run['id']}/approve",
                json={"confirm_scope_hash": run["scope_hash"], "max_duration_seconds": 60},
            ).status_code
            == 200
        )
        assert (
            viewer.post(
                f"{PREFIX}/executions/{run['id']}/start", json={"confirm": True}
            ).status_code
            == 200
        )
        assert worker.claim_next() == run["id"]
        assert (
            admin.request("DELETE", f"{listing}/{viewer_id}", json={"confirm": True}).status_code
            == 204
        )
        worker.process_run(run["id"])
        assert admin.get(f"{PREFIX}/executions/{run['id']}").json()["state"] == "CANCELLED"
        assert viewer.get(f"{PREFIX}/labs").status_code == 403
        assert (
            viewer.get(f"{PREFIX}/labs", headers={HEADER: LEGACY_WORKSPACE_ID}).status_code == 200
        )
        assert viewer.get(f"{PREFIX}/users").status_code == 403

        recovery = queued(admin, lab)
        assert worker.claim_next() == recovery["id"]
        with workspace_db.session_in(workspaces) as db:
            stale = db.get(CampaignRun, recovery["id"])
            stale.deadline_at = stale.heartbeat_at = now() - timedelta(minutes=5)
            db.commit()
        assert worker.recover_abandoned() == 1
        assert admin.get(f"{PREFIX}/executions/{recovery['id']}").json()["state"] == "TIMED_OUT"
        assert admin.get(f"{PREFIX}/labs").json()["items"][0]["active_run_id"] is None


def test_scheduler_reports_are_bound_to_the_claimed_workspace(workspaces, pg_engine):
    with login("administrator") as admin:
        schedules = []
        for workspace in (LEGACY_WORKSPACE_ID, workspaces):
            admin.headers[HEADER] = workspace
            item, _ = proposal(admin, max_occurrences=1)
            with Session(pg_engine) as db:
                schedule = db.get(Schedule, item["id"])
                instant = now() - timedelta(milliseconds=10)
                schedule.starts_at = schedule.next_due_at = instant
                schedule.plan_hash = scheduling.digest(scheduling.plan(schedule))
                db.commit()
            item = admin.get(f"{PREFIX}/schedules/{item['id']}").json()
            approve(admin, item)
            assert scheduling.dispatch_one(instant)
            run = admin.get(f"{PREFIX}/schedules/{item['id']}/occurrences").json()["items"][0][
                "run_id"
            ]
            assert worker.claim_next() == run
            worker.process_run(run)
            assert scheduled_reports.process_one()
            path = f"{PREFIX}/schedules/{item['id']}/reports"
            report = admin.get(path).json()["items"][0]
            assert report["state"] == "READY"
            assert admin.get(f"{path}/{report['id']}").json()["run"]["id"] == run
            schedules.append((workspace, path, report["id"]))
        for current, _, _ in schedules:
            admin.headers[HEADER] = current
            for owner, path, report in schedules:
                expected = 200 if owner == current else 404
                assert admin.get(path).status_code == expected
                assert admin.get(f"{path}/{report}?format=html").status_code == expected


def test_backup_fingerprints_workspace_policies_and_refuses_filtered_inventory(
    workspaces, pg_engine
):
    from aegis.operations.backup import compare, inventory

    with database.session_factory()() as runtime:
        schema = runtime.scalar(text("SELECT current_schema()"))
        with pytest.raises(ValueError, match="Unsupported database features"):
            inventory(lambda sql: runtime.scalars(text(sql)).all(), schema)
    with Session(pg_engine) as db:

        def read(sql):
            return db.scalars(text(sql)).all()

        original = inventory(read, schema)
        assert original["tables"]["workspaces"]["rows"] == 2
        assert original["structure"]["policies"]["rows"] == 29
        db.execute(
            text("""
            ALTER POLICY workspace_boundary ON campaign_runs
            USING (workspace_id = current_setting('aegis.workspace_id', true))
        """)
        )
        changed = inventory(read, schema)
        assert original["tables"] == changed["tables"]
        with pytest.raises(ValueError, match="inventory differs"):
            compare(original, changed)
        db.rollback()


def test_account_role_update_only_syncs_existing_legacy_membership(workspaces):
    with login("administrator") as admin, login("operator") as operator:
        user_id = operator.get(f"{PREFIX}/auth/me").json()["id"]
        admin.headers[HEADER] = workspaces
        path = f"{PREFIX}/workspace/members"
        added = admin.post(path, json={"username": "operator", "role": "viewer", "confirm": True})
        assert added.status_code == 201

        with database.session_factory()() as db:
            db.execute(text("UPDATE users SET role='administrator' WHERE id=:id"), {"id": user_id})
            db.commit()
        items = operator.get(f"{PREFIX}/workspaces").json()["items"]
        assert {item["id"]: item["role"] for item in items} == {
            LEGACY_WORKSPACE_ID: "administrator",
            workspaces: "viewer",
        }

        admin.headers[HEADER] = LEGACY_WORKSPACE_ID
        assert (
            admin.request("DELETE", f"{path}/{user_id}", json={"confirm": True}).status_code == 204
        )
        with database.session_factory()() as db:
            db.execute(text("UPDATE users SET role='operator' WHERE id=:id"), {"id": user_id})
            db.commit()
        items = operator.get(f"{PREFIX}/workspaces").json()["items"]
        assert {item["id"]: item["role"] for item in items} == {workspaces: "viewer"}
