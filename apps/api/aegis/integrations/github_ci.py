"""One reviewed GitHub Actions event and one pre-approved synthetic run."""

import hmac
import json
import re
from datetime import datetime
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, SecretStr, field_validator

from aegis.config import settings
from aegis.domain.validation import digest
from aegis.lab_registry import protected_read
from aegis.security import rate_limit

MAX_EVENT_BYTES = 4096
SIGNING_CONTEXT = b"aegis-github-ci/1\n"
SHA = Annotated[str, Field(pattern=r"^[0-9a-f]{40}$")]
IDENTIFIER = Annotated[str, Field(pattern=r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")]
REPOSITORY = Annotated[
    str, Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}$")
]
REF = Annotated[str, Field(pattern=r"^refs/heads/[a-zA-Z0-9][a-zA-Z0-9_./-]{0,159}$")]


class EventTarget(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True, hide_input_in_errors=True)

    repository_id: int = Field(gt=0, lt=2**63)
    repository: REPOSITORY
    event: Literal["push"]
    ref: REF
    commit: SHA

    @field_validator("commit")
    @classmethod
    def existing_commit(cls, value: str) -> str:
        if value == "0" * 40:
            raise ValueError("Commit obrigatório.")
        return value

    def coordinates(self) -> dict:
        return {
            "repository_id": self.repository_id,
            "repository": self.repository,
            "event": self.event,
            "ref": self.ref,
            "commit": self.commit,
        }

    def run_key(self) -> str:
        return "github-ci-" + digest(self.coordinates())


class Event(EventTarget):
    action: Literal["dispatch", "status"]
    delivery: IDENTIFIER
    timestamp: int = Field(gt=0, lt=2**53)


class Policy(EventTarget):
    format: Literal["aegis-github-ci/1"]
    workspace_id: IDENTIFIER
    campaign_id: IDENTIFIER
    run_id: IDENTIFIER
    approval_id: IDENTIFIER
    responsible_id: IDENTIFIER
    scope_hash: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
    expires_at: AwareDatetime
    hmac_key: SecretStr = Field(repr=False, exclude=True)

    @field_validator("hmac_key")
    @classmethod
    def hex_key(cls, value: SecretStr) -> SecretStr:
        if not re.fullmatch(r"[0-9a-f]{64}", value.get_secret_value()):
            raise ValueError("Chave HMAC inválida.")
        return value


def unique_fields(pairs):
    fields = {}
    for key, value in pairs:
        if key in fields:
            raise ValueError("Campo JSON duplicado.")
        fields[key] = value
    return fields


def load_policy() -> Policy:
    path = settings().github_ci_policy
    if path is None:
        raise HTTPException(404, "Integração CI/CD desativada.")
    try:
        raw = protected_read(path, MAX_EVENT_BYTES)
        # Validate duplicates before Pydantic parses the datetime from JSON.
        json.loads(raw, object_pairs_hook=unique_fields)
        return Policy.model_validate_json(raw)
    except (OSError, ValueError, RecursionError):
        raise HTTPException(503, "Política CI/CD indisponível ou inválida.") from None


def authenticate(policy: Policy, raw: bytes, signatures: list[str], instant: datetime) -> Event:
    if len(raw) > MAX_EVENT_BYTES:
        raise HTTPException(413, "Evento CI/CD excede o limite.")
    expected = hmac.digest(
        bytes.fromhex(policy.hmac_key.get_secret_value()), SIGNING_CONTEXT + raw, "sha256"
    ).hex()
    if (
        len(signatures) != 1
        or not re.fullmatch(r"sha256=[0-9a-f]{64}", signatures[0])
        or not hmac.compare_digest(f"sha256={expected}", signatures[0])
    ):
        raise HTTPException(401, "Assinatura CI/CD inválida.")
    rate_limit(f"github-ci:{policy.repository_id}", limit=30, seconds=60)
    try:
        event = Event.model_validate(json.loads(raw, object_pairs_hook=unique_fields))
    except (ValueError, RecursionError):
        raise HTTPException(422, "Evento CI/CD inválido.") from None
    if not instant.timestamp() - 300 <= event.timestamp <= instant.timestamp() + 30:
        raise HTTPException(401, "Assinatura CI/CD fora da janela de validade.")
    if event.coordinates() != policy.coordinates() or policy.expires_at <= instant:
        raise HTTPException(403, "Evento CI/CD fora da política aprovada.")
    return event
