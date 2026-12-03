"""Read-only Elasticsearch searches against an Elastic Security space and telemetry index."""

from datetime import datetime, timedelta

import httpx

from aegis.domain.contracts import Collection, Event, ExecutionContext
from aegis.domain.validation import correlates
from aegis.integrations.elastic_config import PROVIDER, ResolvedElasticProfile
from aegis.integrations.indexer_transport import PinnedIndexerClient

PAGE_SIZE = 200
MAX_PAGES = 25
PIT_TTL = "30s"
RULE_FIELD = "kibana.alert.rule.rule_id"
ALERT_TIME = "kibana.alert.original_time"
EVENT_TIME = "@timestamp"
IDENTITY_FIELDS = {
    "laboratory_id": "labels.aegis_laboratory_id",
    "execution_id": "labels.aegis_execution_id",
    "marker": "labels.aegis_marker",
    "behavior": "labels.aegis_behavior",
}
COLLECTION_ERRORS = (KeyError, TypeError, ValueError, AttributeError, httpx.HTTPError, TimeoutError)


def field_value(fields: dict, field: str) -> str:
    values = fields[field]
    if (
        not isinstance(values, list)
        or len(values) != 1
        or not isinstance(values[0], str)
        or not 1 <= len(values[0]) <= 512
        or "\x00" in values[0]
    ):
        raise ValueError("Campo obrigatório ausente, inválido ou ambíguo.")
    return values[0]


def pit_identifier(value: object) -> str:
    if not isinstance(value, str) or not 1 <= len(value) <= 65536:
        raise ValueError("Identificador PIT inválido.")
    return value


def all_shards(response: dict) -> bool:
    shards = response["_shards"]
    return (
        type(shards.get("total")) is int
        and shards["total"] > 0
        and type(shards.get("successful")) is int
        and shards["successful"] == shards["total"]
        and type(shards.get("failed")) is int
        and shards["failed"] == 0
    )


class ElasticSecurityProvider(PinnedIndexerClient):
    def __init__(
        self, resolved: ResolvedElasticProfile, *, transport: httpx.AsyncBaseTransport | None = None
    ):
        profile = resolved.profile
        self.policy = profile.policy
        super().__init__(
            profile.url,
            profile.allowed_ip,
            ca_data=resolved.ca,
            headers={"Authorization": "ApiKey " + resolved.api_key.get_secret_value()},
            request_timeout_seconds=self.policy.request_timeout_seconds,
            product="Elasticsearch",
            transport=transport,
        )

    def _normalize(self, hit: dict, kind: str, timestamp_field: str, target: str) -> Event:
        identifier, index, fields = hit["_id"], hit["_index"], hit["fields"]
        if (
            not isinstance(identifier, str)
            or not 1 <= len(identifier.encode()) <= 180
            or "\x00" in identifier
            or not isinstance(index, str)
            or not 1 <= len(index) <= 255
            or "\x00" in index
            or not isinstance(fields, dict)
        ):
            raise ValueError("Identidade de origem inválida.")
        if kind == "alert":
            generation = index.removeprefix(f".internal{target}-")
            if (
                generation == index
                or len(generation) != 6
                or not generation.isascii()
                or not generation.isdecimal()
            ):
                raise ValueError("Índice de alerta fora do espaço revisado.")
        elif index != target:
            raise ValueError("Índice de telemetria fora do perfil.")
        if field_value(fields, "host.id") != self.policy.host_id:
            raise ValueError("Host de origem difere do perfil revisado.")
        identity = {name: field_value(fields, key) for name, key in IDENTITY_FIELDS.items()}
        source_time = field_value(fields, timestamp_field)
        timestamp = datetime.fromisoformat(source_time)
        if timestamp.tzinfo is None or timestamp.utcoffset() is None:
            raise ValueError("Timestamp Elastic sem fuso.")
        rule = field_value(fields, RULE_FIELD) if kind == "alert" else None
        if rule is not None and len(rule) > 80:
            raise ValueError("Identificador de regra excede o contrato.")
        required = ("host.id", *IDENTITY_FIELDS.values(), timestamp_field)
        if kind == "alert":
            required += (RULE_FIELD,)
        # Persist only the selected source fields, never the document or upstream error body.
        raw = {"_id": identifier, "_index": index, "fields": {key: fields[key] for key in required}}
        return Event(
            source_id=identifier,
            source=f"{PROVIDER}:{index}",
            timestamp=timestamp,
            laboratory_id=identity["laboratory_id"],
            asset_id=str(self.policy.asset_id),
            execution_id=identity["execution_id"],
            marker=identity["marker"],
            behavior=identity["behavior"],
            kind=kind,
            rule_id=rule,
            synthetic=False,
            raw=raw,
        )

    def _query(self, context: ExecutionContext, kind: str, timestamp_field: str) -> dict:
        lower = context.started_at - timedelta(seconds=self.policy.clock_skew_seconds)
        upper = context.ended_at + timedelta(seconds=self.policy.ingestion_window_seconds)
        filters = [
            {"range": {timestamp_field: {"gte": lower.isoformat(), "lte": upper.isoformat()}}},
            {"term": {"host.id": self.policy.host_id}},
            *({"term": {field: getattr(context, name)}} for name, field in IDENTITY_FIELDS.items()),
        ]
        fields = [
            "host.id",
            *IDENTITY_FIELDS.values(),
            {"field": timestamp_field, "format": "strict_date_time"},
        ]
        if kind == "alert":
            fields.append(RULE_FIELD)
        return {
            "_source": False,
            "fields": fields,
            "query": {"bool": {"filter": filters}},
            "size": PAGE_SIZE,
            "sort": ["_shard_doc"],
            "track_total_hits": True,
            "timeout": "2s",
        }

    def _search(
        self, context: ExecutionContext, kind: str, target: str
    ) -> tuple[tuple[Event, ...], bool]:
        timestamp_field = ALERT_TIME if kind == "alert" else EVENT_TIME
        query = self._query(context, kind, timestamp_field)
        pit, expected, previous_sort = None, None, -1
        events: dict[tuple[str, str], Event] = {}
        try:
            opened = self._request(
                "POST",
                f"/{target}/_pit?keep_alive={PIT_TTL}&allow_partial_search_results=false&expand_wildcards=none",
            )
            pit = pit_identifier(opened["id"])
            if not all_shards(opened):
                return (), False
            for _ in range(MAX_PAGES):
                query["pit"] = {"id": pit, "keep_alive": PIT_TTL}
                response = self._request(
                    "POST", "/_search?allow_partial_search_results=false", query
                )
                pit = pit_identifier(response["pit_id"])
                if (
                    response.get("timed_out") is not False
                    or response.get("terminated_early")
                    or not all_shards(response)
                ):
                    return (), False
                total, hits = response["hits"]["total"], response["hits"]["hits"]
                count = total["value"]
                if (
                    total["relation"] != "eq"
                    or type(count) is not int
                    or not 0 <= count <= PAGE_SIZE * MAX_PAGES
                    or (expected is not None and expected != count)
                    or not isinstance(hits, list)
                    or len(hits) > PAGE_SIZE
                ):
                    return (), False
                expected = count
                for hit in hits:
                    order = hit["sort"]
                    if (
                        not isinstance(order, list)
                        or len(order) != 1
                        or type(order[0]) is not int
                        or order[0] <= previous_sort
                    ):
                        return (), False
                    previous_sort = order[0]
                    event = self._normalize(hit, kind, timestamp_field, target)
                    key = (event.source, event.source_id)
                    if key in events or not correlates(
                        context,
                        event,
                        self.policy.clock_skew_seconds,
                        self.policy.ingestion_window_seconds,
                    ):
                        return (), False
                    events[key] = event
                if len(events) == expected:
                    return tuple(events.values()), True
                if not hits or len(events) > expected:
                    return (), False
                query["search_after"] = [previous_sort]
            return (), False
        finally:
            if pit is not None:
                try:
                    self._request("DELETE", "/_pit", {"id": pit})
                except COLLECTION_ERRORS:
                    pass  # The search context expires without any index/document mutation.

    def collect_once(self, context: ExecutionContext) -> Collection:
        if (
            context.synthetic
            or context.asset_id != str(self.policy.asset_id)
            or context.laboratory_id != str(self.policy.laboratory_id)
            or context.expected_rule != self.policy.expected_rule
        ):
            raise ValueError("Contexto difere do perfil Elastic revisado.")
        events, diagnostics = [], []
        availability = {}
        for kind, target, label in (
            ("alert", self.policy.alerts_alias, "Alertas"),
            ("telemetry", self.policy.telemetry_index, "Telemetria"),
        ):
            try:
                found, complete = self._search(context, kind, target)
                events.extend(found)
                detail = (
                    f"consulta completa ({len(found)} documentos)."
                    if complete
                    else "consulta incompleta."
                )
            except httpx.HTTPStatusError as exc:
                complete = False
                detail = f"consulta indisponível (HTTP {exc.response.status_code})."
            except COLLECTION_ERRORS:
                complete = False
                detail = "transporte ou resposta fora do contrato revisado."
            availability[kind] = complete
            diagnostics.append(f"{label} Elastic Security: {detail}")
        complete = all(availability.values())
        return Collection(
            tuple(events),
            availability["telemetry"],
            availability["alert"],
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
