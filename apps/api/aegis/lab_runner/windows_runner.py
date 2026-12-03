"""One explicitly armed Windows marker, using the runner's durable job lifecycle."""

import hashlib
import logging
import os
import stat
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

from aegis.domain.validation import digest
from aegis.lab_runner.engine import ActiveEffect, Conflict, Runner
from aegis.lab_runner.journal import Journal
from aegis.lab_runner.protocol import (
    WindowsExecutionReceipt,
    WindowsJobSpec,
    WindowsJobView,
    WindowsRunnerIdentity,
)

log = logging.getLogger("aegis.windows_runner")
MARKER_PROGRAM = Path(r"C:\Program Files\AEGIS\aegis-marker.exe")
WORK_DIR = Path(r"C:\ProgramData\AEGIS\markers")
STATE_DIR = Path(r"C:\ProgramData\AEGIS\state")


def safe_path(path: Path, *, directory: bool):
    """Reject reparse points in the approved, ACL-protected path and its parents."""
    for parent in reversed(path.parents):
        info = parent.lstat()
        if (
            not stat.S_ISDIR(info.st_mode)
            or info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT
        ):
            raise ValueError("Diretório ancestral Windows divergiu.")
    info = path.lstat()
    if info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError("Reparse point fora do perfil Windows.")
    if directory:
        if not stat.S_ISDIR(info.st_mode):
            raise ValueError("Diretório Windows esperado.")
    elif not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError("Arquivo Windows regular e exclusivo esperado.")
    return info


class WindowsJournal(Journal):
    spec_type = WindowsJobSpec
    view_type = WindowsJobView

    @staticmethod
    def lock_instance(root: Path) -> int:
        import msvcrt

        safe_path(root, directory=True)
        for entry in root.iterdir():
            if entry.name not in {
                "instance.lock",
                "journal.sqlite3",
                "journal.sqlite3-wal",
                "journal.sqlite3-shm",
            }:
                raise ValueError("Objeto desconhecido no diretório de estado Windows.")
            safe_path(entry, directory=False)
        fd = os.open(root / "instance.lock", os.O_CREAT | os.O_RDWR | os.O_BINARY, 0o600)
        try:
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
        except BaseException:
            os.close(fd)
            raise
        return fd


class WindowsWorkspace:
    def __init__(self, root: Path):
        self.root = root
        self.identity = self.file_id(safe_path(root, directory=True))

    @staticmethod
    def file_id(info):
        return info.st_dev, info.st_ino

    def directory(self, spec: WindowsJobSpec) -> Path:
        if self.file_id(safe_path(self.root, directory=True)) != self.identity:
            raise ValueError("Workspace Windows substituído.")
        return self.root / spec.job_id.hex

    def read_marker(self, directory: Path, spec: WindowsJobSpec, *, allow_partial: bool = False):
        marker = directory / (spec.marker + ".txt")
        info = safe_path(marker, directory=False)
        with marker.open("rb") as stream:
            opened = os.fstat(stream.fileno())
            if self.file_id(info) != self.file_id(opened) or opened.st_nlink != 1:
                raise ValueError("Arquivo Windows mudou antes da leitura.")
            data = stream.read(44)
        expected = (spec.marker + "\n").encode("ascii")
        if data != expected and (not allow_partial or not expected.startswith(data)):
            raise ValueError("Artefato Windows fora do perfil fixo.")
        return data

    def close(self):
        pass


class WindowsRunner(Runner):
    def __init__(self, identity: WindowsRunnerIdentity, allowed_until: datetime):
        if (
            sys.platform != "win32"
            or sys.getwindowsversion().build != 26100
            or sys.maxsize <= 2**32
        ):
            raise ValueError("Runner exige Windows Server 2025 x64.")
        self.allowed_until = allowed_until
        self.program = MARKER_PROGRAM
        self.check_program(identity.executable_sha256)
        self.initialize(identity, WindowsWorkspace(WORK_DIR), STATE_DIR, WindowsJournal)

    def check_program(self, expected_hash: str):
        info = safe_path(self.program, directory=False)
        if not 0 < info.st_size <= 1024 * 1024:
            raise ValueError("Tamanho do programa Windows fora do perfil revisado.")
        with self.program.open("rb") as stream:
            if WindowsWorkspace.file_id(info) != WindowsWorkspace.file_id(
                os.fstat(stream.fileno())
            ):
                raise ValueError("Programa Windows mudou antes da leitura.")
            if hashlib.file_digest(stream, "sha256").hexdigest() != expected_hash:
                raise ValueError("Programa Windows fora da revisão autorizada.")

    def check_profile(self, spec):
        if (
            not isinstance(spec, WindowsJobSpec)
            or not datetime.now(UTC) < spec.deadline_at <= self.allowed_until
        ):
            raise Conflict("Perfil ou prazo fora da autorização Windows.")
        self.check_program(self.identity.executable_sha256)

    def admit_new_job(self, db, spec):
        if db.execute("SELECT 1 FROM jobs LIMIT 1").fetchone():
            raise Conflict("A autorização Windows já foi vinculada a um job.")

    def renew(self, identifier, request):
        raise Conflict("O lease Windows é de uso único e não renovável.")

    def supervise(self, spec: WindowsJobSpec, active: ActiveEffect):
        from aegis.lab_runner.windows_process import MarkerProcess

        outcome, reason, receipt = "FAILED", "Programa Windows não confirmou efeito.", None
        process = None
        process_ended = True
        try:
            directory = self.workspace.directory(spec)
            directory.mkdir()
            info = safe_path(directory, directory=True)
            with self.journal.connection() as db:
                db.execute("BEGIN IMMEDIATE")
                self.journal.event(db, spec.job_id, f"WORKSPACE:{info.st_dev}:{info.st_ino}")
            process = MarkerProcess(self.program, directory, spec.marker)
            process_ended = False
            started_at = datetime.now(UTC)
            if time.monotonic() < active.deadline and not active.cancelled.is_set():
                process.resume()
            while True:
                if active.cancelled.is_set() or time.monotonic() >= active.deadline:
                    process.stop()
                    process_ended = True
                    outcome = "CANCELLED" if active.cancelled.is_set() else "TIMED_OUT"
                    reason = "Término confirmado pelo Job Object."
                    break
                code = process.poll()
                if code is not None:
                    process_ended = True
                    if code == 0:
                        ended_at = datetime.now(UTC)
                        data = self.workspace.read_marker(directory, spec)
                        receipt = WindowsExecutionReceipt(
                            **spec.model_dump(exclude={"protocol", "deadline_at"}),
                            generation=active.generation,
                            process_id=process.info.pid,
                            started_at=started_at,
                            ended_at=ended_at,
                            artifact_bytes=len(data),
                            artifact_sha256=hashlib.sha256(data).hexdigest(),
                        )
                        outcome, reason = "SUCCEEDED", "Marcador confirmado pelo executor Windows."
                    break
                time.sleep(0.02)
        except Exception:
            log.exception("Falha no efeito Windows fixo %s", spec.job_id)
        finally:
            if process is not None:
                try:
                    process.stop()
                    process_ended = True
                except Exception:
                    log.exception("Término do processo Windows não confirmado.")
                finally:
                    process.close()
            if process_ended:
                value = receipt.model_dump(mode="json") if receipt else None
                with self.control:
                    try:
                        self.journal.update(
                            spec.job_id,
                            state=outcome,
                            reason=reason,
                            receipt=value,
                            receipt_hash=digest(value) if value else None,
                        )
                    finally:
                        self.active = None
            # Otherwise retain active ownership until explicit restart/reconciliation.

    def remove_artifacts(self, view: WindowsJobView):
        spec = view.spec
        directory = self.workspace.directory(spec)
        try:
            info = safe_path(directory, directory=True)
        except FileNotFoundError:
            return
        with self.journal.connection() as db:
            owner = db.execute(
                "SELECT 1 FROM events WHERE job_id=? AND action=?",
                (str(spec.job_id), f"WORKSPACE:{info.st_dev}:{info.st_ino}"),
            ).fetchone()
        if not owner:
            raise ValueError("Diretório Windows sem vínculo confirmado no diário.")
        entries = list(directory.iterdir())
        if entries:
            marker = directory / (spec.marker + ".txt")
            if entries != [marker]:
                raise ValueError("Objeto inesperado no diretório Windows do job.")
            self.workspace.read_marker(directory, spec, allow_partial=view.receipt is None)
            marker.unlink()
        directory.rmdir()
        if directory.exists():
            raise ValueError("Diretório Windows do job ainda presente.")
