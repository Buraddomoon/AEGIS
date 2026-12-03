"""Durable PostgreSQL worker. No imported commands or remote execution path."""

import logging
import signal
import threading
import time
from datetime import timedelta

from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.orm import undefer

from aegis import linux_labs, telemetry, worker_heartbeat, workspace_db
from aegis.catalog import store as catalog
from aegis.config import require_normal_operation, settings
from aegis.db import session_factory
from aegis.domain.contracts import ExecutionAdapter, ExecutionContext
from aegis.domain.states import ACTIVE, State
from aegis.domain.validation import LOGIC_VERSION, digest, validate
from aegis.integrations.demo import DemoExecutionAdapter, DemoTelemetryProvider
from aegis.integrations.linux_runner import LinuxMarkerAdapter
from aegis.integrations.windows_runner import WindowsMarkerAdapter
from aegis.models import (
    LEGACY_WORKSPACE_ID,
    Approval,
    CampaignRun,
    DetectionEvidence,
    Laboratory,
    TelemetryEvent,
    TestExecution,
    ValidationResult,
    Workspace,
    now,
)
from aegis.operations.diagnostics import RUN_STALE_SECONDS
from aegis.scheduled_reports import report_loop
from aegis.scheduling import authorization_valid, scheduler_loop
from aegis.services import EXECUTION_KINDS, move, real_labs, release_lab

log = logging.getLogger("aegis.worker")
stop = threading.Event()


class Interrupted(Exception):
    def __init__(self, state: State, reason: str):
        self.state = state
        super().__init__(reason)


def claim_next() -> str | None:
    require_normal_operation()
    with session_factory()() as db:
        scoped = workspace_db.scan(db)
        query = (
            select(CampaignRun)
            .where(CampaignRun.state == State.QUEUED)
            .order_by(CampaignRun.created_at)
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        run = db.scalar(query.options(undefer(CampaignRun.workspace_id)) if scoped else query)
        if not run:
            return None
        if scoped:
            workspace_db.scope(db, run.workspace_id)
        approval = db.scalar(select(Approval).where(Approval.run_id == run.id))
        lab = db.get(Laboratory, run.laboratory_id)
        if (
            not approval
            or approval.expires_at <= now()
            or not approval.used_at
            or run.scope.get("logic_version") != LOGIC_VERSION
            or approval.scope_hash != run.scope_hash
            or digest(run.scope) != run.scope_hash
            or not catalog.scope_valid(db, run.scope)
            or not lab
            or not lab.authorized
            or lab.kind not in EXECUTION_KINDS
            or lab.active_run_id != run.id
            or lab.environment_version != run.scope["environment_version"]
            or not authorization_valid(db, run, approval)
            or not real_labs(lab.kind).approval_valid(db, run, approval)
            or (not run.synthetic and not real_labs(lab.kind).verified(db, lab))
        ):
            move(
                db,
                run,
                State.REJECTED,
                "Pré-requisitos ou aprovação deixaram de ser válidos na fila.",
            )
            for item in db.scalars(select(TestExecution).where(TestExecution.run_id == run.id)):
                # Queued tests may be rejected before any effect.
                move(db, run, State.REJECTED, "Autorização revalidada e rejeitada.", item)
                item.ended_at = now()
            run.ended_at = now()
            release_lab(db, run)
            db.commit()
            return None
        if not run.deadline_at or run.deadline_at <= now():
            move(db, run, State.TIMED_OUT, "Prazo expirou enquanto aguardava worker.")
            for item in db.scalars(select(TestExecution).where(TestExecution.run_id == run.id)):
                move(db, run, State.TIMED_OUT, "Prazo expirado antes da execução.", item)
                item.ended_at = now()
            run.ended_at = now()
            release_lab(db, run)
            db.commit()
            return None
        move(db, run, State.PREPARING, "Worker adquiriu a execução de forma exclusiva.")
        run.started_at = run.heartbeat_at = now()
        for item in db.scalars(select(TestExecution).where(TestExecution.run_id == run.id)):
            move(
                db, run, State.PREPARING, "Verificação dos pré-requisitos do escopo aprovado.", item
            )
        db.commit()
        return run.id


def guard(run_id: str, workspace_id: str = LEGACY_WORKSPACE_ID) -> None:
    with workspace_db.session_in(workspace_id) as db:
        run = db.scalar(select(CampaignRun).where(CampaignRun.id == run_id).with_for_update())
        if not run or run.state not in ACTIVE:
            raise Interrupted(State.FAILED, "Execução perdeu a posse ou já foi finalizada.")
        if run.scope.get("logic_version") != LOGIC_VERSION:
            raise Interrupted(
                State.CANCELLED,
                "Versão da lógica aprovada difere do worker; nova aprovação necessária.",
            )
        if not catalog.scope_valid(db, run.scope):
            raise Interrupted(
                State.CANCELLED,
                "Catálogo ATT&CK alterado ou ausente no escopo aprovado; nova revisão necessária.",
            )
        if run.cancel_requested:
            raise Interrupted(State.CANCELLED, "Cancelamento solicitado; iniciando cleanup.")
        if not run.deadline_at or run.deadline_at <= now():
            raise Interrupted(State.TIMED_OUT, "Prazo absoluto de execução excedido.")
        lab = db.get(Laboratory, run.laboratory_id)
        if (
            not lab
            or lab.active_run_id != run.id
            or not lab.authorized
            or lab.environment_version != run.scope["environment_version"]
        ):
            raise Interrupted(State.FAILED, "Autorização ou versão do laboratório mudou.")
        if stop.is_set():
            raise Interrupted(State.CANCELLED, "Worker encerrando de forma controlada.")
        if run.schedule_id:
            approval = db.scalar(select(Approval).where(Approval.run_id == run.id))
            if not authorization_valid(db, run, approval):
                raise Interrupted(State.CANCELLED, "Autorização recorrente deixou de ser válida.")
        approval = db.scalar(select(Approval).where(Approval.run_id == run.id))
        if not real_labs(lab.kind).approval_valid(db, run, approval):
            raise Interrupted(State.CANCELLED, "Autorização ou identidades da aprovação mudaram.")
        run.heartbeat_at = now()
        db.commit()


def set_phase(run_id: str, state: State, message: str, workspace_id: str) -> None:
    guard(run_id, workspace_id)
    with workspace_db.session_in(workspace_id) as db:
        run = db.scalar(select(CampaignRun).where(CampaignRun.id == run_id).with_for_update())
        move(db, run, state, message)
        for item in db.scalars(select(TestExecution).where(TestExecution.run_id == run_id)):
            move(db, run, state, message, item)
        db.commit()
    time.sleep(settings().demo_step_seconds)


def context_for(run: CampaignRun, item: TestExecution, test: dict) -> ExecutionContext:
    return ExecutionContext(
        item.id,
        run.laboratory_id,
        item.asset_id,
        item.marker,
        test["behavior"],
        item.started_at or now(),
        item.ended_at or now(),
        run.synthetic,
        test["expected_rule"],
    )


def process_run(run_id: str, adapter: ExecutionAdapter | None = None) -> None:
    require_normal_operation()
    # Fence duplicate deliveries before entering cleanup's finally block.
    with session_factory()() as db:
        scoped = workspace_db.scan(db)
        query = select(CampaignRun).where(CampaignRun.id == run_id).with_for_update()
        owned = db.scalar(query.options(undefer(CampaignRun.workspace_id)) if scoped else query)
        if not owned or owned.state != State.PREPARING or owned.processing_started:
            return
        workspace_id = owned.workspace_id if scoped else LEGACY_WORKSPACE_ID
        if scoped:
            workspace_db.scope(db, workspace_id)
        owned.processing_started = True
        db.commit()
    remote = None
    contexts: dict[str, ExecutionContext] = {}
    collections = {}
    target, error = State.COMPLETED, None
    try:
        with workspace_db.session_in(workspace_id) as db:
            run = db.get(CampaignRun, run_id)
            if not run or run.state != State.PREPARING:
                return
            tests = {t["id"]: t for t in run.scope["test_definitions"]}
            items = db.scalars(
                select(TestExecution)
                .where(TestExecution.run_id == run_id)
                .order_by(TestExecution.test_id)
            ).all()
            for item in items:
                contexts[item.id] = context_for(run, item, tests[item.test_id])
        guard(run_id, workspace_id)
        if not run.synthetic:
            platform = run.scope.get("mode")
            backend = real_labs(platform)
            if run.scope["runner"] != backend.deployment_descriptor(run.laboratory_id):
                raise ValueError("Configuração do runner mudou antes da preparação.")
            remote = backend.scoped_client(run)
            adapter_type = WindowsMarkerAdapter if platform == "windows" else LinuxMarkerAdapter
            adapter = adapter_type(
                remote, run.deadline_at, run.scope_hash, lambda: guard(run_id, workspace_id)
            )
            with workspace_db.session_in(workspace_id) as db:
                for item in items:
                    linux_labs.ensure_dispatch(db, run, item)
                db.commit()  # Before ANY prepare RPC.
        else:
            adapter = adapter or DemoExecutionAdapter()
        for context in contexts.values():
            guard(run_id, workspace_id)
            adapter.prepare(context)
            if not run.synthetic:
                with workspace_db.session_in(workspace_id) as db:
                    linux_labs.persist_view(
                        db, context.execution_id, adapter.jobs[context.execution_id]
                    )
                    db.commit()
        set_phase(
            run_id,
            State.RUNNING,
            "Executando simulações em memória; dados sintéticos."
            if run.synthetic
            else "Executando marcador revisado no runner isolado.",
            workspace_id,
        )
        for item in items:
            guard(run_id, workspace_id)
            with workspace_db.session_in(workspace_id) as db:
                persisted = db.get(TestExecution, item.id)
                persisted.started_at = now()
                db.commit()
                context = context_for(run, persisted, tests[item.test_id])
            executed = adapter.execute(context)
            if not run.synthetic:
                with workspace_db.session_in(workspace_id) as db:
                    linux_labs.persist_view(db, item.id, adapter.jobs[item.id])
                    db.commit()
            guard(run_id, workspace_id)
            with workspace_db.session_in(workspace_id) as db:
                persisted = db.get(TestExecution, item.id)
                persisted.executed = executed
                if run.synthetic:
                    persisted.ended_at = now()
                contexts[item.id] = context_for(run, persisted, tests[item.test_id])
                db.commit()
        set_phase(
            run_id,
            State.COLLECTING,
            "Coletando eventos pelo contrato TelemetryProvider.",
            workspace_id,
        )
        for item in items:
            guard(run_id, workspace_id)
            collection = (
                DemoTelemetryProvider(tests[item.test_id]["demo_outcome"]).collect(
                    contexts[item.id]
                )
                if run.synthetic
                else telemetry.collect_real(
                    run_id,
                    contexts[item.id],
                    lambda: guard(run_id, workspace_id),
                    windows_adapter=adapter,
                )
                if isinstance(adapter, WindowsMarkerAdapter)
                else telemetry.collect_real(
                    run_id, contexts[item.id], lambda: guard(run_id, workspace_id)
                )
            )
            collections[item.id] = collection
            with workspace_db.session_in(workspace_id) as db:
                for event in collection.events:
                    db.add(
                        TelemetryEvent(
                            execution_id=item.id,
                            source_id=event.source_id,
                            source=event.source,
                            timestamp=event.timestamp,
                            kind=event.kind,
                            rule_id=event.rule_id,
                            synthetic=event.synthetic,
                            raw=event.raw,
                            sha256=digest(event.raw),
                        )
                    )
                db.commit()
        set_phase(
            run_id,
            State.VALIDATING,
            "Correlacionando marcador, ativo, comportamento, regra e tempo.",
            workspace_id,
        )
        for item in items:
            guard(run_id, workspace_id)
            with workspace_db.session_in(workspace_id) as db:
                executed = db.get(TestExecution, item.id).executed
                collection = collections[item.id]
                verdict = validate(
                    contexts[item.id],
                    collection,
                    executed,
                    run.scope["clock_skew_seconds"],
                    run.scope["ingestion_window_seconds"],
                )
                result = ValidationResult(
                    execution_id=item.id,
                    outcome=verdict.outcome,
                    reason=verdict.reason,
                    logic_version=LOGIC_VERSION,
                    synthetic=run.synthetic,
                    collection_complete=collection.complete,
                    telemetry_available=collection.telemetry_available,
                    alerts_available=collection.alerts_available,
                )
                db.add(result)
                db.flush()
                for event in verdict.evidence:
                    stored = db.scalar(
                        select(TelemetryEvent).where(
                            TelemetryEvent.execution_id == item.id,
                            TelemetryEvent.source == event.source,
                            TelemetryEvent.source_id == event.source_id,
                        )
                    )
                    db.add(
                        DetectionEvidence(
                            result_id=result.id, event_id=stored.id, reason=verdict.reason
                        )
                    )
                db.commit()
    except Interrupted as exc:
        target, error = exc.state, str(exc)
    except Exception:
        log.error("Run failed run_id=%s", run_id)
        target, error = (
            State.FAILED,
            "Falha interna no adaptador; consulte os logs locais do worker.",
        )
    finally:
        with workspace_db.session_in(workspace_id) as db:
            current = db.scalar(
                select(CampaignRun).where(CampaignRun.id == run_id).with_for_update()
            )
            if current and current.state in ACTIVE:
                if current.state != State.CLEANING_UP:
                    move(
                        db, current, State.CLEANING_UP, "Cleanup obrigatório de todos os contextos."
                    )
                for item in db.scalars(select(TestExecution).where(TestExecution.run_id == run_id)):
                    if item.state in ACTIVE and item.state != State.CLEANING_UP:
                        move(
                            db,
                            current,
                            State.CLEANING_UP,
                            "Executando cleanup obrigatório do contexto.",
                            item,
                        )
                current.requested_outcome = target
                db.commit()
        cleanup_failed = False
        for context in contexts.values():
            try:
                if adapter is not None:
                    adapter.cleanup(context)
                if not run.synthetic and isinstance(adapter, LinuxMarkerAdapter):
                    with workspace_db.session_in(workspace_id) as db:
                        view = adapter.jobs.get(context.execution_id)
                        if view:
                            linux_labs.persist_view(db, context.execution_id, view)
                        db.commit()
            except Exception:
                cleanup_failed = True
                log.error("Cleanup failed execution_id=%s", context.execution_id)
        if remote:
            remote.close()
        if cleanup_failed:
            target = State.CLEANUP_FAILED
            error = (
                "Cleanup falhou. Demo: nenhum efeito externo; revise logs, confirme contexto descartado e libere laboratório após inspeção."
                if run.synthetic
                else "Cleanup remoto não confirmado; reserva retida. Solicite recuperação verificada do job original, sem replay."
            )
        with workspace_db.session_in(workspace_id) as db:
            current = db.scalar(
                select(CampaignRun).where(CampaignRun.id == run_id).with_for_update()
            )
            if current and current.state == State.CLEANING_UP:
                if target == State.COMPLETED and current.cancel_requested:
                    target, error = State.CANCELLED, "Cancelamento confirmado durante cleanup."
                if target == State.COMPLETED and current.deadline_at <= now():
                    target, error = State.TIMED_OUT, "Prazo excedido durante cleanup."
                if target == State.COMPLETED:
                    approval = db.scalar(select(Approval).where(Approval.run_id == current.id))
                    from aegis.identities import approval_identities_valid

                    if not approval_identities_valid(db, current, approval):
                        target, error = State.CANCELLED, "Identidade revogada durante cleanup."
                if target == State.COMPLETED and current.schedule_id:
                    approval = db.scalar(select(Approval).where(Approval.run_id == current.id))
                    if not authorization_valid(db, current, approval):
                        target, error = (
                            State.CANCELLED,
                            "Autorização recorrente revogada durante cleanup.",
                        )
                move(
                    db,
                    current,
                    target,
                    error
                    or (
                        "Execução e cleanup demonstrativos concluídos."
                        if current.synthetic
                        else "Execução Linux e cleanup confirmados; validação limitada às evidências registradas."
                    ),
                )
                current.error, current.ended_at, current.heartbeat_at = error, now(), now()
                for item in db.scalars(select(TestExecution).where(TestExecution.run_id == run_id)):
                    if item.state == State.CLEANING_UP:
                        move(db, current, target, error or "Contexto liberado.", item)
                # Cleanup failures keep the lab reserved until an administrator reviews it.
                if target != State.CLEANUP_FAILED:
                    release_lab(db, current)
                db.commit()


def recover_abandoned() -> int:
    """Demo recovery and real quarantine; never replay unknown remote effects."""
    require_normal_operation()
    with session_factory()() as db:
        if workspace_db.scan(db):
            workspaces = db.scalars(select(Workspace.id).order_by(Workspace.id)).all()
        else:
            workspaces = [LEGACY_WORKSPACE_ID]
    return sum(recover_workspace(workspace_id) for workspace_id in workspaces)


def recover_workspace(workspace_id: str) -> int:
    recovered = 0
    with workspace_db.session_in(workspace_id) as db:
        stale = db.scalars(
            select(CampaignRun)
            .where(
                CampaignRun.state.in_(list(ACTIVE)),
                CampaignRun.deadline_at < now() - timedelta(seconds=30),
                CampaignRun.heartbeat_at < now() - timedelta(seconds=RUN_STALE_SECONDS),
            )
            .with_for_update(skip_locked=True)
        ).all()
        for run in stale:
            if not run.synthetic:
                if run.state != State.CLEANING_UP:
                    move(
                        db, run, State.CLEANING_UP, "Worker interrompido; efeito real não repetido."
                    )
                for item in db.scalars(select(TestExecution).where(TestExecution.run_id == run.id)):
                    if item.state in ACTIVE:
                        if item.state != State.CLEANING_UP:
                            move(
                                db,
                                run,
                                State.CLEANING_UP,
                                "Estado real desconhecido; iniciando quarentena.",
                                item,
                            )
                        move(
                            db,
                            run,
                            State.CLEANUP_FAILED,
                            "Cleanup remoto exige recuperação verificada.",
                            item,
                        )
                move(
                    db,
                    run,
                    State.CLEANUP_FAILED,
                    "Worker interrompido; reserve laboratório até confirmar cleanup do job original.",
                )
                run.error, run.ended_at = (
                    "Efeito real desconhecido; recuperação administrativa necessária.",
                    now(),
                )
                recovered += 1
                continue
            if run.state != State.CLEANING_UP:
                move(
                    db,
                    run,
                    State.CLEANING_UP,
                    "Recuperação após interrupção do worker; nenhuma repetição de testes.",
                )
            for item in db.scalars(select(TestExecution).where(TestExecution.run_id == run.id)):
                if item.state in ACTIVE:
                    if item.state != State.CLEANING_UP:
                        move(
                            db,
                            run,
                            State.CLEANING_UP,
                            "Descartando contexto demonstrativo abandonado.",
                            item,
                        )
                    move(
                        db,
                        run,
                        State.TIMED_OUT,
                        "Worker interrompido; contexto sintético liberado.",
                        item,
                    )
            move(
                db,
                run,
                State.TIMED_OUT,
                "Worker interrompido; cleanup sintético recuperado. Revisar resultados parciais.",
            )
            run.error, run.ended_at = "Worker interrompido; execução não repetida.", now()
            release_lab(db, run)
            recovered += 1
        db.commit()
    return recovered


def publish_heartbeat() -> None:
    redis_unavailable = False
    while not stop.is_set():
        try:
            with worker_heartbeat.client() as redis:
                redis.set(worker_heartbeat.KEY, now().isoformat(), ex=worker_heartbeat.TTL_SECONDS)
        except RedisError:
            if not redis_unavailable:
                log.warning("Worker heartbeat unavailable; durable queue remains in PostgreSQL")
            redis_unavailable = True
        else:
            if redis_unavailable:
                log.info("Worker heartbeat publication restored")
            redis_unavailable = False
        stop.wait(worker_heartbeat.INTERVAL_SECONDS)


def main() -> None:
    require_normal_operation()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    log.info(
        "AEGIS worker: transactional PostgreSQL queue; Demo and opt-in allowlisted Linux marker"
    )
    scheduler = threading.Thread(
        target=scheduler_loop, args=(stop,), name="campaign-scheduler", daemon=True
    )
    scheduler.start()
    reporter = threading.Thread(target=report_loop, args=(stop,), name="demo-reports", daemon=True)
    reporter.start()
    heartbeat = threading.Thread(target=publish_heartbeat, name="worker-heartbeat", daemon=True)
    heartbeat.start()
    while not stop.is_set():
        try:
            recover_abandoned()
            run_id = claim_next()
            if run_id:
                process_run(run_id)
            else:
                stop.wait(settings().worker_poll_seconds)
        except Exception:
            log.error("Worker polling failed")
            stop.wait(2)
    scheduler.join(timeout=5)
    reporter.join(timeout=5)
    heartbeat.join(timeout=5)


if __name__ == "__main__":
    main()
