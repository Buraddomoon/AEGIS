from datetime import UTC, datetime

import pytest
from aegis.domain.contracts import Collection, Event, ExecutionContext
from aegis.domain.validation import Outcome, validate


@pytest.mark.parametrize(
    ("executed", "defensive_collection_available", "expected_outcome"),
    [
        (False, False, Outcome.EXECUTION_FAILED),
        (True, False, Outcome.INCONCLUSIVE),
        (True, True, Outcome.NO_TELEMETRY),
    ],
)
def test_caldera_health_is_not_defensive_evidence(
    executed, defensive_collection_available, expected_outcome
):
    # expected_caldera_info from Caldera 5.3.0. See the evidence report for provenance.
    health_response = {
        "access": "RED",
        "application": "Caldera",
        "plugins": [],
        "version": "5.3.0",
    }
    instant = datetime(2026, 12, 3, tzinfo=UTC)
    context = ExecutionContext(
        execution_id="exec",
        laboratory_id="lab",
        asset_id="asset",
        marker="marker",
        behavior="synthetic-behavior",
        started_at=instant,
        ended_at=instant,
        synthetic=True,
        expected_rule="rule",
    )
    # Deliberately match all correlation fields to isolate the event kind check.
    health_record = Event(
        source_id="caldera-health-fixture",
        source="caldera",
        timestamp=instant,
        laboratory_id=context.laboratory_id,
        asset_id=context.asset_id,
        execution_id=context.execution_id,
        marker=context.marker,
        behavior=context.behavior,
        kind="health",
        rule_id=context.expected_rule,
        synthetic=True,
        raw=health_response,
    )
    collection = Collection(
        events=(health_record,),
        telemetry_available=defensive_collection_available,
        alerts_available=defensive_collection_available,
    )

    verdict = validate(context, collection, executed=executed)

    assert verdict.outcome == expected_outcome
    assert verdict.evidence == ()
