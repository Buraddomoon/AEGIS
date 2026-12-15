import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, closing
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock, create_autospec

import pytest
from aegis.domain.contracts import Collection, ExecutionAdapter, ExecutionContext, TelemetryProvider
from aegis.domain.validation import Outcome, validate
from aegis.integrations.caldera_fixture import (
    CalderaFixtureAdapter,
    ExecutionFixture,
    FixtureClockError,
    FixtureState,
    FixtureStoreError,
)
from aegis.integrations.demo import DemoTelemetryProvider

SCOPE = ("fixture-lab", "fixture-asset", "fixture-behavior")


@pytest.fixture
def context():
    instant = datetime(2026, 12, 7, tzinfo=UTC)
    laboratory, asset, behavior = SCOPE
    return ExecutionContext(
        "fixture-run", laboratory, asset, "fixture-marker", behavior, instant, instant, True, "rule"
    )


@pytest.fixture
def clock():
    return Mock(return_value=100.0)


@pytest.fixture
def adapter_factory():
    with ExitStack() as stack:

        def make_adapter(*args, **kwargs):
            return stack.enter_context(closing(CalderaFixtureAdapter(*args, **kwargs)))

        yield make_adapter


@pytest.mark.parametrize(
    ("state", "executed"),
    [(FixtureState.SUCCEEDED, True), (FixtureState.FAILED, False), (FixtureState.AMBIGUOUS, False)],
)
def test_contract_replays_once_and_preserves_terminal_receipt(
    adapter_factory, context, clock, state, executed
):
    adapter = adapter_factory({SCOPE: ExecutionFixture(state)}, clock=clock)
    execution: ExecutionAdapter = adapter
    assert adapter.connected is False
    execution.prepare(context)
    started = replace(context, started_at=context.started_at + timedelta(seconds=1))
    finished = replace(started, ended_at=started.started_at + timedelta(seconds=1))
    assert execution.execute(started) is executed
    receipt = adapter.receipt(finished)
    assert (receipt.execution_id, receipt.state, receipt.synthetic) == (
        context.execution_id,
        state,
        True,
    )

    clock.reset_mock()
    execution.prepare(finished)
    adapter.cancel(finished)
    execution.cleanup(finished)
    execution.cleanup(finished)
    assert execution.execute(started) is executed
    assert adapter.receipt(finished) == receipt
    clock.assert_not_called()


def test_empty_allowlist_reports_disconnected(adapter_factory, context):
    adapter = adapter_factory()
    assert adapter.connected is False
    with pytest.raises(ConnectionError, match="desconectado"):
        adapter.prepare(context)
    adapter.cleanup(context)
    with pytest.raises(RuntimeError, match="preparada"):
        adapter.receipt(context)


@pytest.mark.parametrize("field", ["laboratory_id", "asset_id", "behavior"])
def test_allowlist_requires_exact_scope(adapter_factory, context, field):
    fixture = ExecutionFixture(FixtureState.SUCCEEDED)
    fixtures = {SCOPE: fixture}
    adapter = adapter_factory(fixtures)
    changed = replace(context, **{field: "another-fixture"})
    fixtures[(changed.laboratory_id, changed.asset_id, changed.behavior)] = fixture
    with pytest.raises(ValueError, match="allowlist"):
        adapter.prepare(changed)
    adapter.prepare(context)
    assert adapter.execute(context)


@pytest.mark.parametrize("changes", [{"synthetic": False}, {"execution_id": " "}])
def test_invalid_context_is_rejected_for_all_calls(adapter_factory, context, changes):
    adapter = adapter_factory({SCOPE: ExecutionFixture(FixtureState.SUCCEEDED)})
    invalid = replace(context, **changes)
    for call in (
        adapter.prepare,
        adapter.execute,
        adapter.cancel,
        adapter.cleanup,
        adapter.receipt,
    ):
        with pytest.raises(ValueError, match="contexto sintético com ID"):
            call(invalid)


@pytest.mark.parametrize(
    "field", ["laboratory_id", "asset_id", "behavior", "marker", "expected_rule"]
)
def test_existing_id_cannot_be_rebound(adapter_factory, context, field):
    adapter = adapter_factory({SCOPE: ExecutionFixture(FixtureState.SUCCEEDED)})
    adapter.prepare(context)
    changed = replace(context, **{field: "conflicting-value"})
    for call in (
        adapter.prepare,
        adapter.execute,
        adapter.cancel,
        adapter.cleanup,
        adapter.receipt,
    ):
        with pytest.raises(ValueError, match="vinculado a outro contexto"):
            call(changed)
    assert adapter.execute(context)


@pytest.mark.parametrize("method", ["execute", "cancel", "receipt"])
def test_operations_require_prepare(adapter_factory, context, method):
    adapter = adapter_factory({SCOPE: ExecutionFixture(FixtureState.SUCCEEDED)})
    adapter.cleanup(context)
    with pytest.raises(RuntimeError, match="preparada"):
        getattr(adapter, method)(context)


@pytest.mark.parametrize("method", ["cancel", "cleanup"])
def test_stop_prevents_replay(adapter_factory, context, clock, method):
    adapter = adapter_factory({SCOPE: ExecutionFixture(FixtureState.SUCCEEDED)}, clock=clock)
    adapter.prepare(context)
    assert adapter.receipt(context).state is FixtureState.PREPARED
    stop = getattr(adapter, method)
    stop(context)
    stop(context)
    adapter.prepare(context)
    assert not adapter.execute(context)
    assert adapter.receipt(context).state is FixtureState.CANCELLED


@pytest.mark.parametrize(
    ("elapsed", "first_call", "expected"),
    [
        (2.0, "execute", FixtureState.SUCCEEDED),
        (3.0, "execute", FixtureState.TIMED_OUT),
        (5.0, "receipt", FixtureState.TIMED_OUT),
        (5.0, "cancel", FixtureState.TIMED_OUT),
        (5.0, "cleanup", FixtureState.TIMED_OUT),
    ],
)
def test_timeout_includes_queue_time_and_fixture_duration(
    adapter_factory, context, clock, elapsed, first_call, expected
):
    fixture = ExecutionFixture(FixtureState.SUCCEEDED, elapsed_seconds=elapsed)
    adapter = adapter_factory({SCOPE: fixture}, timeout_seconds=5, clock=clock)
    adapter.prepare(context)
    clock.return_value = 102.0 if first_call == "execute" else 105.0
    adapter.prepare(context)
    getattr(adapter, first_call)(context)
    assert adapter.receipt(context).state is expected
    clock.return_value = 200.0
    assert adapter.execute(context) is (expected is FixtureState.SUCCEEDED)
    assert adapter.receipt(context).state is expected


def test_concurrent_replays_resolve_the_fixture_only_once(adapter_factory, context, clock):
    adapter = adapter_factory({SCOPE: ExecutionFixture(FixtureState.AMBIGUOUS)}, clock=clock)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(adapter.prepare, [context] * 8))
        assert list(pool.map(adapter.execute, [context] * 8)) == [False] * 8
    assert adapter.receipt(context).state is FixtureState.AMBIGUOUS
    assert clock.call_count == 2  # One deadline and one terminal decision.


@pytest.mark.parametrize("invalid", [0, -1, float("nan"), float("inf")])
def test_invalid_timeout(invalid):
    with pytest.raises(ValueError, match="timeout"):
        CalderaFixtureAdapter(timeout_seconds=invalid)


@pytest.mark.parametrize("invalid", [-1, float("nan"), float("inf")])
def test_invalid_fixture_duration(invalid):
    with pytest.raises(ValueError, match="duração"):
        ExecutionFixture(FixtureState.SUCCEEDED, elapsed_seconds=invalid)


@pytest.mark.parametrize("state", [FixtureState.PREPARED, FixtureState.CANCELLED, "SUCCEEDED"])
def test_invalid_fixture_result(state):
    with pytest.raises(ValueError, match="Resultado inválido"):
        ExecutionFixture(state)


@pytest.mark.parametrize(
    ("state", "defensive_collection", "expected"),
    [
        (FixtureState.SUCCEEDED, Collection((), False, False), Outcome.INCONCLUSIVE),
        (FixtureState.SUCCEEDED, Collection((), True, True), Outcome.NO_TELEMETRY),
        (FixtureState.SUCCEEDED, None, Outcome.DETECTED),
        (FixtureState.AMBIGUOUS, None, Outcome.EXECUTION_FAILED),
    ],
)
def test_only_independent_defensive_collection_supplies_evidence(
    adapter_factory, context, state, defensive_collection, expected
):
    adapter = adapter_factory({SCOPE: ExecutionFixture(state)})
    adapter.prepare(context)
    executed = adapter.execute(context)
    provider = create_autospec(TelemetryProvider, instance=True, spec_set=True)
    provider.collect.return_value = (
        DemoTelemetryProvider(Outcome.DETECTED).collect(context)
        if defensive_collection is None
        else defensive_collection
    )
    collection = provider.collect(context)
    verdict = validate(context, collection, executed)

    provider.collect.assert_called_once_with(context)
    assert verdict.outcome is expected
    expected_evidence = (collection.events[-1],) if expected is Outcome.DETECTED else ()
    assert verdict.evidence == expected_evidence


@pytest.mark.parametrize(
    "terminal", [FixtureState.SUCCEEDED, FixtureState.AMBIGUOUS, FixtureState.CANCELLED]
)
def test_terminal_receipt_survives_reopen(tmp_path, context, clock, terminal):
    path = tmp_path / "fixtures.sqlite"
    result = FixtureState.SUCCEEDED if terminal is FixtureState.CANCELLED else terminal
    with closing(
        CalderaFixtureAdapter({SCOPE: ExecutionFixture(result)}, state_path=path, clock=clock)
    ) as first:
        first.prepare(context)
        if terminal is FixtureState.CANCELLED:
            first.cancel(context)
        else:
            first.execute(context)
        previous_receipt = first.receipt(context)
    clock.reset_mock()
    with closing(CalderaFixtureAdapter(state_path=path, clock=clock)) as reopened:
        with pytest.raises(ValueError, match="vinculado a outro contexto"):
            reopened.prepare(replace(context, marker="different-marker"))
        reopened.prepare(context)
        reopened.cleanup(context)
        assert reopened.execute(context) is (terminal is FixtureState.SUCCEEDED)
        assert reopened.receipt(context) == previous_receipt
        assert previous_receipt.state is terminal
    clock.assert_not_called()


@pytest.mark.parametrize("now", [99.0, 105.0])
def test_pending_deadline_survives_reopen(tmp_path, context, clock, now):
    path = tmp_path / "fixtures.sqlite"
    fixtures = {SCOPE: ExecutionFixture(FixtureState.SUCCEEDED)}
    with closing(
        CalderaFixtureAdapter(fixtures, state_path=path, timeout_seconds=5, clock=clock)
    ) as first:
        first.prepare(context)
    clock.return_value = now
    with closing(
        CalderaFixtureAdapter(fixtures, state_path=path, timeout_seconds=99, clock=clock)
    ) as reopened:
        reopened.prepare(context)
        assert not reopened.execute(context)
        assert reopened.receipt(context).state is FixtureState.TIMED_OUT


@pytest.mark.parametrize("replacement", [None, ExecutionFixture(FixtureState.FAILED)])
def test_pending_run_cannot_replay_if_fixture_changed(tmp_path, context, replacement):
    path = tmp_path / "fixtures.sqlite"
    with closing(
        CalderaFixtureAdapter({SCOPE: ExecutionFixture(FixtureState.SUCCEEDED)}, state_path=path)
    ) as first:
        first.prepare(context)
    fixtures = {SCOPE: replacement} if replacement is not None else {}
    with closing(CalderaFixtureAdapter(fixtures, state_path=path)) as reopened:
        with pytest.raises(ValueError, match="diverge da allowlist"):
            reopened.execute(context)
        reopened.cleanup(context)
        assert reopened.receipt(context).state is FixtureState.CANCELLED


def test_concurrent_connections_resolve_ambiguous_fixture_once(
    tmp_path, adapter_factory, context, clock
):
    path = tmp_path / "fixtures.sqlite"
    fixtures = {SCOPE: ExecutionFixture(FixtureState.AMBIGUOUS)}
    adapters = [adapter_factory(fixtures, state_path=path, clock=clock) for _ in range(4)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda adapter: adapter.prepare(context), adapters))
        assert list(pool.map(lambda adapter: adapter.execute(context), adapters)) == [False] * 4
    assert adapters[-1].receipt(context).state is FixtureState.AMBIGUOUS
    assert clock.call_count == 2


def test_storage_contention_preserves_prepared_run(tmp_path, adapter_factory, context, clock):
    path = tmp_path / "fixtures.sqlite"
    adapter = adapter_factory(
        {SCOPE: ExecutionFixture(FixtureState.SUCCEEDED)}, state_path=path, clock=clock
    )
    adapter.prepare(context)
    with closing(sqlite3.connect(path)) as blocker, blocker:
        blocker.execute("BEGIN IMMEDIATE")
        with pytest.raises(FixtureStoreError, match="Falha na transação"):
            adapter.execute(context)
    assert adapter.receipt(context).state is FixtureState.PREPARED
    assert adapter.execute(context)


def test_rejects_foreign_database_without_changing_it(tmp_path):
    path = tmp_path / "unrelated.sqlite"
    with closing(sqlite3.connect(path)) as foreign, foreign:
        foreign.execute("CREATE TABLE unrelated (id INTEGER)")
    before = path.read_bytes()
    with pytest.raises(FixtureStoreError, match="diário de fixtures compatível"):
        CalderaFixtureAdapter(state_path=path)
    assert path.read_bytes() == before


def test_unavailable_storage_reports_error_without_path(tmp_path):
    with pytest.raises(FixtureStoreError, match=r"^Não foi possível abrir o diário de fixtures\.$"):
        CalderaFixtureAdapter(state_path=tmp_path / "missing" / "fixtures.sqlite")


def test_bad_clock_does_not_leave_a_prepared_run(adapter_factory, context, clock):
    clock.return_value = float("nan")
    adapter = adapter_factory({SCOPE: ExecutionFixture(FixtureState.SUCCEEDED)}, clock=clock)
    with pytest.raises(FixtureClockError, match="Horário inválido"):
        adapter.prepare(context)
    with pytest.raises(RuntimeError, match="preparada"):
        adapter.receipt(context)
    clock.return_value = 100.0
    adapter.prepare(context)
    assert adapter.execute(context)


@pytest.mark.parametrize(
    "fixtures",
    [
        {("*", "*", "*"): ExecutionFixture(FixtureState.SUCCEEDED)},
        {SCOPE: {"access": "RED", "application": "Caldera", "plugins": [], "version": "5.3.0"}},
    ],
)
def test_nonliteral_scope_or_provider_data_cannot_register_fixture(fixtures):
    with pytest.raises(ValueError, match="Entrada inválida na allowlist"):
        CalderaFixtureAdapter(fixtures)
