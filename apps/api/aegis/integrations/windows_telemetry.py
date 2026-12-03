"""Normalize one independently collected Windows Security event."""

from datetime import timedelta
from pathlib import PureWindowsPath
from typing import Literal

from pydantic import AwareDatetime, Field

from aegis.domain.contracts import Collection, Event, ExecutionContext
from aegis.lab_runner.protocol import Message, WindowsJobView

SOURCE = "windows-security"
MARKER_ROOT = PureWindowsPath(r"C:\ProgramData\AEGIS\markers")
PROGRAM = PureWindowsPath(r"C:\Program Files\AEGIS\aegis-marker.exe")
SID = r"^S-1-[0-9]+(?:-[0-9]+){1,14}$"
COMPUTER = r"^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$"


class Observation(Message):
    event_id: Literal[4663]
    channel: Literal["Security"]
    provider: Literal["Microsoft-Windows-Security-Auditing"]
    computer: str = Field(pattern=COMPUTER)
    record_id: int = Field(gt=0)
    timestamp: AwareDatetime
    subject_sid: str = Field(pattern=SID)
    process_id: int = Field(gt=0)
    process_name: str = Field(max_length=260)
    object_name: str = Field(max_length=260)
    access_mask: int = Field(ge=0, le=0xFFFFFFFF)


def matches(observation: Observation, view: WindowsJobView, *, computer: str, executor_sid: str):
    spec, receipt = view.spec, view.receipt
    return bool(
        receipt
        and observation.computer.casefold() == computer.casefold()
        and observation.subject_sid == executor_sid
        and observation.process_id == receipt.process_id
        and PureWindowsPath(observation.process_name) == PROGRAM
        and PureWindowsPath(observation.object_name)
        == MARKER_ROOT / spec.job_id.hex / (spec.marker + ".txt")
        and observation.access_mask & 0x2
        and receipt.started_at - timedelta(seconds=2)
        <= observation.timestamp
        <= receipt.ended_at + timedelta(seconds=2)
    )


def collection(context: ExecutionContext, event: Observation | None) -> Collection:
    if event is None:
        return Collection(
            (), False, False, False, "Evento defensivo Windows não confirmado na janela."
        )
    return Collection(
        (
            Event(
                source_id=f"{event.computer}:{event.record_id}",
                source=SOURCE,
                timestamp=event.timestamp,
                laboratory_id=context.laboratory_id,
                asset_id=context.asset_id,
                execution_id=context.execution_id,
                marker=context.marker,
                behavior=context.behavior,
                kind="telemetry",
                rule_id=None,
                synthetic=False,
                raw=event.model_dump(mode="json"),
            ),
        ),
        True,
        False,
        True,
        diagnostics=("Auditoria 4663 observada. Fonte de alertas indisponível.",),
    )
