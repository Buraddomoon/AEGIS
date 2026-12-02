import sqlite3
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from aegis.integrations.wazuh_rule_package import (
    FORMAT,
    RULE_XML,
    NativeValidation,
    ReviewedManager,
    ReviewError,
    approve_package,
    prepare_package,
)
from aegis.models import User
from aegis.operations.wazuh_rule_deployment import RULE_NAME, DeploymentError, RuleDeployment


class ManagerFixture:
    def __init__(self, root):
        self.root = root
        self.target = ReviewedManager(
            laboratory_id=uuid4(),
            manager_id=uuid4(),
            manager_version="4.14.9",
            inventory_sha256="a" * 64,
        )
        self.installed = False
        self.restarts = []
        self.fail_restart = False
        self.fail_verification = False

    def reviewed_target(self):
        return self.target

    def restart(self):
        self.restarts.append(phases(self.root)[-1])
        if self.fail_restart:
            raise RuntimeError("internal fixture output must stay out of evidence")
        self.installed = (self.root / "rules" / RULE_NAME).exists()

    def verify_loaded(self, *, installed):
        if self.installed != installed or (installed and self.fail_verification):
            raise RuntimeError("fixture did not see expected loaded state")
        return ("c" if installed else "d") * 64


def phases(root):
    with sqlite3.connect(root / "deployment.sqlite3") as db:
        return [row[0] for row in db.execute("SELECT phase FROM events ORDER BY sequence")]


@pytest.fixture
def prepared(tmp_path):
    root = tmp_path / "private"
    manager = ManagerFixture(root)
    deployment = RuleDeployment(root, manager)
    requester = User(id=str(uuid4()), role="operator", active=True)
    reviewer = User(id=str(uuid4()), role="administrator", active=True)
    package = prepare_package(
        format_id=FORMAT,
        content=RULE_XML,
        operation_id=uuid4(),
        target=manager.target,
        requester=requester,
    )
    validation = NativeValidation(package_sha256=package.sha256, evidence_sha256="b" * 64)
    now = datetime.now(UTC)
    approval = approve_package(
        package,
        confirmed_sha256=package.sha256,
        validation=validation,
        current_target=manager.target,
        requester=requester,
        reviewer=reviewer,
        now=now,
        expires_at=now + timedelta(minutes=5),
    )
    apply_args = dict(
        requester=requester, reviewer=reviewer, authorized_package_sha256=package.sha256
    )
    return deployment, manager, package, approval, validation, apply_args


def test_apply_and_rollback_preserve_existing_rules_and_audited_intent(prepared):
    deployment, manager, package, approval, validation, args = prepared
    old = deployment.rules / "earlier.xml"
    old.write_bytes(b"<previous/>")
    assert deployment.apply(package, approval, validation, **args) == "c" * 64
    assert deployment.path.read_bytes() == RULE_XML
    deployment = RuleDeployment(deployment.root, manager)
    assert deployment.rollback(package, approval) == "d" * 64
    assert not deployment.path.exists()
    assert old.read_bytes() == b"<previous/>"
    assert manager.restarts == ["APPLY_INTENT", "ROLLBACK_INTENT"]
    assert phases(deployment.root) == ["APPLY_INTENT", "APPLIED", "ROLLBACK_INTENT", "ROLLED_BACK"]
    assert deployment.rollback(package, approval) == "d" * 64
    with pytest.raises(DeploymentError, match="já registrada"):
        deployment.apply(package, approval, validation, **args)


def test_requires_operational_authorization_and_current_roles_before_effect(prepared):
    deployment, manager, package, approval, validation, args = prepared
    with pytest.raises(DeploymentError, match="operacional"):
        deployment.apply(
            package, approval, validation, **(args | {"authorized_package_sha256": "0" * 64})
        )
    args["reviewer"].active = False
    with pytest.raises(ReviewError, match="administrador ativo"):
        deployment.apply(package, approval, validation, **args)
    assert phases(deployment.root) == []
    assert not deployment.path.exists()
    assert not manager.restarts


@pytest.mark.parametrize("failure", ["fail_restart", "fail_verification"])
def test_failure_keeps_review_and_allows_recovery_after_revocation(prepared, failure):
    deployment, manager, package, approval, validation, args = prepared
    setattr(manager, failure, True)
    with pytest.raises(DeploymentError, match="conciliação"):
        deployment.apply(package, approval, validation, **args)
    assert phases(deployment.root) == ["APPLY_INTENT", "APPLY_FAILED"]
    assert deployment.path.read_bytes() == RULE_XML
    assert b"internal fixture output" not in (deployment.root / "deployment.sqlite3").read_bytes()

    setattr(manager, failure, False)
    args["requester"].active = False
    args["reviewer"].active = False
    assert deployment.rollback(package, approval) == "d" * 64
    assert not deployment.path.exists()
    assert phases(deployment.root)[-2:] == ["ROLLBACK_INTENT", "ROLLED_BACK"]


def test_rollback_preserves_drifted_bytes_and_refuses_different_target(prepared):
    deployment, manager, package, approval, validation, args = prepared
    deployment.apply(package, approval, validation, **args)
    drift = b"X" * len(RULE_XML)
    deployment.path.write_bytes(drift)
    with pytest.raises(DeploymentError, match="Rollback inconclusivo"):
        deployment.rollback(package, approval)
    assert deployment.path.read_bytes() == drift
    manager.target = manager.target.model_copy(update={"inventory_sha256": "9" * 64})
    with pytest.raises(DeploymentError, match="Identidade do Manager"):
        deployment.rollback(package, approval)
    assert manager.restarts == ["APPLY_INTENT"]
    assert phases(deployment.root)[-1] == "ROLLBACK_FAILED"


def test_refuses_preexisting_rule_and_recovery_without_an_intent(prepared):
    deployment, manager, package, approval, validation, args = prepared
    deployment.path.write_bytes(RULE_XML)
    with pytest.raises(DeploymentError, match="divergente"):
        deployment.apply(package, approval, validation, **args)
    with pytest.raises(DeploymentError, match="intenção original"):
        deployment.rollback(package, approval)
    assert deployment.path.read_bytes() == RULE_XML
    assert not manager.restarts


def test_live_operation_serializes_other_writers(prepared):
    deployment, manager, package, approval, validation, args = prepared
    with deployment._locked_journal(), pytest.raises(BlockingIOError):
        deployment.apply(package, approval, validation, **args)
    assert not deployment.path.exists()
    assert not manager.restarts


def test_symlink_is_never_followed(prepared):
    deployment, manager, package, approval, validation, args = prepared
    other = deployment.root / "other.xml"
    other.write_bytes(RULE_XML)
    deployment.path.symlink_to(other)
    with pytest.raises(OSError):
        deployment.apply(package, approval, validation, **args)
    assert other.read_bytes() == RULE_XML
    assert deployment.path.is_symlink()
    assert not manager.restarts
