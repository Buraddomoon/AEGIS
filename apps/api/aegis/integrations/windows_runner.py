"""Connection and adapter for the single Windows marker profile."""

import hashlib
import ssl
import time
from typing import Literal

from pydantic import Field, field_validator

from aegis.integrations.linux_runner import (
    LinuxMarkerAdapter,
    LinuxRunnerClient,
    RunnerConnection,
    RunnerUnavailable,
)
from aegis.integrations.windows_telemetry import Observation, collection, matches
from aegis.lab_runner.protocol import (
    WINDOWS_BEHAVIOR,
    WINDOWS_PROTOCOL,
    WINDOWS_TEST_ID,
    WindowsJobSpec,
    WindowsJobView,
    WindowsRunnerIdentity,
)


class WindowsConnection(RunnerConnection):
    test_id: Literal["windows-file-marker/v1"] = WINDOWS_TEST_ID
    server_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    identity: WindowsRunnerIdentity

    @field_validator("url")
    @classmethod
    def endpoint(cls, value):
        if value == "https://127.0.0.1:18443":  # Explicit private QEMU host forwarding.
            return value
        return RunnerConnection.endpoint(value)


class WindowsRunnerClient(LinuxRunnerClient):
    protocol = WINDOWS_PROTOCOL
    identity_type = WindowsRunnerIdentity
    view_type = WindowsJobView
    actions = ("start", "cancel", "cleanup")

    def tls_context(self):
        context = PinnedTLS(ssl.PROTOCOL_TLS_CLIENT)
        context.fingerprint = self.config.server_sha256
        context.load_verify_locations(cafile=str(self.config.server_ca))
        return context

    def preflight(self) -> WindowsRunnerIdentity:
        identity = super().preflight()
        if identity != self.config.identity:
            raise RunnerUnavailable("Build, identidade ou programa Windows divergente.")
        return identity


class PinnedTLS(ssl.SSLContext):
    def wrap_socket(self, *args, **kwargs):
        # httpcore's synchronous transport invokes this before sending HTTP bytes.
        socket = super().wrap_socket(*args, **kwargs)
        try:
            cert = socket.getpeercert(binary_form=True)
            if not cert or hashlib.sha256(cert).hexdigest() != self.fingerprint:
                raise ssl.SSLCertVerificationError("Certificado Windows fora da revisão.")
            return socket
        except BaseException:
            socket.close()
            raise


class WindowsMarkerAdapter(LinuxMarkerAdapter):
    spec_type = WindowsJobSpec
    renew_lease = False

    def profile(self):
        return WINDOWS_TEST_ID, WINDOWS_BEHAVIOR

    def collect(self, context, planned):
        view = self.jobs[context.execution_id]
        if not view.receipt:
            return collection(context, None)
        end = time.monotonic() + 4
        while time.monotonic() < end:
            self.guard()
            try:
                raw = self.client.request("GET", f"/v1/jobs/{view.spec.job_id}/telemetry")["event"]
                if raw is not None:
                    observed = Observation.model_validate(raw)
                    if matches(
                        observed,
                        view,
                        computer=planned["computer"],
                        executor_sid=planned["executor_sid"],
                    ):
                        return collection(context, observed)
                    break
            except (KeyError, RunnerUnavailable, ValueError):
                break
            time.sleep(0.2)
        return collection(context, None)
