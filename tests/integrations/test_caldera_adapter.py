import json
from dataclasses import replace
from datetime import UTC, datetime
from unittest.mock import Mock

import httpx
import pytest
from aegis.domain.contracts import Collection, ExecutionContext
from aegis.domain.validation import Outcome, validate
from aegis.integrations.caldera_adapter import CalderaRestrictedAdapter
from aegis.integrations.demo import DemoTelemetryProvider

HEALTH_URL = "https://caldera.local/api/v2/health"
HEALTH_PAYLOAD = {
    "application": "Caldera",
    "version": "5.3.0",
    "access": "RED",
    "plugins": [],
}


@pytest.fixture
def adapter():
    return CalderaRestrictedAdapter("https://caldera.local", "fixture-key", ["fixture-behavior"])


@pytest.fixture
def context():
    instant = datetime(2026, 12, 10, 17, tzinfo=UTC)
    return ExecutionContext(
        execution_id="exec-123",
        laboratory_id="lab-01",
        asset_id="asset-01",
        marker="test-marker",
        behavior="fixture-behavior",
        started_at=instant,
        ended_at=instant,
        synthetic=True,
        expected_rule="RULE-01",
    )


@pytest.fixture
def blocked_client(monkeypatch):
    client = Mock(side_effect=AssertionError("Unexpected HTTP client"))
    monkeypatch.setattr(httpx, "Client", client)
    return client


@pytest.fixture
def health_transport(monkeypatch):
    client = httpx.Client
    requests = []

    def mock_health(result):
        def respond(request):
            requests.append(request)
            if isinstance(result, httpx.HTTPError):
                raise result
            return result

        def make_client(**options):
            assert options == {
                "timeout": 5.0,
                "follow_redirects": False,
                "trust_env": False,
            }
            return client(transport=httpx.MockTransport(respond), **options)

        monkeypatch.setattr(httpx, "Client", make_client)
        return requests

    return mock_health


def test_check_health_success(adapter, health_transport):
    requests = health_transport(httpx.Response(200, json=HEALTH_PAYLOAD))

    adapter.check_health()

    (request,) = requests
    assert request.method == "GET"
    assert str(request.url) == HEALTH_URL
    assert request.headers["KEY"] == "fixture-key"
    assert request.content == b""


@pytest.mark.parametrize("status", [204, 302, 401, 403, 404, 429, 500])
def test_check_health_rejects_http_errors_without_retry_or_redirect(
    adapter, status, health_transport
):
    requests = health_transport(
        httpx.Response(
            status,
            headers={"Location": "https://other.invalid/health"},
            text="private-response-data",
        )
    )

    with pytest.raises(ConnectionError, match=f"^CALDERA_HEALTH_HTTP_{status}$"):
        adapter.check_health()

    assert len(requests) == 1


@pytest.mark.parametrize(
    "health",
    [
        None,
        [],
        {"receipt": "fixture-receipt"},
        {"application": "Caldera"},
        {**HEALTH_PAYLOAD, "application": "Other"},
        {**HEALTH_PAYLOAD, "version": "unknown"},
        {**HEALTH_PAYLOAD, "access": ""},
        {**HEALTH_PAYLOAD, "plugins": {}},
    ],
)
def test_check_health_rejects_valid_json_with_invalid_shape(adapter, health, health_transport):
    health_transport(httpx.Response(200, content=json.dumps(health)))

    with pytest.raises(ConnectionError, match="^CALDERA_INVALID_HEALTH_RESPONSE$"):
        adapter.check_health()


def test_check_health_rejects_malformed_json(adapter, health_transport):
    health_transport(httpx.Response(200, content=b"{"))

    with pytest.raises(ConnectionError, match="^CALDERA_INVALID_HEALTH_RESPONSE$"):
        adapter.check_health()


@pytest.mark.parametrize("error_type", [httpx.ConnectError, httpx.ReadTimeout, httpx.ReadError])
def test_check_health_uses_sanitized_communication_failure(
    adapter, error_type, caplog, health_transport
):
    requests = health_transport(error_type("private-communication-detail"))

    with pytest.raises(ConnectionError, match="^CALDERA_HEALTH_COMMUNICATION_FAILED$") as caught:
        adapter.check_health()

    assert caught.value.__suppress_context__
    assert "private-communication-detail" not in caplog.text
    assert len(requests) == 1


@pytest.mark.parametrize(
    ("base_url", "api_key"),
    [
        ("", "fixture-key"),
        ("https://", "fixture-key"),
        ("http://caldera.local", "fixture-key"),
        ("https://user:password@caldera.local", "fixture-key"),
        ("https://caldera.local/private", "fixture-key"),
        ("https://caldera.local?other=value", "fixture-key"),
        ("https://caldera.local#fragment", "fixture-key"),
        ("https://caldera.local:invalid", "fixture-key"),
        ("https://caldera.local", " "),
        ("https://caldera.local", "fixture-key\n"),
        ("https://caldera.local", "chave-inválida"),
    ],
)
def test_check_health_rejects_disconnected_configuration(base_url, api_key, blocked_client):
    reader = CalderaRestrictedAdapter(base_url, api_key, [])

    with pytest.raises(ConnectionError, match="^CALDERA_HEALTH_DISCONNECTED$"):
        reader.check_health()

    blocked_client.assert_not_called()


def test_scope_outside_allowlist_stays_unauthorized(context, blocked_client):
    allowlist = ["allowed-fixture"]
    adapter = CalderaRestrictedAdapter("https://caldera.local", "fixture-key", allowlist)
    allowlist.append(context.behavior)

    with pytest.raises(PermissionError, match="^CALDERA_SCOPE_UNAUTHORIZED$"):
        adapter.prepare(context)

    assert adapter.execute(context) is False
    blocked_client.assert_not_called()


def test_healthy_reader_does_not_enable_execution(adapter, context, health_transport):
    requests = health_transport(httpx.Response(200, json=HEALTH_PAYLOAD))
    adapter.check_health()

    with pytest.raises(ConnectionError, match="^CALDERA_EXECUTION_DISCONNECTED$"):
        adapter.prepare(context)

    assert adapter.execute(context) is False
    assert len(requests) == 1


def test_cleanup_cannot_confirm_remote_result(adapter, context, blocked_client):
    with pytest.raises(ConnectionError, match="^CALDERA_CLEANUP_UNCONFIRMED$"):
        adapter.cleanup(context)

    blocked_client.assert_not_called()


@pytest.mark.parametrize(
    ("executed", "expected_outcome"),
    [(False, Outcome.EXECUTION_FAILED), (True, Outcome.INCONCLUSIVE)],
)
def test_disconnected_collection_produces_no_evidence(
    adapter, context, blocked_client, executed, expected_outcome
):
    collection = adapter.collect(context)

    assert collection == Collection(
        events=(),
        telemetry_available=False,
        alerts_available=False,
        complete=False,
        error="CALDERA_DEFENSIVE_SOURCE_DISCONNECTED",
    )
    verdict = validate(context, collection, executed=executed)
    assert verdict.outcome is expected_outcome
    assert verdict.evidence == ()
    blocked_client.assert_not_called()


def test_matching_receipt_is_excluded_from_defensive_evidence(context):
    defensive_collection = DemoTelemetryProvider("DETECTED").collect(context)
    independent_alert = defensive_collection.events[-1]
    receipt = replace(
        independent_alert,
        source_id="fixture-receipt",
        source="caldera",
        kind="receipt",
        raw={"timestamp": context.ended_at.isoformat()},
    )

    verdict = validate(context, replace(defensive_collection, events=(receipt,)), executed=True)
    assert verdict.outcome is Outcome.NO_TELEMETRY
    assert verdict.evidence == ()

    verdict = validate(
        context, replace(defensive_collection, events=(receipt, independent_alert)), executed=True
    )
    assert verdict.outcome is Outcome.DETECTED
    assert verdict.evidence == (independent_alert,)
