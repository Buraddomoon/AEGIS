"""Offline contract for advisory investigation drafts (aegis-assistance/1)."""

from collections.abc import Callable
from dataclasses import dataclass

from pydantic import BaseModel, ConfigDict, Field, ValidationError

PROFILE = "aegis-assistance/1"
MAX_EVIDENCE = 20
MAX_RESPONSE_BYTES = 8192


class SourceSelection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    citations: list[int] = Field(max_length=MAX_EVIDENCE)
    hypotheses: list[str] = Field(max_length=5)
    sigma: str | None = None


@dataclass(frozen=True)
class EvidenceReference:
    event_id: str
    evidence_hash: str
    kind: str
    synthetic: bool


@dataclass(frozen=True)
class Fact:
    citation: int
    event_id: str
    evidence_hash: str
    kind: str


@dataclass(frozen=True)
class InvestigationDraft:
    facts: tuple[Fact, ...]
    hypotheses: tuple[str, ...]
    sigma: str | None
    synthetic: bool = True
    profile: str = PROFILE


class AssistanceUnavailable(ValueError):
    """Fixed diagnostic suitable for callers and logs."""


def draft_investigation(
    events: tuple[EvidenceReference, ...],
    provider: Callable[[tuple[str, ...]], bytes] | None = None,
) -> InvestigationDraft:
    """Use only preselected synthetic evidence, within the caller's authorized scope."""
    if provider is None:
        raise AssistanceUnavailable("Assistência desativada.")
    if len(events) > MAX_EVIDENCE or any(not event.synthetic for event in events):
        raise AssistanceUnavailable("Escopo de assistência inválido.")

    # The provider sees only the fixed event vocabulary. The position is its citation.
    kinds = tuple(event.kind for event in events)
    if any(kind not in {"alert", "telemetry"} for kind in kinds):
        raise AssistanceUnavailable("Escopo de assistência inválido.")

    try:
        response = provider(kinds)
    except Exception:
        raise AssistanceUnavailable("Provedor indisponível.") from None

    if not isinstance(response, bytes) or len(response) > MAX_RESPONSE_BYTES:
        raise AssistanceUnavailable("Resposta de assistência inválida.")
    try:
        selection = SourceSelection.model_validate_json(response)
    except ValidationError:
        raise AssistanceUnavailable("Resposta de assistência inválida.") from None

    citations = selection.citations
    if len(set(citations)) != len(citations) or any(
        not 0 <= citation < len(events) for citation in citations
    ):
        raise AssistanceUnavailable("Citação de assistência inválida.")
    hypotheses = tuple(text.strip() for text in selection.hypotheses)
    if any(not text or len(text) > 400 for text in hypotheses):
        raise AssistanceUnavailable("Resposta de assistência inválida.")

    return InvestigationDraft(
        facts=tuple(
            Fact(
                citation, events[citation].event_id, events[citation].evidence_hash, kinds[citation]
            )
            for citation in citations
        ),
        hypotheses=hypotheses,
        sigma=selection.sigma,
    )
