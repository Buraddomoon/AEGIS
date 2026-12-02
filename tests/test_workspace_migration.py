"""Workspace ownership is enforced by PostgreSQL, including for SQL writers."""

import pytest
from aegis.db import session_factory
from aegis.models import LEGACY_WORKSPACE_ID, Workspace, uid
from aegis.scheduled_reports import process_one
from aegis.worker import claim_next, process_run
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from test_scheduled_reports import issue
from test_scheduling import ready

PREVIOUS = "f3b28c5d901a"


def contents(db):
    tables = (
        "campaign_runs",
        "approvals",
        "test_executions",
        "telemetry_events",
        "detection_evidence",
        "validation_results",
        "schedule_authorizations",
        "schedule_occurrences",
        "scheduled_reports",
        "audit_events",
    )
    return {
        table: db.scalars(
            text(f"SELECT to_jsonb(t) - 'workspace_id' FROM {table} t ORDER BY id")
        ).all()
        for table in tables
    }


def test_backfill_preserves_populated_history_and_inherits_identity_roles(admin):
    schedule, instant = ready(admin)
    _, run = issue(schedule, instant)
    assert claim_next() == run
    process_run(run)
    assert process_one()
    config = Config("alembic.ini")
    command.downgrade(config, PREVIOUS)
    with session_factory()() as db:
        before = contents(db)
        assert all(before.values())
        assert before["scheduled_reports"][0]["state"] == "READY"

    command.upgrade(config, "head")
    command.check(config)
    with session_factory()() as db:
        assert contents(db) == before
        for table in before:
            assert db.scalars(text(f"SELECT DISTINCT workspace_id FROM {table}")).all() == [
                LEGACY_WORKSPACE_ID
            ]
        assert db.execute(
            text("""
            SELECT u.username, m.role FROM users u JOIN workspace_memberships m ON m.user_id=u.id
            WHERE m.workspace_id=:workspace ORDER BY u.username
        """),
            {"workspace": LEGACY_WORKSPACE_ID},
        ).all() == [
            ("administrator", "administrator"),
            ("operator", "operator"),
            ("viewer", "viewer"),
        ]


def test_composite_constraints_and_immutable_ownership(admin):
    schedule, instant = ready(admin)
    _, run = issue(schedule, instant)
    other = uid()
    with session_factory()() as db:
        db.add(Workspace(id=other, name="Segundo workspace de fixture"))
        db.commit()
        for sql, constraint in (
            (
                "UPDATE approvals SET workspace_id=:other WHERE run_id=:run",
                "Workspace ownership is immutable",
            ),
            (
                "INSERT INTO execution_steps (id, created_at, run_id, state, message, workspace_id) "
                "VALUES (:id, now(), :run, 'QUEUED', 'fixture', :other)",
                "fk_execution_steps_run_id_workspace",
            ),
            (
                "INSERT INTO schedule_authorizations "
                "(id, created_at, schedule_id, approved_by, plan_hash, expires_at, revoked_at, workspace_id) "
                "SELECT :id, now(), schedule_id, approved_by, plan_hash, expires_at, now(), :other "
                "FROM schedule_authorizations WHERE schedule_id=:schedule",
                "fk_schedule_authorizations_schedule_id_workspace",
            ),
            (
                "INSERT INTO audit_events (id, created_at, action, resource_id, details, workspace_id) "
                "VALUES (:id, now(), 'fixture', 'fixture', '{}', NULL)",
                "not-null",
            ),
        ):
            params = {"id": uid(), "other": other, "run": run, "schedule": schedule["id"]}
            with pytest.raises(IntegrityError, match=constraint):
                db.execute(text(sql), params)
            db.rollback()
    with pytest.raises(
        DBAPIError, match="Additional workspaces exist|Workspace authorizations would change"
    ):
        command.downgrade(Config("alembic.ini"), PREVIOUS)
