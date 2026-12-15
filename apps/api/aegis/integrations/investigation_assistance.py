"""Prepare a local advisory preview from the selected workspace's synthetic evidence."""

import json
from collections.abc import Callable
from dataclasses import asdict
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from aegis import queries
from aegis.domain.assistance import (
    MAX_EVIDENCE,
    AssistanceUnavailable,
    EvidenceReference,
    draft_investigation,
)
from aegis.domain.validation import digest
from aegis.integrations.yaml_import import parse_sigma
from aegis.models import (
    CampaignRun,
    DetectionEvidence,
    TelemetryEvent,
    TestExecution,
    ValidationResult,
)


def demo_provider(kinds: tuple[str, ...]) -> bytes:
    """Deliberately deterministic content apart from the new draft's rule identity."""
    sigma = None
    if "alert" in kinds:
        sigma = f"""title: Alerta sintético de exemplo
id: {uuid4()}
status: experimental
logsource:
  product: aegis_demo
detection:
  selection:
    kind: alert
  condition: selection
"""
    return json.dumps(
        {
            "citations": list(range(len(kinds))),
            "hypotheses": [
                "Uma regra experimental pode ajudar a investigar eventos sintéticos semelhantes."
                if sigma
                else "Esta seleção pode precisar de revisão manual da coleta."
            ],
            "sigma": sigma,
        }
    ).encode()


def preview(db: Session, run_id: str, provider: Callable[[tuple[str, ...]], bytes]) -> dict:
    run = queries.get_or_404(db, CampaignRun, run_id)
    if not run.synthetic or run.state != "COMPLETED":
        raise AssistanceUnavailable("Selecione uma execução sintética concluída.")

    # Read only the cited fields. Workspace RLS also applies to the scoped run lookup.
    statement = (
        select(
            TelemetryEvent.id, TelemetryEvent.sha256, TelemetryEvent.kind, TelemetryEvent.synthetic
        )
        .join(DetectionEvidence, DetectionEvidence.event_id == TelemetryEvent.id)
        .join(ValidationResult, ValidationResult.id == DetectionEvidence.result_id)
        .join(TestExecution, TestExecution.id == ValidationResult.execution_id)
        .where(TestExecution.run_id == run_id, TelemetryEvent.execution_id == TestExecution.id)
        .order_by(TelemetryEvent.timestamp, TelemetryEvent.id)
        .limit(MAX_EVIDENCE + 1)
    )
    sources = tuple(EvidenceReference(*row) for row in db.execute(statement))
    draft = draft_investigation(sources[:MAX_EVIDENCE], provider)
    if draft.sigma is not None:
        try:
            parse_sigma(draft.sigma)
        except Exception:
            raise AssistanceUnavailable("Rascunho Sigma inválido.") from None
    content = {
        **asdict(draft),
        "run_id": run_id,
        "sources_truncated": len(sources) > MAX_EVIDENCE,
        "sigma_sha256": digest(draft.sigma) if draft.sigma is not None else None,
    }
    return {**content, "draft_sha256": digest(content)}
