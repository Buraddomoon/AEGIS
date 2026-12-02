"""Offline review contract for one Wazuh laboratory rule."""

from datetime import datetime, timedelta
from difflib import unified_diff
from hashlib import sha256
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, StringConstraints

from aegis.domain.validation import digest
from aegis.models import User

FORMAT = "wazuh-rule-xml/1"
RULE_PATH = "/var/ossec/etc/rules/aegis_lab_review_probe.xml"
RULE_ID = 100201
RULE_XML = b"""\
<group name="aegis_lab_review,">
  <rule id="100201" level="3">
    <decoded_as>json</decoded_as>
    <field name="aegis_lab_review_probe" type="pcre2">\\Aissue-18-v1\\z</field>
    <description>AEGIS laboratory rule review probe</description>
  </rule>
</group>
"""
MAX_APPROVAL_WINDOW = timedelta(minutes=15)
Sha256 = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$", min_length=64, max_length=64)]


class ReviewError(ValueError):
    pass


class ReviewDocument(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)


class ReviewedManager(ReviewDocument):
    laboratory_id: UUID
    manager_id: UUID
    manager_version: Literal["4.14.9"]
    inventory_sha256: Sha256


class RulePackage(ReviewDocument):
    operation_id: UUID
    requester_id: UUID
    target: ReviewedManager

    def document(self) -> dict:
        xml = RULE_XML.decode("ascii")
        diff = unified_diff([], xml.splitlines(keepends=True), "/dev/null", RULE_PATH)
        return {
            "format": FORMAT,
            **self.model_dump(mode="json"),
            "rule_id": RULE_ID,
            "path": RULE_PATH,
            "expected_before": "absent",
            "rule_xml": xml,
            "rule_sha256": sha256(RULE_XML).hexdigest(),
            "diff": "".join(diff),
            "rollback": "remove_exact_candidate_and_verify_previous_state",
        }

    @property
    def sha256(self) -> str:
        return digest(self.document())


class NativeValidation(ReviewDocument):
    """Reference from a trusted validation record for this package and target."""

    package_sha256: Sha256
    evidence_sha256: Sha256


class RuleApproval(ReviewDocument):
    package_sha256: Sha256
    requester_id: UUID
    reviewer_id: UUID
    validation_sha256: Sha256
    issued_at: AwareDatetime
    expires_at: AwareDatetime


def prepare_package(
    *, format_id: str, content: bytes, operation_id: UUID, target: ReviewedManager, requester: User
) -> RulePackage:
    if format_id != FORMAT:
        raise ReviewError("Formato incompatível. O perfil aceita somente XML nativo Wazuh.")
    if content != RULE_XML:
        raise ReviewError("Conteúdo fora do perfil fixo da regra de laboratório.")
    if not requester.active or requester.role not in {"operator", "administrator"}:
        raise ReviewError("Solicitante ativo com papel de operador ou administrador obrigatório.")
    return RulePackage(operation_id=operation_id, requester_id=UUID(requester.id), target=target)


def approve_package(
    package: RulePackage,
    *,
    confirmed_sha256: str,
    validation: NativeValidation | None,
    current_target: ReviewedManager,
    requester: User,
    reviewer: User,
    now: datetime,
    expires_at: datetime,
) -> RuleApproval:
    if confirmed_sha256 != package.sha256:
        raise ReviewError("Hash confirmado diverge do pacote.")
    if validation is None:
        raise ReviewError("Validação oficial do pacote no alvo revisado obrigatória.")
    approval = RuleApproval(
        package_sha256=confirmed_sha256,
        requester_id=package.requester_id,
        reviewer_id=UUID(reviewer.id),
        validation_sha256=validation.evidence_sha256,
        issued_at=now,
        expires_at=expires_at,
    )
    check_approval(
        package,
        approval,
        validation,
        current_target=current_target,
        requester=requester,
        reviewer=reviewer,
        now=now,
    )
    return approval


def check_approval(
    package: RulePackage,
    approval: RuleApproval,
    validation: NativeValidation,
    *,
    current_target: ReviewedManager,
    requester: User,
    reviewer: User,
    now: datetime,
) -> None:
    """Check records already loaded from trusted storage and current authenticated accounts."""
    if approval.package_sha256 != package.sha256 or current_target != package.target:
        raise ReviewError("Pacote ou inventário do destino mudou desde a revisão.")
    if (
        validation.package_sha256 != approval.package_sha256
        or validation.evidence_sha256 != approval.validation_sha256
    ):
        raise ReviewError("Prova de validação diverge da aprovação.")
    if (
        package.requester_id != approval.requester_id
        or UUID(requester.id) != approval.requester_id
        or not requester.active
        or requester.role not in {"operator", "administrator"}
        or UUID(reviewer.id) != approval.reviewer_id
        or not reviewer.active
        or reviewer.role != "administrator"
        or approval.requester_id == approval.reviewer_id
    ):
        raise ReviewError("Revisão exige administrador ativo diferente do solicitante ativo.")
    if (
        now.utcoffset() is None
        or not approval.issued_at <= now < approval.expires_at
        or approval.expires_at - approval.issued_at > MAX_APPROVAL_WINDOW
    ):
        raise ReviewError("Aprovação fora da janela de validade.")
