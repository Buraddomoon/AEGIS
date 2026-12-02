from datetime import UTC, datetime, timedelta
from hashlib import sha256
from uuid import UUID
from xml.etree.ElementTree import fromstring

import pytest
from aegis.integrations.wazuh_rule_package import (
    FORMAT,
    MAX_APPROVAL_WINDOW,
    RULE_PATH,
    RULE_XML,
    NativeValidation,
    ReviewedManager,
    ReviewError,
    RulePackage,
    approve_package,
    check_approval,
    prepare_package,
)
from aegis.models import User
from pydantic import ValidationError

NOW = datetime(2026, 12, 2, 12, tzinfo=UTC)


@pytest.fixture
def candidate():
    target = ReviewedManager(
        laboratory_id=UUID(int=1),
        manager_id=UUID(int=2),
        manager_version="4.14.9",
        inventory_sha256="a" * 64,
    )
    requester = User(id=str(UUID(int=3)), active=True, role="operator")
    reviewer = User(id=str(UUID(int=4)), active=True, role="administrator")
    package = prepare_package(
        format_id=FORMAT,
        content=RULE_XML,
        operation_id=UUID(int=5),
        target=target,
        requester=requester,
    )
    return package, requester, reviewer


@pytest.fixture
def review_input(candidate):
    package, requester, reviewer = candidate
    return dict(
        confirmed_sha256=package.sha256,
        validation=NativeValidation(package_sha256=package.sha256, evidence_sha256="b" * 64),
        current_target=package.target,
        requester=requester,
        reviewer=reviewer,
        now=NOW,
        expires_at=NOW + MAX_APPROVAL_WINDOW,
    )


def test_document_pins_exact_bytes_and_new_file_diff(candidate):
    package, _, _ = candidate
    document = package.document()
    xml = document["rule_xml"].encode("ascii")
    group = fromstring(xml)
    (rule,) = group
    assert rule.attrib == {"id": "100201", "level": "3"}
    assert [(element.tag, element.text) for element in rule] == [
        ("decoded_as", "json"),
        ("field", r"\Aissue-18-v1\z"),
        ("description", "AEGIS laboratory rule review probe"),
    ]
    assert document["rule_sha256"] == sha256(xml).hexdigest()
    assert document["path"] == RULE_PATH
    assert document["expected_before"] == "absent"
    assert document["diff"].startswith(f"--- /dev/null\n+++ {RULE_PATH}\n")
    added_lines = document["diff"].splitlines(keepends=True)[3:]
    assert "".join(line[1:] for line in added_lines) == document["rule_xml"]
    assert RulePackage.model_validate_json(package.model_dump_json()).sha256 == package.sha256
    with pytest.raises(ValidationError, match="frozen"):
        package.target.inventory_sha256 = "c" * 64


@pytest.mark.parametrize("format_id", ["sigma", "lucene", "json", "wazuh-rule-xml/2"])
def test_rejects_incompatible_formats(candidate, format_id):
    package, requester, _ = candidate
    with pytest.raises(ReviewError, match="Formato incompatível"):
        prepare_package(
            format_id=format_id,
            content=RULE_XML,
            operation_id=package.operation_id,
            target=package.target,
            requester=requester,
        )


@pytest.mark.parametrize(
    "content",
    [
        RULE_XML + b"\n",
        RULE_XML.replace(b"100201", b"100200"),
        RULE_XML.replace(b"level=", b'overwrite="yes" level='),
        b'<!DOCTYPE rule [<!ENTITY example "value">]><rule>&example;</rule>',
    ],
)
def test_rejects_even_well_formed_xml_outside_the_profile(candidate, content):
    package, requester, _ = candidate
    with pytest.raises(ReviewError, match="Conteúdo fora do perfil"):
        prepare_package(
            format_id=FORMAT,
            content=content,
            operation_id=package.operation_id,
            target=package.target,
            requester=requester,
        )


@pytest.mark.parametrize(
    "extra", [{"path": "/tmp/other.xml"}, {"url": "https://example.test"}, {"command": "restart"}]
)
def test_target_fields_cannot_select_paths_commands_or_urls(candidate, extra):
    package, _, _ = candidate
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        ReviewedManager.model_validate(package.target.model_dump() | extra)


def test_rejects_other_engine_version(candidate):
    package, _, _ = candidate
    with pytest.raises(ValidationError, match="4.14.9"):
        ReviewedManager.model_validate(package.target.model_dump() | {"manager_version": "4.15.0"})


def test_requires_confirmation_and_native_validation_for_exact_package(candidate, review_input):
    package, _, _ = candidate
    with pytest.raises(ReviewError, match="Hash confirmado"):
        approve_package(package, **(review_input | {"confirmed_sha256": "0" * 64}))
    with pytest.raises(ReviewError, match="Validação oficial"):
        approve_package(package, **(review_input | {"validation": None}))
    stale = NativeValidation(package_sha256="0" * 64, evidence_sha256="b" * 64)
    with pytest.raises(ReviewError, match="Prova de validação"):
        approve_package(package, **(review_input | {"validation": stale}))


@pytest.mark.parametrize(
    "change",
    ["requester_inactive", "requester_viewer", "reviewer_inactive", "reviewer_operator", "self"],
)
def test_requires_distinct_active_accounts_and_roles(candidate, review_input, change):
    package, requester, reviewer = candidate
    if change == "requester_inactive":
        requester.active = False
    elif change == "requester_viewer":
        requester.role = "viewer"
    elif change == "reviewer_inactive":
        reviewer.active = False
    elif change == "reviewer_operator":
        reviewer.role = "operator"
    else:
        requester.role = "administrator"
        review_input["reviewer"] = requester
    with pytest.raises(ReviewError, match="administrador ativo diferente"):
        approve_package(package, **review_input)


@pytest.mark.parametrize("seconds", [-1, 0, 901])
def test_cannot_issue_an_expired_or_overlong_approval(candidate, review_input, seconds):
    package, _, _ = candidate
    review_input["expires_at"] = NOW + timedelta(seconds=seconds)
    with pytest.raises(ReviewError, match="janela de validade"):
        approve_package(package, **review_input)


@pytest.mark.parametrize("field", ["laboratory_id", "manager_id", "inventory_sha256"])
def test_target_drift_invalidates_the_approval(candidate, review_input, field):
    package, _, _ = candidate
    approval = approve_package(package, **review_input)
    target_value = "b" * 64 if field == "inventory_sha256" else UUID(int=99)
    changed = ReviewedManager.model_validate(package.target.model_dump() | {field: target_value})
    recheck = dict(
        current_target=changed,
        requester=review_input["requester"],
        reviewer=review_input["reviewer"],
        now=NOW,
    )
    with pytest.raises(ReviewError, match="inventário do destino mudou"):
        check_approval(package, approval, review_input["validation"], **recheck)


def test_rechecks_exact_operation_evidence_validity_and_current_accounts(candidate, review_input):
    package, requester, reviewer = candidate
    approval = approve_package(package, **review_input)
    validation = review_input["validation"]
    recheck = dict(current_target=package.target, requester=requester, reviewer=reviewer, now=NOW)
    check_approval(package, approval, validation, **recheck)

    changed = RulePackage.model_validate(package.model_dump() | {"operation_id": UUID(int=99)})
    with pytest.raises(ReviewError, match="Pacote"):
        check_approval(changed, approval, validation, **recheck)

    changed_validation = NativeValidation(package_sha256=package.sha256, evidence_sha256="f" * 64)
    with pytest.raises(ReviewError, match="Prova de validação"):
        check_approval(package, approval, changed_validation, **recheck)

    for invalid_now in (approval.expires_at, NOW - timedelta(seconds=1), NOW.replace(tzinfo=None)):
        with pytest.raises(ReviewError, match="janela de validade"):
            check_approval(package, approval, validation, **(recheck | {"now": invalid_now}))

    reviewer.active = False
    with pytest.raises(ReviewError, match="administrador ativo diferente"):
        check_approval(package, approval, validation, **recheck)
