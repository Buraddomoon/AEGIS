import hashlib
from datetime import UTC, datetime
from enum import StrEnum
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator

from aegis.lab_runner import atomic_policy, behavior_policy

PROTOCOL = "aegis-linux-runner/1"
TEST_ID = "linux-file-marker/v1"
WINDOWS_PROTOCOL = "aegis-windows-runner/1"
WINDOWS_TEST_ID = "windows-file-marker/v1"
WINDOWS_BEHAVIOR = "windows-file-marker"
MAX_EFFECT_SECONDS = 5
LEASE_SECONDS = 2
BehaviorTestId = Literal[
    "linux-process-canary/v1@5d16dd8867b4f8f06163311cfbdd1d754a03784c7c53212cb1709d29738b52e3",
    "linux-shell-canary/v1@1baab18c75ad4a6ce8534962582fd61ae490eef1240ea8db9245af1c092438cb",
]
TestId = (
    BehaviorTestId
    | Literal[
        "linux-file-marker/v1",
        "atomic-file-permissions/v1@9e283889776cbd42ebf9b7b25bc1ebfbad452157398ecbe0ab77415136c35673",
    ]
)


class Message(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class JobScope(Message):
    protocol: str
    test_id: str
    job_id: UUID
    laboratory_id: UUID
    asset_id: UUID
    runner_id: UUID
    marker: str = Field(pattern=r"^aegis-[0-9a-f-]{36}$")
    scope_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    deadline_at: AwareDatetime

    @field_validator("deadline_at")
    @classmethod
    def utc(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)

    @field_validator("marker")
    @classmethod
    def marker_uuid(cls, value: str) -> str:
        if str(UUID(value[6:])) != value[6:]:
            raise ValueError("Marcador deve usar UUID canônico.")
        return value


class JobSpec(JobScope):
    protocol: Literal["aegis-linux-runner/1"] = PROTOCOL
    test_id: TestId = TEST_ID


class WindowsJobSpec(JobScope):
    protocol: Literal["aegis-windows-runner/1"] = WINDOWS_PROTOCOL
    test_id: Literal["windows-file-marker/v1"] = WINDOWS_TEST_ID


class BoundRequest(Message):
    spec_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    generation: UUID


class JobState(StrEnum):
    PREPARED = "PREPARED"
    RUNNING = "RUNNING"
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    TIMED_OUT = "TIMED_OUT"
    INTERRUPTED = "INTERRUPTED"


class Receipt(Message):
    kind: Literal["execution_receipt"] = "execution_receipt"
    synthetic: Literal[False] = False
    source: str
    job_id: UUID
    runner_id: UUID
    laboratory_id: UUID
    asset_id: UUID
    test_id: str
    marker: str
    scope_hash: str
    artifact_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    artifact_bytes: int = Field(ge=1, le=256)
    started_at: AwareDatetime
    ended_at: AwareDatetime
    exit_code: Literal[0] = 0


class ExecutionReceipt(Receipt):
    source: Literal["aegis-linux-runner"] = "aegis-linux-runner"
    test_id: Literal["linux-file-marker/v1"] = TEST_ID


class WindowsExecutionReceipt(Receipt):
    source: Literal["aegis-windows-runner"] = "aegis-windows-runner"
    test_id: Literal["windows-file-marker/v1"] = WINDOWS_TEST_ID
    generation: UUID
    process_id: int = Field(gt=0)


class AtomicExecutionReceipt(ExecutionReceipt):
    test_id: Literal[
        "atomic-file-permissions/v1@9e283889776cbd42ebf9b7b25bc1ebfbad452157398ecbe0ab77415136c35673"
    ] = atomic_policy.TEST_ID
    mode_before: Literal[256]
    mode_after: Literal[384]


class BehaviorExecutionReceipt(ExecutionReceipt):
    test_id: BehaviorTestId
    child_pid: int = Field(gt=0)
    child_exit_code: Literal[0]
    stdout_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    stdout_bytes: int = Field(ge=0, le=43)

    @model_validator(mode="after")
    def expected_output(self):
        output = (
            (self.marker + "\n").encode("ascii")
            if self.test_id == behavior_policy.TEST_IDS["shell"]
            else b""
        )
        if (
            self.stdout_bytes != len(output)
            or self.stdout_sha256 != hashlib.sha256(output).hexdigest()
        ):
            raise ValueError("Stdout não corresponde ao perfil fixo revisado.")
        return self


class JobStatus(Message):
    spec: JobScope
    spec_hash: str
    generation: UUID
    state: JobState
    cleanup_state: Literal["PENDING", "CLEANED", "FAILED"]
    reason: str | None
    receipt: Receipt | None
    receipt_sha256: str | None

    @model_validator(mode="after")
    def cleanup_requires_terminal_state(self):
        if self.cleanup_state == "CLEANED" and self.state in (JobState.PREPARED, JobState.RUNNING):
            raise ValueError("Cleanup confirmado exige estado terminal do job.")
        return self


class JobView(JobStatus):
    spec: JobSpec
    receipt: BehaviorExecutionReceipt | AtomicExecutionReceipt | ExecutionReceipt | None

    @model_validator(mode="after")
    def receipt_test(self):
        if self.receipt is not None and self.receipt.test_id != self.spec.test_id:
            raise ValueError("Recibo de outro teste.")
        return self


class WindowsJobView(JobStatus):
    spec: WindowsJobSpec
    receipt: WindowsExecutionReceipt | None

    @model_validator(mode="after")
    def receipt_generation(self):
        if self.receipt and self.receipt.generation != self.generation:
            raise ValueError("Recibo de outra geração.")
        return self


class RunnerIdentity(Message):
    protocol: Literal["aegis-linux-runner/1"] = PROTOCOL
    runner_id: UUID
    laboratory_id: UUID
    asset_id: UUID
    platform: Literal["Linux"] = "Linux"
    tests: tuple[TestId, ...] = (TEST_ID,)
    max_concurrency: Literal[1] = 1
    max_effect_seconds: Literal[5] = 5
    lease_seconds: Literal[2] = 2
    limitation: str = "Comprovante do executor não é evidência de coleta ou detecção por SIEM."


class WindowsRunnerIdentity(Message):
    protocol: Literal["aegis-windows-runner/1"] = WINDOWS_PROTOCOL
    runner_id: UUID
    laboratory_id: UUID
    asset_id: UUID
    platform: Literal["Windows"] = "Windows"
    os_build: str = Field(pattern=r"^26100\.[0-9]+$")
    boot_id: UUID
    executable_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    tests: tuple[Literal["windows-file-marker/v1"]] = (WINDOWS_TEST_ID,)
    max_concurrency: Literal[1] = 1
    max_effect_seconds: Literal[5] = 5
    lease_seconds: Literal[5] = 5
