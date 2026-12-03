"""Native fixture tests on a disposable Windows CI runner."""

import hashlib
import os
import subprocess
import sys
import time
import unittest
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from aegis.lab_runner import windows_runner
from aegis.lab_runner.engine import Conflict
from aegis.lab_runner.protocol import BoundRequest, JobSpec, WindowsJobSpec, WindowsRunnerIdentity
from pydantic import ValidationError


class WindowsRunnerTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory())).resolve()
        self.binary = Path(os.environ["AEGIS_WINDOWS_TEST_MARKER"]).resolve()
        self.work = self.root / "work"
        self.state = self.root / "journal"
        self.work.mkdir()
        self.state.mkdir()
        self.enterContext(patch.object(windows_runner, "MARKER_PROGRAM", self.binary))
        self.enterContext(patch.object(windows_runner, "WORK_DIR", self.work))
        self.enterContext(patch.object(windows_runner, "STATE_DIR", self.state))
        self.identity = WindowsRunnerIdentity(
            runner_id=uuid4(),
            laboratory_id=uuid4(),
            asset_id=uuid4(),
            os_build="26100.1",
            boot_id=uuid4(),
            executable_sha256=hashlib.sha256(self.binary.read_bytes()).hexdigest(),
        )
        self.until = datetime.now(UTC) + timedelta(minutes=3)

    def spec(self):
        return WindowsJobSpec(
            runner_id=self.identity.runner_id,
            laboratory_id=self.identity.laboratory_id,
            asset_id=self.identity.asset_id,
            job_id=uuid4(),
            marker=f"aegis-{uuid4()}",
            scope_hash="a" * 64,
            deadline_at=datetime.now(UTC) + timedelta(minutes=1),
        )

    def test_effect_receipt_cleanup_and_fence_after_restart(self):
        runner = windows_runner.WindowsRunner(self.identity, self.until)
        self.addCleanup(runner.close)
        with self.assertRaises(OSError):
            windows_runner.WindowsRunner(self.identity, self.until)
        spec = self.spec()
        view = runner.prepare(spec)
        self.assertEqual(list(self.work.iterdir()), [])
        wrong = BoundRequest(spec_hash=view.spec_hash, generation=uuid4())
        with self.assertRaises(Conflict):
            runner.start(spec.job_id, wrong)
        request = BoundRequest(spec_hash=view.spec_hash, generation=view.generation)
        runner.start(spec.job_id, request)
        stop = time.monotonic() + 8
        while (
            time.monotonic() < stop and (view := runner.journal.get(spec.job_id)).state == "RUNNING"
        ):
            time.sleep(0.03)
        self.assertEqual(view.state, "SUCCEEDED", view.reason)
        self.assertEqual(view.receipt.generation, view.generation)
        self.assertEqual(view.receipt.artifact_bytes, 43)
        marker = self.work / spec.job_id.hex / f"{spec.marker}.txt"
        self.assertEqual(marker.read_bytes(), (spec.marker + "\n").encode("ascii"))
        self.assertEqual(runner.start(spec.job_id, request), view)
        cleaned = runner.cleanup(spec.job_id, request)
        self.assertEqual(cleaned.cleanup_state, "CLEANED")
        self.assertEqual(list(self.work.iterdir()), [])
        runner.close()

        reopened = windows_runner.WindowsRunner(self.identity, self.until)
        self.addCleanup(reopened.close)
        self.assertEqual(reopened.start(spec.job_id, request), cleaned)
        self.assertEqual(reopened.cleanup(spec.job_id, request), cleaned)
        with self.assertRaises(Conflict):
            reopened.prepare(self.spec())

    def test_parent_exit_kills_suspended_process(self):
        from ctypes.wintypes import BOOL, DWORD, HANDLE

        from aegis.lab_runner.windows_process import (
            WAIT_OBJECT_0,
            close_handle,
            wait_process,
            winapi,
        )

        script = """\
import sys
from aegis.lab_runner.windows_process import MarkerProcess
process = MarkerProcess(*sys.argv[1:])
print(process.info.pid, flush=True)
sys.stdin.read(1)
"""
        with subprocess.Popen(
            [sys.executable, "-c", script, str(self.binary), str(self.work), self.spec().marker],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
        ) as parent:
            pid = int(parent.stdout.readline())
            open_process = winapi("OpenProcess", HANDLE, DWORD, BOOL, DWORD)
            child = open_process(0x00100000, False, pid)
            self.assertTrue(child)
            try:
                parent.kill()
                parent.wait(timeout=5)
                self.assertEqual(wait_process(child, 3000), WAIT_OBJECT_0)
            finally:
                close_handle(child)
        self.assertEqual(list(self.work.iterdir()), [])

    def test_closed_schema_and_marker_input(self):
        spec = self.spec().model_dump(mode="json")
        for key, value in (("command", "ignored"), ("path", "ignored"), ("marker", "../wrong")):
            with self.subTest(key=key), self.assertRaises(ValidationError):
                WindowsJobSpec.model_validate({**spec, key: value})
        with self.assertRaises(ValidationError):
            JobSpec.model_validate(spec)
        invalid = subprocess.run([str(self.binary), "../wrong"], cwd=self.work, check=False)
        self.assertEqual(invalid.returncode, 2)
        self.assertEqual(list(self.work.iterdir()), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
