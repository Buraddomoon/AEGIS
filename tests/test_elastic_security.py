"""Elastic wire fixtures and loopback TLS, without a live SIEM or real execution."""

import json
import ssl
import subprocess
import threading
import time
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import httpx
import pytest
from aegis.config import settings
from aegis.domain.contracts import ExecutionContext
from aegis.domain.validation import Outcome, validate
from aegis.integrations.elastic import (
    ALERT_TIME,
    EVENT_TIME,
    IDENTITY_FIELDS,
    RULE_FIELD,
    ElasticSecurityProvider,
)
from aegis.integrations.elastic_config import load_profile
from aegis.integrations.ingestion_polling import IngestionPollingProvider
from httpcore._backends.anyio import AnyIOBackend

SHARDS = {"total": 1, "successful": 1, "skipped": 0, "failed": 0}
HEADERS = {"X-Elastic-Product": "Elasticsearch"}
HOST = "source.fixture.invalid"
IP = "192.0.2.10"
CONTEXT = ExecutionContext(
    "cafd2f37-e8f1-4ab4-9b48-2325866140a1",
    "f44e07d2-31d8-4d24-a675-2418c161fff3",
    "cbcd7286-61ff-4aa8-aca3-ef2737113246",
    "fixture-correlation-key",
    "fixed-test",
    datetime(2026, 11, 10, 12, tzinfo=UTC),
    datetime(2026, 11, 10, 12, 0, 1, tzinfo=UTC),
    False,
    "fixture-rule-id",
)


@pytest.fixture
def elastic_profile_file(tmp_path, monkeypatch):
    ca, server_key = tmp_path / "ca.pem", tmp_path / "server.key"
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "1",
            "-subj",
            f"/CN={HOST}",
            "-addext",
            f"subjectAltName=DNS:{HOST}",
            "-keyout",
            str(server_key),
            "-out",
            str(ca),
        ],
        check=True,
        capture_output=True,
    )
    key = tmp_path / "key"
    key.write_text("Zml4dHVyZTpvZmZsaW5l\n")
    key.chmod(0o600)
    value = {
        "revision": 1,
        "url": f"https://{HOST}:9200",
        "allowed_ip": IP,
        "ca_file": str(ca),
        "api_key_file": str(key),
        "policy": {
            "schema_id": "elastic-security-9.4/1",
            "laboratory_id": CONTEXT.laboratory_id,
            "asset_id": CONTEXT.asset_id,
            "host_id": "fixture-host",
            "expected_rule": CONTEXT.expected_rule,
            "space_id": "aegis-fixture",
            "telemetry_index": "aegis-events-fixture",
        },
    }
    path = tmp_path / "profile.json"

    def save():
        path.write_text(json.dumps(value))
        path.chmod(0o600)

    save()
    monkeypatch.setattr(settings(), "elastic_security_profile", path)
    return SimpleNamespace(value=value, path=path, ca=ca, key=key, server_key=server_key, save=save)


def hit(policy, context, kind, *, key="doc-alert", order=1):
    alert = kind == "alert"
    index = f".internal{policy.alerts_alias}-000001" if alert else policy.telemetry_index
    time = ALERT_TIME if alert else EVENT_TIME
    fields = {
        "host.id": [policy.host_id],
        time: ["2026-11-10T07:00:00-05:00"]
        if context is CONTEXT
        else [context.started_at.isoformat()],
        **{field: [getattr(context, name)] for name, field in IDENTITY_FIELDS.items()},
    }
    if alert:
        fields[RULE_FIELD] = [context.expected_rule]
    return {"_id": key, "_index": index, "fields": fields, "sort": [order]}


def page(kind, hits=(), *, total=None, **extra):
    return {
        "pit_id": f"{kind}-next",
        "_shards": SHARDS,
        "timed_out": False,
        "hits": {
            "total": {"relation": "eq", "value": len(hits) if total is None else total},
            "hits": list(hits),
        },
        **extra,
    }


def mock_elastic(policy, calls, search):
    def handle(request):
        document = json.loads(request.content or "{}")
        path = request.url.path
        calls.append((request.method, path, document))
        assert request.url.host == IP
        assert request.headers["host"] == f"{HOST}:9200"
        assert request.headers["authorization"].startswith("ApiKey ")
        if request.method == "DELETE":
            assert path == "/_pit"
            return httpx.Response(200, headers=HEADERS, json={"succeeded": True, "num_freed": 1})
        assert request.method == "POST"
        assert request.url.params["allow_partial_search_results"] == "false"
        if path == f"/{policy.alerts_alias}/_pit":
            result = {"id": "alert-start", "_shards": SHARDS}
        elif path == f"/{policy.telemetry_index}/_pit":
            result = {"id": "telemetry-start", "_shards": SHARDS}
        else:
            assert path == "/_search"
            assert document["_source"] is False
            assert document["track_total_hits"] is True
            kind = document["pit"]["id"].split("-")[0]
            result = search(kind, document)
        if isinstance(result, httpx.Response):
            return result
        return httpx.Response(200, headers=HEADERS, json=result)

    return httpx.MockTransport(handle)


def test_paginates_exact_snapshot_and_preserves_evidence(elastic_profile_file):
    resolved = load_profile()
    policy = resolved.profile.policy
    calls = []

    def search(kind, query):
        filters = query["query"]["bool"]["filter"]
        assert {"term": {"host.id": "fixture-host"}} in filters
        assert {"term": {IDENTITY_FIELDS["marker"]: CONTEXT.marker}} in filters
        if kind == "telemetry":
            return page(kind, [hit(policy, CONTEXT, kind, key="observed")])
        if "search_after" in query:
            assert query["search_after"] == [1] and query["pit"]["id"] == "alert-next"
            return page(kind, [hit(policy, CONTEXT, kind, key="second", order=2)], total=2)
        return page(kind, [hit(policy, CONTEXT, kind)], total=2)

    provider = ElasticSecurityProvider(resolved, transport=mock_elastic(policy, calls, search))
    result = provider.collect(CONTEXT)
    assert (
        result.complete
        and result.alerts_available
        and result.telemetry_available
        and provider.closed
    )
    assert [event.source_id for event in result.events] == ["doc-alert", "second", "observed"]
    assert result.events[0].timestamp == CONTEXT.started_at
    assert result.events[0].raw["_index"] == f".internal{policy.alerts_alias}-000001"
    assert validate(CONTEXT, result, True).outcome == Outcome.DETECTED
    assert [body["id"] for method, _, body in calls if method == "DELETE"] == [
        "alert-next",
        "telemetry-next",
    ]


@pytest.mark.parametrize(
    "condition",
    [
        "forbidden",
        "missing",
        "timeout",
        "untrusted_product",
        "partial_shards",
        "lower_bound",
        "bad_index",
        "naive_time",
        "wrong_host",
        "wrong_identity",
        "changed_total",
        "duplicate",
        "short_page",
    ],
)
def test_fault_is_inconclusive_and_never_persists_untrusted_hits(elastic_profile_file, condition):
    resolved = load_profile()
    policy = resolved.profile.policy
    calls = []

    def search(kind, query):
        if kind == "telemetry":
            return page(kind, [hit(policy, CONTEXT, kind, key="observed")])
        if condition in {"forbidden", "missing"}:
            return httpx.Response(
                403 if condition == "forbidden" else 404,
                json={"error": "private upstream body"},
            )
        document = hit(policy, CONTEXT, kind)
        if condition == "bad_index":
            document["_index"] = ".internal.alerts-security.alerts-other-000001"
        if condition == "naive_time":
            document["fields"][ALERT_TIME] = ["2026-11-10T12:00:00"]
        if condition == "wrong_host":
            document["fields"]["host.id"] = ["other-host"]
        if condition == "wrong_identity":
            document["fields"][IDENTITY_FIELDS["marker"]] = ["wrong-marker"]
        if condition in {"duplicate", "changed_total", "short_page"}:
            if "search_after" not in query:
                return page(kind, [document], total=2)
            document["sort"] = [2]
            if condition == "short_page":
                return page(kind, [], total=2)
            return page(kind, [document], total=3 if condition == "changed_total" else 2)
        result = page(kind, [document])
        if condition == "lower_bound":
            result["hits"]["total"]["relation"] = "gte"
        if condition == "timeout":
            result["timed_out"] = True
        if condition == "partial_shards":
            result["_shards"] = {**SHARDS, "failed": 1}
        if condition == "untrusted_product":
            return httpx.Response(200, json=result)
        return result

    result = ElasticSecurityProvider(
        resolved, transport=mock_elastic(policy, calls, search)
    ).collect(CONTEXT)
    assert not result.complete and not result.alerts_available and result.telemetry_available
    assert [item.source_id for item in result.events] == ["observed"]
    assert validate(CONTEXT, result, True).outcome == Outcome.INCONCLUSIVE
    assert "private upstream body" not in str(result)
    assert len([body for method, _, body in calls if method == "DELETE"]) == 2


@pytest.mark.parametrize("observed", [False, True])
def test_complete_negative_is_distinguished_from_unavailable(elastic_profile_file, observed):
    resolved = load_profile()
    policy = resolved.profile.policy
    transport = mock_elastic(
        policy,
        [],
        lambda kind, _: page(
            kind,
            [hit(policy, CONTEXT, kind)] if observed and kind == "telemetry" else [],
        ),
    )
    result = ElasticSecurityProvider(resolved, transport=transport).collect(CONTEXT)
    assert result.complete
    expected = Outcome.OBSERVED_NOT_ALERTED if observed else Outcome.NO_TELEMETRY
    assert validate(CONTEXT, result, True).outcome == expected


def test_synthetic_and_unreviewed_scope_never_make_requests(elastic_profile_file):
    resolved = load_profile()
    transport = httpx.MockTransport(lambda _: pytest.fail("outbound request"))
    for context in (
        replace(CONTEXT, synthetic=True),
        replace(CONTEXT, asset_id="other"),
        replace(CONTEXT, expected_rule="other"),
    ):
        with pytest.raises(ValueError, match="Contexto"):
            ElasticSecurityProvider(resolved, transport=transport).collect(context)


@pytest.mark.parametrize("has_budget", [False, True])
def test_polling_requires_elapsed_ingestion_window(elastic_profile_file, has_budget):
    resolved = load_profile()
    calls = []
    policy = resolved.profile.policy
    provider = ElasticSecurityProvider(
        resolved, transport=mock_elastic(policy, calls, lambda kind, _: page(kind))
    )
    instant = time.monotonic()

    def sleep(seconds):
        nonlocal instant
        instant += seconds

    poll = IngestionPollingProvider(
        provider,
        datetime.now(UTC) + timedelta(seconds=90 if has_budget else 4),
        lambda: None,
        clock=lambda: instant,
        sleep=sleep,
    )
    result = poll.collect(CONTEXT)
    assert provider.closed and result.complete is has_budget
    assert poll.summary["window_satisfied"] is has_budget
    assert bool(calls) is has_budget
    assert validate(CONTEXT, result, True).outcome == (
        Outcome.NO_TELEMETRY if has_budget else Outcome.INCONCLUSIVE
    )


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("url", "http://fixture.invalid"),
        ("url", "https://@fixture.invalid"),
        ("url", "https://fixture.invalid/other"),
        ("allowed_ip", "127.0.0.1"),
        ("allowed_ip", "::ffff:169.254.169.254"),
        ("allowed_ip", "fe80::1%eth0"),
    ],
)
def test_profile_rejects_unreviewable_destinations(elastic_profile_file, field, value):
    fixture = elastic_profile_file
    fixture.value[field] = value
    fixture.save()
    with pytest.raises(ValueError, match="Perfil Elastic Security"):
        load_profile()


def test_profile_hash_uses_revision_and_ignores_secret_value(elastic_profile_file):
    fixture = elastic_profile_file
    original = load_profile().scope()
    fixture.key.write_text("Zml4dHVyZTpyb3RhdGVk")
    assert load_profile().scope() == original
    fixture.value["revision"] += 1
    fixture.save()
    assert load_profile().scope()["configuration_hash"] != original["configuration_hash"]
    for private in (str(fixture.key), str(fixture.ca), IP, HOST, "Zml4dHVyZT"):
        assert private not in json.dumps(load_profile().scope())
    fixture.key.chmod(0o644)
    with pytest.raises(ValueError, match="Perfil Elastic Security"):
        load_profile()


def test_profile_rejects_duplicate_security_fields(elastic_profile_file):
    fixture = elastic_profile_file
    fixture.path.write_text('{"allowed_ip":"127.0.0.1",' + fixture.path.read_text()[1:])
    with pytest.raises(ValueError, match="Perfil Elastic Security"):
        load_profile()


@pytest.mark.parametrize("trust", ["correct", "wrong_hostname", "untrusted_ca", "redirect"])
def test_real_tls_fixture_uses_pinned_ip_and_verified_peer(
    elastic_profile_file, monkeypatch, trust
):
    fixture = elastic_profile_file
    received = []
    names = []

    policy = load_profile().profile.policy

    class Handler(BaseHTTPRequestHandler):
        def respond(self, value):
            body = json.dumps(value).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Elastic-Product", "Elasticsearch")
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            received.append((self.path, self.headers["Authorization"]))
            if trust == "redirect":
                self.send_response(302)
                self.send_header("Location", "https://redirect.fixture.invalid/")
                self.end_headers()
                return
            if self.path.startswith(f"/{policy.alerts_alias}/_pit?"):
                self.respond({"id": "alert-start", "_shards": SHARDS})
            elif self.path.startswith(f"/{policy.telemetry_index}/_pit?"):
                self.respond({"id": "telemetry-start", "_shards": SHARDS})
            else:
                size = int(self.headers["Content-Length"])
                body = json.loads(self.rfile.read(size))
                kind = body["pit"]["id"].split("-")[0]
                self.respond(page(kind, [hit(policy, CONTEXT, kind)] if kind == "alert" else []))

        def do_DELETE(self):
            received.append((self.path, self.headers["Authorization"]))
            self.respond({"succeeded": True, "num_freed": 1})

        def log_message(self, *_args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(fixture.ca, fixture.server_key)
        tls.sni_callback = lambda _, server_name, __: names.append(server_name)
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        original = AnyIOBackend.connect_tcp

        async def connect(self, host, port, timeout=None, local_address=None, socket_options=None):
            assert (host, port) == (IP, server.server_port)
            return await original(self, "127.0.0.1", port, timeout, local_address, socket_options)

        monkeypatch.setattr(AnyIOBackend, "connect_tcp", connect)
        monkeypatch.setenv("HTTPS_PROXY", "http://proxy.fixture.invalid:9999")
        name = "other.fixture.invalid" if trust == "wrong_hostname" else HOST
        fixture.value["url"] = f"https://{name}:{server.server_port}"
        fixture.save()
        resolved = load_profile()
        if trust == "untrusted_ca":
            resolved = resolved.model_copy(update={"ca": None})
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            result = ElasticSecurityProvider(resolved).collect(CONTEXT)
        finally:
            server.shutdown()
            thread.join(timeout=2)
        assert not thread.is_alive()
    assert names == [name] * (6 if trust == "correct" else 2)
    if trust == "correct":
        assert result.complete and result.alerts_available and result.telemetry_available
        assert validate(CONTEXT, result, True).outcome == Outcome.DETECTED
        assert len(received) == 6 and all(auth.startswith("ApiKey ") for _, auth in received)
    else:
        assert not result.complete and not result.alerts_available
        assert len(received) == (2 if trust == "redirect" else 0)
