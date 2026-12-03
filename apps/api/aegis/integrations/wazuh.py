"""Read-only Wazuh Indexer adapter. Not a Wazuh management API client.

Outbound destination is deployment configuration, never request input. IP pinning
prevents DNS rebinding; TLS SNI and certificate hostname remain the configured host.
"""

import re
from collections.abc import Callable
from datetime import datetime, timedelta
from fnmatch import fnmatchcase

import httpx

from aegis.config import settings
from aegis.domain.contracts import Collection, Event, ExecutionContext
from aegis.domain.validation import correlates, digest
from aegis.integrations.indexer_transport import PinnedIndexerClient, pinned_origin
from aegis.integrations.wazuh_config import WazuhCollectionConfig


def validate_destination(url: str, allowed_ip: str, alerts_index: str, archives_index: str | None):
    parsed, ip = pinned_origin(url, allowed_ip)
    for index in [alerts_index, archives_index]:
        if index is not None and not re.fullmatch(r"[a-z0-9][a-z0-9._*-]{0,150}", index):
            raise ValueError("Padrão de índice inválido.")
    return parsed, ip


class WazuhIndexerProvider(PinnedIndexerClient):
    def __init__(
        self,
        url: str,
        username: str,
        password: str,
        allowed_ip: str,
        ca_bundle: str | None = None,
        alerts_index: str = "wazuh-alerts-4.x-*",
        archives_index: str | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
        policy: WazuhCollectionConfig | None = None,
        guard: Callable[[], None] = lambda: None,
        budget_end: float | None = None,
        ca_data: str | None = None,
    ):
        if policy:
            alerts_index, archives_index = policy.alerts_index, policy.archives_index
        validate_destination(url, allowed_ip, alerts_index, archives_index)
        if not username or not password:
            raise ValueError("Credenciais ausentes.")
        self.policy = policy
        self.alerts_index, self.archives_index = alerts_index, archives_index
        super().__init__(
            url,
            allowed_ip,
            auth=(username, password),
            ca_bundle=ca_bundle,
            ca_data=ca_data,
            request_timeout_seconds=policy.request_timeout_seconds if policy else 5,
            guard=guard,
            budget_end=budget_end,
            transport=transport,
        )

    def test_connection(self) -> str:
        try:
            response = self._request("GET", "/")
            return str(response.get("version", {}).get("number", "unknown"))
        finally:
            self.close()

    @staticmethod
    def normalize(hit: dict, kind: str, policy: WazuhCollectionConfig | None = None) -> Event:
        raw = hit["_source"]
        if kind not in ("alert", "telemetry") or not isinstance(raw, dict):
            raise ValueError("Tipo de documento inesperado.")
        fields = raw
        for part in (policy.identity_prefix if policy else "data.aegis").split("."):
            fields = fields.get(part, {})
            if not isinstance(fields, dict):
                raise ValueError("Campos de identidade inválidos.")
        timestamp = datetime.fromisoformat(
            raw[policy.timestamp_field if policy else "timestamp"].replace("Z", "+00:00")
        )
        if timestamp.tzinfo is None:
            raise ValueError("Timestamp Wazuh sem timezone.")
        external = raw.get("agent", {}).get("id", "")
        # Only an exact, reviewed external identity may be translated to internal UUID.
        if policy and (not isinstance(external, str) or external != policy.agent_id):
            raise ValueError("Agente de origem difere do mapping aprovado.")
        asset_id = str(policy.asset_id) if policy else str(external)
        identifier, index = hit["_id"], hit["_index"]
        if (
            not isinstance(identifier, str)
            or not identifier
            or not isinstance(index, str)
            or not index
        ):
            raise ValueError("Identificador de origem ausente.")
        return Event(
            source_id=identifier,
            source="wazuh-indexer:" + index,
            timestamp=timestamp,
            laboratory_id=str(fields.get("laboratory_id", "")),
            asset_id=asset_id,
            execution_id=str(fields.get("execution_id", "")),
            marker=str(fields.get("marker", "")),
            behavior=str(fields.get("behavior", "")),
            kind=kind,
            rule_id=str(raw["rule"]["id"]) if raw.get("rule", {}).get("id") else None,
            synthetic=False,
            raw={"_id": identifier, "_index": index, "_source": raw},
        )

    def _search(self, index: str, context: ExecutionContext, kind: str) -> tuple[list[Event], bool]:
        policy = self.policy
        prefix, timestamp = (
            (policy.identity_prefix, policy.timestamp_field)
            if policy
            else ("data.aegis", "timestamp")
        )
        skew, ingestion = (
            (policy.clock_skew_seconds, policy.ingestion_window_seconds) if policy else (5, 120)
        )
        filters = [
            {"term": {"agent.id": policy.agent_id if policy else context.asset_id}},
            {
                "range": {
                    timestamp: {
                        "gte": (context.started_at - timedelta(seconds=skew)).isoformat(),
                        "lte": (context.ended_at + timedelta(seconds=ingestion)).isoformat(),
                    }
                }
            },
        ]
        filters.extend(
            {"match_phrase": {prefix + "." + key: getattr(context, key)}}
            for key in ("marker", "laboratory_id", "execution_id", "behavior")
        )
        query = {
            "size": 200,
            "sort": ["_doc"],
            "track_total_hits": True,
            "timeout": "2000ms",
            "query": {"bool": {"filter": filters}},
        }
        scroll_id, complete = None, True
        events, total, seen, conflicts = {}, None, {}, set()
        try:
            response = self._request(
                "POST",
                f"/{index}/_search?scroll=1m&allow_no_indices=false&ignore_unavailable=false",
                query,
            )
            for _ in range(25):
                if "_scroll_id" in response and (
                    not isinstance(response["_scroll_id"], str)
                    or not 1 <= len(response["_scroll_id"]) <= 65536
                ):
                    raise ValueError("Cursor de paginação inválido.")
                scroll_id = response.get("_scroll_id", scroll_id)
                shards = response.get("_shards", {})
                if (
                    response.get("timed_out") is not False
                    or response.get("terminated_early")
                    or not isinstance(shards, dict)
                    or type(shards.get("total")) is not int
                    or shards["total"] <= 0
                    or type(shards.get("failed")) is not int
                    or type(shards.get("successful")) is not int
                    or shards.get("failed") != 0
                    or shards.get("successful") != shards["total"]
                ):
                    complete = False
                hits = response["hits"]["hits"]
                if not isinstance(hits, list) or len(hits) > 200:
                    raise ValueError("Lista de hits inválida.")
                reported = response["hits"].get("total")
                count = None
                if (
                    isinstance(reported, dict)
                    and reported.get("relation") == "eq"
                    and type(reported.get("value")) is int
                ):
                    count = reported["value"]
                elif type(reported) is int:
                    count = reported
                if count is None or count < 0 or (total is not None and count != total):
                    complete = False
                if total is None:
                    total = count
                for hit in hits:
                    try:
                        if not fnmatchcase(hit["_index"], index):
                            raise ValueError("Índice devolvido fora do escopo.")
                        event = self.normalize(hit, kind, policy)
                        key, fingerprint = (event.source, event.source_id), digest(event.raw)
                        if key in seen and seen[key] != fingerprint:
                            conflicts.add(key)
                            events.pop(key, None)
                            complete = False
                        seen[key] = fingerprint
                        if correlates(context, event, skew, ingestion) and key not in conflicts:
                            events[key] = event
                        else:
                            complete = False  # Source failed the exact scope, not a clean negative.
                    except (KeyError, TypeError, ValueError, AttributeError):
                        complete = False
                if not hits:
                    break
                if not scroll_id:
                    complete = complete and total == len(seen)
                    break
                response = self._request(
                    "POST", "/_search/scroll", {"scroll": "1m", "scroll_id": scroll_id}
                )
            else:
                complete = False
            if total is None or len(seen) != total:
                complete = False
            return list(events.values()), complete
        finally:
            if scroll_id:
                try:
                    self._request("DELETE", "/_search/scroll", {"scroll_id": [scroll_id]})
                except Exception:
                    pass  # Cursor expires; no index/document is modified.

    def collect_once(self, context: ExecutionContext) -> Collection:
        if self.policy and (
            context.synthetic
            or context.asset_id != str(self.policy.asset_id)
            or context.laboratory_id != str(self.policy.laboratory_id)
        ):
            raise ValueError("Contexto difere do mapping aprovado.")
        events, alerts_ok, telemetry_ok, complete = [], False, False, True
        diagnostics = []
        for index, kind in [(self.alerts_index, "alert"), (self.archives_index, "telemetry")]:
            label = "Alertas" if kind == "alert" else "Archives"
            if index is None:
                diagnostics.append(f"{label}: consulta não configurada.")
                continue
            try:
                hits, ok = self._search(index, context, kind)
                events.extend(hits)
                diagnostics.append(
                    f"{label}: consulta completa ({len(hits)} documentos correlacionados)."
                    if ok
                    else f"{label}: consulta incompleta (paginação, shards, schema ou correlação)."
                )
                if kind == "alert":
                    alerts_ok = ok
                else:
                    telemetry_ok = ok
                complete = complete and ok
            except httpx.HTTPStatusError as exc:
                code = exc.response.status_code
                reason = {
                    401: "autenticação recusada (HTTP 401)",
                    403: "permissão negada (HTTP 403)",
                    404: "índice ou cursor ausente (HTTP 404); não comprova archives desativados",
                }.get(code, "erro HTTP do Indexer")
                diagnostics.append(f"{label}: {reason}.")
                complete = False
            except (httpx.TimeoutException, TimeoutError):
                diagnostics.append(f"{label}: tempo de consulta esgotado.")
                complete = False
            except httpx.HTTPError:
                diagnostics.append(f"{label}: transporte indisponível.")
                complete = False
            except (ValueError, KeyError, TypeError, AttributeError):
                diagnostics.append(f"{label}: resposta inválida para o contrato selecionado.")
                complete = False
        return Collection(
            tuple(events),
            telemetry_ok,
            alerts_ok,
            complete,
            None if complete else " ".join(diagnostics),
            tuple(diagnostics),
        )

    def collect(self, context: ExecutionContext) -> Collection:
        try:
            return self.collect_once(context)
        finally:
            self.close()

    def alerts(self, context: ExecutionContext) -> Collection:
        return self.collect(context)


def configured_provider(
    policy: WazuhCollectionConfig | None = None, **kwargs
) -> WazuhIndexerProvider:
    profile_id = kwargs.pop("profile_id", None)
    expected_hash = kwargs.pop("expected_hash", None)
    if settings().defensive_profiles is not None:
        from aegis.integrations.defensive_profiles import selected

        if profile_id is None:
            raise ValueError("Perfil defensivo obrigatório.")
        resolved = selected(profile_id)
        if expected_hash is not None and digest(resolved.descriptor()) != expected_hash:
            raise ValueError("Perfil mudou antes do transporte.")
        profile = resolved.profile
        if policy is not None and policy != profile.policy:
            raise ValueError("Política difere do perfil revisado.")
        return WazuhIndexerProvider(
            profile.url,
            resolved.username.get_secret_value(),
            resolved.password.get_secret_value(),
            profile.allowed_ip,
            ca_data=resolved.ca,
            policy=profile.policy,
            **kwargs,
        )
    if profile_id is not None:
        raise ValueError("Catálogo defensivo ausente.")
    cfg = settings()
    if not all([cfg.wazuh_url, cfg.wazuh_username, cfg.wazuh_password, cfg.wazuh_allowed_ip]):
        raise ValueError("Wazuh não configurado.")
    return WazuhIndexerProvider(
        cfg.wazuh_url,
        cfg.wazuh_username,
        cfg.wazuh_password,
        cfg.wazuh_allowed_ip,
        cfg.wazuh_ca_bundle,
        alerts_index=policy.alerts_index if policy else "wazuh-alerts-4.x-*",
        archives_index=policy.archives_index if policy else None,
        policy=policy,
        **kwargs,
    )
