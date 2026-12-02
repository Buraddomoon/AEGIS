"""Transaction-local PostgreSQL workspace context shared by API and worker."""

from contextlib import contextmanager

from sqlalchemy import event, select, text
from sqlalchemy.orm import Session

from aegis.db import session_factory
from aegis.models import LEGACY_WORKSPACE_ID, Workspace, WorkspaceMembership

SYSTEM = "*"
CONTEXT = "workspace_id"
SET_SCOPE = text("SELECT set_config('aegis.workspace_id', :workspace, true)")


class IsolationUnavailable(RuntimeError):
    pass


def installed(db: Session) -> bool:
    if "workspace_schema" not in db.info:
        db.info["workspace_schema"] = bool(
            db.scalar(text("SELECT to_regclass('workspace_memberships') IS NOT NULL"))
        )
    return db.info["workspace_schema"]


def _check_single_workspace(sql) -> None:
    # See workspace-create. Hold the lock throughout the transaction so an
    # installation cannot leave legacy mode partway through a bypassed read.
    sql.execute(text("SELECT pg_advisory_xact_lock_shared(16490873)"))
    if sql.scalar(select(Workspace.id).where(Workspace.id != LEGACY_WORKSPACE_ID).limit(1)):
        raise IsolationUnavailable("O papel do banco precisa aplicar as políticas de workspace.")


def assert_isolation(db: Session) -> None:
    # Owner-only tools and legacy fixtures can use a single-workspace schema.
    if not db.scalar(text("SELECT row_security_active('campaign_runs')")):
        _check_single_workspace(db)
        db.info["workspace_bypass"] = True


def current(db: Session) -> str:
    return db.info.get(CONTEXT, LEGACY_WORKSPACE_ID)


def scope(db: Session, workspace_id: str) -> None:
    previous = db.info.get(CONTEXT)
    if previous not in {None, SYSTEM, workspace_id}:
        raise RuntimeError("Workspace is already fixed for this session")
    db.execute(SET_SCOPE, {"workspace": workspace_id})
    db.info[CONTEXT] = workspace_id


@event.listens_for(Session, "after_begin")
def _restore_scope(db, transaction, connection):
    if transaction.nested:
        return
    if db.info.get("workspace_bypass"):
        _check_single_workspace(connection)
    if (workspace_id := db.info.get(CONTEXT)) is not None:
        connection.execute(SET_SCOPE, {"workspace": workspace_id})


@contextmanager
def session_in(workspace_id: str):
    with session_factory()() as db:
        if installed(db):
            assert_isolation(db)
            scope(db, workspace_id)
        yield db


def scan(db: Session) -> bool:
    """Only trusted background work scans all queues, before choosing an owner."""
    if not installed(db):
        return False
    assert_isolation(db)
    scope(db, SYSTEM)
    return True


def role(db: Session, user, workspace_id: str, *, lock: bool = False) -> str | None:
    if not user or not user.active:
        return None
    if not installed(db):
        return user.role if workspace_id == LEGACY_WORKSPACE_ID else None
    query = select(WorkspaceMembership.role).where(
        WorkspaceMembership.user_id == user.id,
        WorkspaceMembership.workspace_id == workspace_id,
    )
    return db.scalar(query.with_for_update(read=True) if lock else query)
