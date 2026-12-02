"""Bounded operational observations from persisted state, with no connector calls."""

import math
from datetime import datetime, timedelta

from sqlalchemy import func, literal, or_, select, text, union_all
from sqlalchemy.orm import Session

from aegis import worker_heartbeat
from aegis.domain.states import ACTIVE, State
from aegis.models import (
    Approval,
    CampaignRun,
    Laboratory,
    TelemetryCollection,
    TestExecution,
    ValidationResult,
    now,
)

GROUP_LIMIT = 100
DETAIL_LIMIT = 5
HISTORY_HOURS = 24
QUEUE_AGE_SECONDS = 30
QUEUE_DEPTH_WARNING = 10
RUN_STALE_SECONDS = 30
DB_STATEMENT_TIMEOUT_MS = 1000
DB_LOCK_TIMEOUT_MS = 250


def _age(instant: datetime, started: datetime | None) -> int | None:
    return max(0, int((instant - started).total_seconds())) if started else None


def _wait_seconds(value: str | None) -> float | None:
    try:
        seconds = float(value) if value else 0
    except ValueError:
        return None
    return seconds if math.isfinite(seconds) and 0.1 <= seconds <= 120 else None


def _snapshot(db: Session, instant: datetime) -> dict:
    history_start = instant - timedelta(hours=HISTORY_HOURS)
    run_fields = (
        CampaignRun.id.label("run_id"),
        CampaignRun.laboratory_id.label("lab_id"),
        CampaignRun.synthetic,
        CampaignRun.state,
    )
    findings = []

    def read(statement, code=None):
        # One extra row distinguishes an exact limit from a truncated count.
        rows = db.execute(statement.limit(GROUP_LIMIT + 1)).mappings().all()
        if code:
            findings.extend({"code": code, **row} for row in rows[:DETAIL_LIMIT])
        return rows, {
            "count": min(len(rows), GROUP_LIMIT),
            "truncated": len(rows) > GROUP_LIMIT,
            "details_truncated": len(rows) > DETAIL_LIMIT if code else False,
        }

    queued_query = (
        select(Approval.used_at.label("queued_at"))
        .select_from(CampaignRun)
        .outerjoin(Approval, Approval.run_id == CampaignRun.id)
        .where(CampaignRun.state == State.QUEUED)
        .order_by(Approval.used_at.asc().nulls_last(), CampaignRun.id)
    )
    queued, queue = read(queued_query)
    oldest = _age(instant, queued[0]["queued_at"]) if queued else None
    lagging = (
        db.execute(
            queued_query.add_columns(*run_fields, CampaignRun.deadline_at)
            .where(
                or_(
                    Approval.used_at <= instant - timedelta(seconds=QUEUE_AGE_SECONDS),
                    CampaignRun.deadline_at <= instant,
                )
            )
            .limit(DETAIL_LIMIT + 1)
        )
        .mappings()
        .all()
    )
    findings.extend(
        {
            "code": "queue_wait",
            "wait_seconds": _age(instant, row["queued_at"]),
            "deadline_expired": bool(row["deadline_at"] and row["deadline_at"] <= instant),
            **row,
        }
        for row in lagging[:DETAIL_LIMIT]
    )
    queue.update(
        oldest_seconds=oldest,
        depth_warning=queue["count"] >= QUEUE_DEPTH_WARNING,
        details_truncated=len(lagging) > DETAIL_LIMIT,
    )

    _, stalled = read(
        select(*run_fields, CampaignRun.heartbeat_at, CampaignRun.deadline_at)
        .where(
            CampaignRun.state.in_(ACTIVE),
            or_(
                CampaignRun.heartbeat_at.is_(None),
                CampaignRun.heartbeat_at <= instant - timedelta(seconds=RUN_STALE_SECONDS),
            ),
        )
        .order_by(CampaignRun.heartbeat_at.asc().nulls_first(), CampaignRun.id),
        "run_heartbeat",
    )
    _, cleanup = read(
        select(*run_fields, CampaignRun.ended_at)
        .join(
            Laboratory,
            (Laboratory.id == CampaignRun.laboratory_id)
            & (Laboratory.active_run_id == CampaignRun.id),
        )
        .where(CampaignRun.state == State.CLEANUP_FAILED)
        .order_by(CampaignRun.ended_at.desc().nulls_last(), CampaignRun.id),
        "cleanup_retained",
    )
    _, errors = read(
        select(*run_fields, CampaignRun.ended_at)
        .where(
            CampaignRun.state.in_((State.FAILED, State.TIMED_OUT)),
            CampaignRun.ended_at >= history_start,
        )
        .order_by(CampaignRun.ended_at.desc(), CampaignRun.id),
        "run_error",
    )
    # The collector's complete flag matters: a successful positive can stop
    # early, so window_satisfied=false alone must not create an incident.
    c, v = TelemetryCollection, ValidationResult
    real = (
        select(
            *run_fields,
            c.execution_id,
            c.ended_at.label("recorded_at"),
            c.started_at,
            c.attempts,
            c.complete,
            c.telemetry_available,
            c.alerts_available,
            c.window_satisfied,
            (c.provider == "unavailable").label("without_source"),
            func.left(
                CampaignRun.scope["telemetry"]["policy"]["ingestion_wait_seconds"].astext, 24
            ).label("wait_seconds"),
            CampaignRun.deadline_at,
        )
        .select_from(c)
        .join(TestExecution, TestExecution.id == c.execution_id)
        .join(CampaignRun, CampaignRun.id == TestExecution.run_id)
        .where(
            c.ended_at >= history_start,
            or_(~c.complete, ~c.telemetry_available, ~c.alerts_available),
        )
    )
    # Demo persists these flags with the validation result. NO_TELEMETRY
    # alone is a synthetic scenario with no collector failure.
    demo = (
        select(
            *run_fields,
            v.execution_id,
            v.created_at,
            literal(None),
            literal(None),
            v.collection_complete,
            v.telemetry_available,
            v.alerts_available,
            literal(None),
            literal(False),
            literal(None),
            CampaignRun.deadline_at,
        )
        .select_from(v)
        .join(TestExecution, TestExecution.id == v.execution_id)
        .join(CampaignRun, CampaignRun.id == TestExecution.run_id)
        .where(
            CampaignRun.synthetic.is_(True),
            v.synthetic.is_(True),
            v.created_at >= history_start,
            or_(~v.collection_complete, ~v.alerts_available),
        )
    )
    adverse = union_all(real, demo).subquery()
    previous = len(findings)
    _, collections = read(
        select(adverse).order_by(adverse.c.recorded_at.desc(), adverse.c.execution_id),
        "collection_incomplete",
    )
    for finding in findings[previous:]:
        finding["elapsed_seconds"] = _age(finding["recorded_at"], finding.pop("started_at"))
        finding["wait_seconds"] = _wait_seconds(finding["wait_seconds"])
    return {
        "observed_at": instant,
        "limits": {
            "group_limit": GROUP_LIMIT,
            "detail_limit": DETAIL_LIMIT,
            "history_hours": HISTORY_HOURS,
            "queue_age_seconds": QUEUE_AGE_SECONDS,
            "queue_depth_warning": QUEUE_DEPTH_WARNING,
            "run_stale_seconds": RUN_STALE_SECONDS,
            "worker_stale_seconds": worker_heartbeat.TTL_SECONDS,
            "db_statement_timeout_ms": DB_STATEMENT_TIMEOUT_MS,
            "db_lock_timeout_ms": DB_LOCK_TIMEOUT_MS,
        },
        "queue": queue,
        "stale_runs": stalled,
        "cleanup": cleanup,
        "recent_errors": errors,
        "recent_collections": collections,
        "findings": findings,
    }


def read(db: Session) -> dict:
    # Authentication used the same session for reads. Start a fresh, bounded
    # snapshot and release the connection before making the one Redis read.
    db.rollback()
    with db.begin():
        db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        db.execute(text(f"SET LOCAL statement_timeout = {DB_STATEMENT_TIMEOUT_MS}"))
        db.execute(text(f"SET LOCAL lock_timeout = {DB_LOCK_TIMEOUT_MS}"))
        result = _snapshot(db, now())
    result["worker"] = worker_heartbeat.read()
    return result
