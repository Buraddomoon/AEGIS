"""Start the approved Windows runner with mutual TLS and an explicit expiry."""

import argparse
import ssl
import sys
from datetime import UTC, datetime
from pathlib import Path

import uvicorn
from pydantic import AwareDatetime, Field

from aegis.integrations.windows_telemetry import COMPUTER, SID, Observation, matches
from aegis.lab_runner.protocol import Message, WindowsRunnerIdentity
from aegis.lab_runner.server import _application
from aegis.lab_runner.tls_peer import IdentityTLSProtocol, require_compatibility
from aegis.lab_runner.windows_runner import WindowsRunner, safe_path

OBSERVATIONS = Path(r"C:\ProgramData\AEGIS\observations")


class Configuration(Message):
    identity: WindowsRunnerIdentity
    allowed_until: AwareDatetime
    server_cert: Path
    server_key: Path
    client_ca: Path
    worker_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    computer: str = Field(pattern=COMPUTER)
    executor_sid: str = Field(pattern=SID)


def read_observation(view, config):
    if view.receipt is None:
        return None
    path = OBSERVATIONS / (view.spec.marker + ".json")
    try:
        safe_path(path, directory=False)
        with path.open("rb") as stream:
            value = Observation.model_validate_json(stream.read(8193))
        if matches(value, view, computer=config.computer, executor_sid=config.executor_sid):
            return value
    except (OSError, ValueError):
        return None
    return None


def require_windows_server(identity: WindowsRunnerIdentity):
    if sys.platform != "win32" or sys.maxsize <= 2**32:
        raise ValueError("Runner exige Windows Server 2025 x64.")
    import winreg

    with winreg.OpenKey(
        winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion"
    ) as key:
        build, _ = winreg.QueryValueEx(key, "CurrentBuildNumber")
        revision, _ = winreg.QueryValueEx(key, "UBR")
        installation_type, _ = winreg.QueryValueEx(key, "InstallationType")
        edition, _ = winreg.QueryValueEx(key, "EditionID")
    if (
        identity.os_build != f"{build}.{revision}"
        or installation_type != "Server Core"
        or edition not in {"ServerStandard", "ServerStandardEval"}
    ):
        raise ValueError("Windows Server Standard Core e build revisada são obrigatórios.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("configuration", type=Path)
    arguments = parser.parse_args()
    path = arguments.configuration
    safe_path(path, directory=False)
    with path.open("rb") as stream:
        config = Configuration.model_validate_json(stream.read(16385))
    require_windows_server(config.identity)
    if not datetime.now(UTC) < config.allowed_until:
        raise ValueError("Janela do runner Windows expirou.")
    require_compatibility()
    for path in (config.server_cert, config.server_key, config.client_ca):
        safe_path(path, directory=False)
    runner = WindowsRunner(config.identity, config.allowed_until)
    try:
        uvicorn.run(
            _application(
                config.identity,
                runner=runner,
                client_fingerprint=config.worker_sha256,
                observation=lambda view: read_observation(view, config),
            ),
            host="0.0.0.0",
            port=8443,
            workers=1,
            http=IdentityTLSProtocol,
            ssl_keyfile=str(config.server_key),
            ssl_certfile=str(config.server_cert),
            ssl_ca_certs=str(config.client_ca),
            ssl_cert_reqs=ssl.CERT_REQUIRED,
            proxy_headers=False,
            access_log=False,
            limit_concurrency=16,
            timeout_keep_alive=2,
            timeout_graceful_shutdown=8,
        )
    finally:
        runner.close()


if __name__ == "__main__":
    main()
