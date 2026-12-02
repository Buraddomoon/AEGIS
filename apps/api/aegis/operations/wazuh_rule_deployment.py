"""Single-use, host-side deployment of the reviewed Wazuh rule."""

import fcntl
import os
import sqlite3
import stat
from contextlib import contextmanager
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Protocol

from aegis.integrations.wazuh_rule_package import (
    RULE_PATH,
    RULE_XML,
    NativeValidation,
    ReviewedManager,
    RuleApproval,
    RulePackage,
    check_approval,
)
from aegis.models import User
from aegis.operations.vault import private_directory, sync_directory

RULE_NAME = Path(RULE_PATH).name
RULE_SHA256 = sha256(RULE_XML).hexdigest()
TERMINAL = {"ROLLED_BACK"}


class DeploymentError(RuntimeError):
    pass


class Manager(Protocol):
    def reviewed_target(self) -> ReviewedManager: ...

    def verify_loaded(self, *, installed: bool) -> str:
        """Verify the running engine and return the hash of the evidence."""
        ...

    def restart(self) -> None: ...


class RuleDeployment:
    def __init__(self, root: Path, manager: Manager):
        private_directory(root)
        self.root = root
        self.rules = root / "rules"
        self.rules.mkdir(mode=0o755, exist_ok=True)
        info = self.rules.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o022:
            raise DeploymentError("Diretório da regra não está sob custódia do operador.")
        self.path = self.rules / RULE_NAME
        self.manager = manager

    @contextmanager
    def _locked_journal(self):
        fd = os.open(self.root / "deployment.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            path = self.root / "deployment.sqlite3"
            journal_fd = os.open(path, os.O_CREAT | os.O_RDONLY | os.O_NOFOLLOW, 0o600)
            os.close(journal_fd)
            db = sqlite3.connect(path)
            try:
                db.execute("PRAGMA synchronous=FULL")
                db.execute(
                    """CREATE TABLE IF NOT EXISTS events (
                        sequence INTEGER PRIMARY KEY, operation_id TEXT NOT NULL,
                        package_sha256 TEXT NOT NULL, phase TEXT NOT NULL,
                        reviewer_id TEXT NOT NULL, evidence_sha256 TEXT,
                        recorded_at TEXT NOT NULL
                    )"""
                )
                db.commit()
                sync_directory(self.root)
                yield db
            finally:
                db.close()
        finally:
            os.close(fd)

    @staticmethod
    def _event(db, package, approval, phase, evidence_sha256=None):
        with db:
            db.execute(
                "INSERT INTO events VALUES (NULL, ?, ?, ?, ?, ?, ?)",
                (
                    str(package.operation_id),
                    package.sha256,
                    phase,
                    str(approval.reviewer_id),
                    evidence_sha256,
                    datetime.now(UTC).isoformat(),
                ),
            )

    def _slot_hash(self):
        try:
            fd = os.open(self.path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        except FileNotFoundError:
            return None
        with os.fdopen(fd, "rb") as stream:
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_size != len(RULE_XML):
                raise DeploymentError("Arquivo dedicado diverge do perfil.")
            return sha256(stream.read(len(RULE_XML) + 1)).hexdigest()

    def _publish(self):
        with NamedTemporaryFile(dir=self.root, prefix=".rule-", delete_on_close=False) as staged:
            staged.write(RULE_XML)
            staged.flush()
            os.fchmod(staged.fileno(), 0o644)
            os.fsync(staged.fileno())
            os.link(staged.name, self.path)
            sync_directory(self.rules)
        sync_directory(self.root)

    def _verify(self, package, *, installed):
        expected = RULE_SHA256 if installed else None
        if self.manager.reviewed_target() != package.target or self._slot_hash() != expected:
            raise DeploymentError("Identidade do Manager ou conteúdo aplicado divergente.")
        evidence = self.manager.verify_loaded(installed=installed)
        if self.manager.reviewed_target() != package.target or self._slot_hash() != expected:
            raise DeploymentError("Identidade ou conteúdo mudou durante a verificação.")
        if len(evidence) != 64 or any(ch not in "0123456789abcdef" for ch in evidence):
            raise DeploymentError("Hash da evidência do Manager inválido.")
        return evidence

    def apply(
        self,
        package: RulePackage,
        approval: RuleApproval,
        validation: NativeValidation,
        *,
        requester: User,
        reviewer: User,
        authorized_package_sha256: str,
    ) -> str:
        if authorized_package_sha256 != package.sha256:
            raise DeploymentError("Autorização operacional para o pacote exato obrigatória.")
        with self._locked_journal() as db:
            if db.execute(
                "SELECT 1 FROM events WHERE operation_id=? LIMIT 1", (str(package.operation_id),)
            ).fetchone():
                raise DeploymentError("Operação já registrada no diário.")
            last = db.execute("SELECT phase FROM events ORDER BY sequence DESC LIMIT 1").fetchone()
            if last and last[0] not in TERMINAL:
                raise DeploymentError("Manager reservado por uma operação por reconciliar.")
            check_approval(
                package,
                approval,
                validation,
                current_target=self.manager.reviewed_target(),
                requester=requester,
                reviewer=reviewer,
                now=datetime.now(UTC),
            )
            self._verify(package, installed=False)
            check_approval(
                package,
                approval,
                validation,
                current_target=self.manager.reviewed_target(),
                requester=requester,
                reviewer=reviewer,
                now=datetime.now(UTC),
            )
            self._event(db, package, approval, "APPLY_INTENT", validation.evidence_sha256)
            try:
                self._publish()
                self.manager.restart()
                evidence = self._verify(package, installed=True)
                self._event(db, package, approval, "APPLIED", evidence)
                return evidence
            except Exception:
                self._event(db, package, approval, "APPLY_FAILED")
                raise DeploymentError(
                    "Aplicação inconclusiva. O journal exige conciliação."
                ) from None

    def rollback(self, package: RulePackage, approval: RuleApproval) -> str:
        with self._locked_journal() as db:
            last = db.execute(
                """SELECT operation_id, package_sha256, phase, reviewer_id, evidence_sha256
                   FROM events ORDER BY sequence DESC LIMIT 1"""
            ).fetchone()
            if (
                not last
                or (last[0], last[1], last[3])
                != (str(package.operation_id), package.sha256, str(approval.reviewer_id))
                or approval.package_sha256 != package.sha256
            ):
                raise DeploymentError("Rollback exige a intenção original e seu pacote.")
            if last[2] == "ROLLED_BACK":
                return last[4]
            if self.manager.reviewed_target() != package.target:
                raise DeploymentError("Identidade do Manager diverge do rollback autorizado.")
            self._event(db, package, approval, "ROLLBACK_INTENT")
            try:
                observed = self._slot_hash()
                if observed not in {None, RULE_SHA256}:
                    raise DeploymentError("Conteúdo divergente no arquivo dedicado.")
                if observed == RULE_SHA256:
                    self.path.unlink()
                    sync_directory(self.rules)
                self.manager.restart()
                evidence = self._verify(package, installed=False)
                self._event(db, package, approval, "ROLLED_BACK", evidence)
                return evidence
            except Exception:
                self._event(db, package, approval, "ROLLBACK_FAILED")
                raise DeploymentError(
                    "Rollback inconclusivo. O journal exige conciliação."
                ) from None
