import json
from dataclasses import replace
from datetime import UTC, datetime
import httpx
import pytest
import respx
from aegis.domain.contracts import Collection, ExecutionContext, Event
from aegis.integrations.caldera_adapter import CalderaRestrictedAdapter

HEALTH_URL = "https://caldera.local/api/v2/health"
HEALTH_PAYLOAD = {"application": "Caldera", "version": "5.3.0", "access": "RED", "plugins": []}

@pytest.fixture
def adapter():
    return CalderaRestrictedAdapter("https://caldera.local", "fixture-key", ["fixture-behavior"])

@pytest.fixture
def context():
    instant = datetime(2026, 12, 10, 17, tzinfo=UTC)
    return ExecutionContext(
        execution_id="exec-123", laboratory_id="lab-01", asset_id="asset-01",
        marker="test-marker", behavior="fixture-behavior", started_at=instant,
        ended_at=instant, synthetic=True, expected_rule="RULE-01"
    )

def test_check_health_success(adapter):
    with respx.mock:
        respx.get(HEALTH_URL).mock(return_value=httpx.Response(200, json=HEALTH_PAYLOAD))
        adapter.check_health()

def test_prepare_success(adapter, context):
    with respx.mock:
        respx.get(HEALTH_URL).mock(return_value=httpx.Response(200, json=HEALTH_PAYLOAD))
        adapter.prepare(context)

def test_prepare_unauthorized(adapter, context):
    unauthorized = replace(context, behavior="forbidden")
    with pytest.raises(PermissionError):
        adapter.prepare(unauthorized)

def test_execute_success(adapter, context):
    with respx.mock:
        respx.post("https://caldera.local/api/v2/operations").mock(return_value=httpx.Response(200))
        assert adapter.execute(context) is True

def test_collect_success(adapter, context):
    with respx.mock:
        respx.get(f"https://caldera.local/api/v2/operations/{context.execution_id}").mock(return_value=httpx.Response(200, json={}))
        respx.get(f"https://caldera.local/api/v2/operations/{context.execution_id}/telemetry").mock(
            return_value=httpx.Response(200, json=[{"timestamp": "2026-12-10T17:00:00Z", "data": "test"}])
        )
        collection = adapter.collect(context)
        assert collection.telemetry_available is True
        assert len(collection.events) == 1

def test_cleanup_success(adapter, context):
    with respx.mock:
        respx.post(f"https://caldera.local/api/v2/operations/{context.execution_id}/cancel").mock(return_value=httpx.Response(200))
        adapter.cleanup(context)
