"""Offline execution contract for synthetic fixtures associated with issue #134."""

import sqlite3
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from enum import StrEnum
from math import isfinite
from pathlib import Path
from threading import Lock
from time import monotonic, time
from typing import Final

from aegis.domain.contracts import ExecutionContext
from aegis.domain.validation import digest

type FixtureScope = tuple[str, str, str]  # Laboratory, asset, behavior.
_APPLICATION_ID = 0x41454746
_SCHEMA_VERSION = 1


class FixtureState(StrEnum):
    PREPARED = "PREPARED"
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"
    AMBIGUOUS = "AMBIGUOUS"
    TIMED_OUT = "TIMED_OUT"
    CANCELLED = "CANCELLED"


class FixtureStoreError(RuntimeError):
    """The local fixture journal cannot be used safely."""


class FixtureClockError(RuntimeError):
    """The clock returned an unusable timestamp."""


@dataclass(frozen=True)
class ExecutionFixture:
    result: FixtureState
    elapsed_seconds: float = 0

    def __post_init__(self) -> None:
        if not isinstance(self.result, FixtureState) or self.result not in {
            FixtureState.SUCCEEDED,
            FixtureState.FAILED,
            FixtureState.AMBIGUOUS,
        }:
            raise ValueError("Resultado inválido para a fixture de execução.")
        if not isfinite(self.elapsed_seconds) or self.elapsed_seconds < 0:
            raise ValueError("A duração da fixture deve ser finita e não negativa.")


@dataclass(frozen=True)
class FixtureReceipt:
    execution_id: str
    state: FixtureState
    synthetic: bool = field(default=True, init=False)


class CalderaFixtureAdapter:
    """Replay local outcomes synchronously using the ExecutionAdapter contract."""

    connected: Final = False

    def __init__(
        self,
        fixtures: Mapping[FixtureScope, ExecutionFixture] | None = None,
        *,
        timeout_seconds: float = 30,
        clock: Callable[[], float] | None = None,
        state_path: Path | None = None,
    ) -> None:
        if not isfinite(timeout_seconds) or timeout_seconds <= 0:
            raise ValueError("O timeout deve ser finito e positivo.")
        self._fixtures = dict(fixtures) if fixtures is not None else {}
        for scope, fixture in self._fixtures.items():
            if (
                not isinstance(scope, tuple)
                or len(scope) != 3
                or not all(isinstance(part, str) and part.strip() and part != "*" for part in scope)
                or not isinstance(fixture, ExecutionFixture)
            ):
                raise ValueError("Entrada inválida na allowlist de fixtures.")
        self._timeout_seconds = timeout_seconds
        self._clock = clock if clock is not None else (monotonic if state_path is None else time)
        self._lock = Lock()
        try:
            self._db = sqlite3.connect(
                state_path.absolute() if state_path is not None else ":memory:",
                timeout=1,
                check_same_thread=False,
            )
        except sqlite3.Error:
            raise FixtureStoreError("Não foi possível abrir o diário de fixtures.") from None
        self._db.row_factory = sqlite3.Row
        try:
            self._initialize()
        except BaseException:
            self._db.close()
            raise

    @contextmanager
    def _transaction(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            try:
                with self._db:
                    self._db.execute("BEGIN IMMEDIATE")
                    yield self._db
            except sqlite3.Error:
                raise FixtureStoreError("Falha na transação do diário de fixtures.") from None

    def _initialize(self) -> None:
        with self._transaction() as db:
            application_id = db.execute("PRAGMA application_id").fetchone()[0]
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if (application_id, version) == (_APPLICATION_ID, _SCHEMA_VERSION):
                db.execute(
                    "SELECT execution_id, scope_hash, fixture_state, elapsed, deadline, "
                    "observed_at, state FROM fixture_runs LIMIT 0"
                )
                return
            if application_id or version or db.execute("SELECT 1 FROM sqlite_schema").fetchone():
                raise FixtureStoreError("O arquivo não é um diário de fixtures compatível.")
            db.execute("""
                CREATE TABLE fixture_runs (
                    execution_id TEXT NOT NULL PRIMARY KEY,
                    scope_hash TEXT NOT NULL,
                    fixture_state TEXT NOT NULL CHECK (fixture_state IN ('SUCCEEDED', 'FAILED', 'AMBIGUOUS')),
                    elapsed REAL NOT NULL CHECK (elapsed >= 0),
                    deadline REAL NOT NULL,
                    observed_at REAL NOT NULL,
                    state TEXT NOT NULL CHECK (state IN (
                        'PREPARED', 'SUCCEEDED', 'FAILED', 'AMBIGUOUS', 'TIMED_OUT', 'CANCELLED'
                    ))
                ) STRICT
                """)
            db.execute(f"PRAGMA application_id = {_APPLICATION_ID}")
            db.execute(f"PRAGMA user_version = {_SCHEMA_VERSION}")

    def close(self) -> None:
        with self._lock:
            self._db.close()

    def _now(self) -> float:
        now = self._clock()
        if not isfinite(now):
            raise FixtureClockError("Horário inválido para o diário de fixtures.")
        return now

    @staticmethod
    def _scope_hash(context: ExecutionContext) -> str:
        if context.synthetic is not True or not context.execution_id.strip():
            raise ValueError("A fixture exige um contexto sintético com ID de execução.")
        # Observation timestamps can change between contract calls.
        return digest(
            (
                context.laboratory_id,
                context.asset_id,
                context.behavior,
                context.marker,
                context.expected_rule,
            )
        )

    @staticmethod
    def _lookup(db: sqlite3.Connection, execution_id: str, scope_hash: str) -> sqlite3.Row | None:
        run: sqlite3.Row | None = db.execute(
            "SELECT * FROM fixture_runs WHERE execution_id = ?", (execution_id,)
        ).fetchone()
        if run is not None and run["scope_hash"] != scope_hash:
            raise ValueError("O ID de execução já está vinculado a outro contexto.")
        return run

    def _prepared_run(self, db: sqlite3.Connection, context: ExecutionContext) -> sqlite3.Row:
        run = self._lookup(db, context.execution_id, self._scope_hash(context))
        if run is None:
            raise RuntimeError("A execução de fixture ainda não foi preparada.")
        return run

    def _fixture_for(self, context: ExecutionContext) -> ExecutionFixture | None:
        return self._fixtures.get((context.laboratory_id, context.asset_id, context.behavior))

    def prepare(self, context: ExecutionContext) -> None:
        scope_hash = self._scope_hash(context)
        with self._transaction() as db:
            if self._lookup(db, context.execution_id, scope_hash) is not None:
                return
            if not self._fixtures:
                raise ConnectionError("Caldera desconectado e sem fixtures locais.")
            fixture = self._fixture_for(context)
            if fixture is None:
                raise ValueError("Escopo ausente da allowlist de fixtures.")
            now = self._now()
            deadline = now + self._timeout_seconds
            if not isfinite(deadline) or deadline <= now:
                raise FixtureClockError("Prazo inválido para o diário de fixtures.")
            db.execute(
                """INSERT INTO fixture_runs
                   (execution_id, scope_hash, fixture_state, elapsed, deadline, observed_at, state)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    context.execution_id,
                    scope_hash,
                    fixture.result,
                    fixture.elapsed_seconds,
                    deadline,
                    now,
                    FixtureState.PREPARED,
                ),
            )

    def execute(self, context: ExecutionContext) -> bool:
        with self._transaction() as db:
            run = self._prepared_run(db, context)
            state = FixtureState(run["state"])
            if state is FixtureState.PREPARED:
                fixture = self._fixture_for(context)
                if fixture is None or (fixture.result, fixture.elapsed_seconds) != (
                    run["fixture_state"],
                    run["elapsed"],
                ):
                    raise ValueError("Fixture preparada diverge da allowlist atual.")
                state = self._resolve_pending(db, run, fixture.result, fixture.elapsed_seconds)
            return state is FixtureState.SUCCEEDED

    def receipt(self, context: ExecutionContext) -> FixtureReceipt:
        with self._transaction() as db:
            run = self._prepared_run(db, context)
            state = self._resolve_pending(db, run, FixtureState.PREPARED)
            return FixtureReceipt(context.execution_id, state)

    def _resolve_pending(
        self,
        db: sqlite3.Connection,
        run: sqlite3.Row,
        state: FixtureState,
        elapsed_seconds: float = 0,
    ) -> FixtureState:
        current = FixtureState(run["state"])
        if current is not FixtureState.PREPARED:
            return current
        now = self._now()
        if now < run["observed_at"] or elapsed_seconds >= run["deadline"] - now:
            state = FixtureState.TIMED_OUT
        if state is not current or now != run["observed_at"]:
            db.execute(
                "UPDATE fixture_runs SET state = ?, observed_at = ? WHERE execution_id = ?",
                (state, now, run["execution_id"]),
            )
        return state

    def cancel(self, context: ExecutionContext) -> None:
        with self._transaction() as db:
            self._resolve_pending(db, self._prepared_run(db, context), FixtureState.CANCELLED)

    def cleanup(self, context: ExecutionContext) -> None:
        scope_hash = self._scope_hash(context)
        with self._transaction() as db:
            run = self._lookup(db, context.execution_id, scope_hash)
            if run is not None:
                self._resolve_pending(db, run, FixtureState.CANCELLED)
