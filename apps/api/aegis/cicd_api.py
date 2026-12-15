"""Connect a reviewed CI event to the existing Demo approval and worker."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import or_, select, text
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from aegis import queries, services, workspace_db
from aegis.db import get_db
from aegis.domain.states import TERMINAL, State
from aegis.domain.validation import Outcome, digest
from aegis.integrations.github_ci import Event, Policy, authenticate, load_policy
from aegis.models import Approval, AuditEvent, CampaignRun, Laboratory, User, now
from aegis.reporting import build_report
from aegis.security import audit

router = APIRouter(tags=["CI/CD"])
ENQUEUED = "github_ci.enqueue"


async def verified(request: Request) -> tuple[Policy, Event]:
    policy = await run_in_threadpool(load_policy)
    event = await run_in_threadpool(
        authenticate,
        policy,
        await request.body(),
        request.headers.getlist("x-aegis-signature"),
        now(),
    )
    return policy, event


def lock_run(db: Session, policy: Policy) -> CampaignRun:
    if not workspace_db.installed(db):
        raise HTTPException(503, "Integração CI/CD exige isolamento de workspace.")
    workspace_db.assert_isolation(db)
    workspace_db.scope(db, policy.workspace_id)
    run = db.scalar(
        select(CampaignRun)
        .where(CampaignRun.id == policy.run_id, CampaignRun.workspace_id == policy.workspace_id)
        .with_for_update()
    )
    if run is None:
        raise HTTPException(404, "Execução CI/CD não encontrada.")
    if (
        run.requested_by != policy.responsible_id
        or run.campaign_id != policy.campaign_id
        or run.scope_hash != policy.scope_hash
        or digest(run.scope) != run.scope_hash
        or run.idempotency_key != policy.run_key()
        or run.schedule_id is not None
        or not run.synthetic
        or run.scope.get("synthetic") is not True
        or run.scope.get("mode") != "demo"
    ):
        raise HTTPException(409, "Execução diverge do escopo CI/CD revisado.")
    return run


def linked_event(db: Session, policy: Policy, delivery: str | None = None) -> AuditEvent | None:
    match = AuditEvent.details["commit"].astext == policy.commit
    if delivery is not None:
        match = or_(match, AuditEvent.details["delivery"].astext == delivery)
    link = db.scalars(
        select(AuditEvent)
        .where(
            AuditEvent.workspace_id == policy.workspace_id,
            AuditEvent.action == ENQUEUED,
            AuditEvent.details["repository_id"].astext == str(policy.repository_id),
            match,
        )
        .limit(2)
    ).all()
    if not link:
        return None
    if (
        len(link) != 1
        or link[0].resource_id != policy.run_id
        or link[0].actor_id != policy.responsible_id
        or link[0].details.get("approval_id") != policy.approval_id
        or any(link[0].details.get(key) != value for key, value in policy.coordinates().items())
    ):
        raise HTTPException(409, "Commit ou identificador de entrega já vinculado.")
    return link[0]


def enqueue(db: Session, run: CampaignRun, policy: Policy, event: Event) -> None:
    approval = db.scalar(select(Approval).where(Approval.run_id == run.id).with_for_update())
    lab = db.scalar(select(Laboratory).where(Laboratory.id == run.laboratory_id).with_for_update())
    if (
        run.state != State.PENDING_APPROVAL
        or approval is None
        or approval.id != policy.approval_id
        or approval.schedule_authorization_id is not None
        or lab is None
        or lab.kind != "demo"
    ):
        raise HTTPException(409, "Aprovação humana ou laboratório Demo indisponível.")
    people = {
        person.id: person
        for person in db.scalars(
            select(User)
            .where(User.id.in_((policy.responsible_id, approval.approved_by)))
            .order_by(User.id)
            .with_for_update(read=True)
            .execution_options(populate_existing=True)
        )
    }
    actor = people.get(policy.responsible_id)
    instant = now()
    if policy.expires_at <= instant or policy != load_policy():
        raise HTTPException(403, "Política CI/CD expirou ou mudou.")
    if actor is None:
        raise HTTPException(403, "Responsável CI/CD indisponível.")
    services.start_run(db, run.id, actor, commit=False, at=instant)
    # The policy may expire before the one-use human approval deadline.
    run.deadline_at = min(run.deadline_at, policy.expires_at)
    audit(
        db,
        actor.id,
        ENQUEUED,
        run.id,
        **policy.coordinates(),
        delivery=event.delivery,
        approval_id=approval.id,
        scope_hash=run.scope_hash,
        mode="demo",
        synthetic=True,
    )


def result(db: Session, run: CampaignRun, policy: Policy) -> dict:
    output = {
        **policy.coordinates(),
        "run_id": run.id,
        "state": run.state,
        "mode": "demo",
        "synthetic": True,
    }
    if run.state not in TERMINAL:
        return output
    report = build_report(queries.execution_detail(db, run.id))
    return {
        **output,
        "conclusion": conclusion(run.state, report["run"]["executions"]),
        "report_path": f"/api/v1/reports/{run.id}",
        "report_sha256": report["integrity_sha256"],
    }


def conclusion(state: str, executions: list[dict]) -> str:
    if state == State.CANCELLED:
        return "cancelled"
    if state == State.TIMED_OUT:
        return "timed_out"
    if state != State.COMPLETED or any(item["state"] != State.COMPLETED for item in executions):
        return "failure"
    outcomes = {(item.get("result") or {}).get("outcome") for item in executions}
    if Outcome.OBSERVED_NOT_ALERTED in outcomes:
        return "failure"
    # GitHub can treat neutral/skipped as a passing required check.
    return "success" if outcomes == {Outcome.DETECTED} else "action_required"


@router.post("/cicd/github")
def github_event(
    signed: Annotated[tuple[Policy, Event], Depends(verified)],
    db: Annotated[Session, Depends(get_db)],
) -> dict:
    policy, event = signed
    if event.action == "dispatch":
        # Lock the repository before choosing a run so policy replacement or
        # concurrent deliveries cannot create two links for the same commit.
        key = int.from_bytes(
            bytes.fromhex(digest(["github-ci", policy.repository_id])[:16]), "big", signed=True
        )
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": key})
    run = lock_run(db, policy)
    link = linked_event(db, policy, event.delivery if event.action == "dispatch" else None)
    if link is None and event.action == "dispatch":
        enqueue(db, run, policy, event)
        output = result(db, run, policy)
        db.commit()
        return output
    actor = db.get(User, policy.responsible_id)
    if workspace_db.role(db, actor, policy.workspace_id) not in ("operator", "administrator"):
        raise HTTPException(403, "Responsável CI/CD indisponível.")
    if policy.expires_at <= now() or policy != load_policy():
        raise HTTPException(403, "Política CI/CD expirou ou mudou.")
    if link is None:
        raise HTTPException(404, "Evento CI/CD ainda sem execução vinculada.")
    return result(db, run, policy)
