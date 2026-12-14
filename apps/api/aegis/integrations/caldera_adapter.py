import httpx

from aegis.domain.contracts import Collection, ExecutionAdapter, ExecutionContext, TelemetryProvider


class CalderaRestrictedAdapter(ExecutionAdapter, TelemetryProvider):
    """Keep execution and evidence disconnected pending a verified provider binding."""

    def __init__(self, base_url: str, api_key: str, allowlist: list[str]) -> None:
        self._allowlist = frozenset(allowlist)
        self._health_url = self._configured_health_url(base_url)
        self._api_key = api_key

    @staticmethod
    def _configured_health_url(base_url: str) -> httpx.URL | None:
        try:
            origin = httpx.URL(base_url)
        except httpx.InvalidURL:
            return None
        if (
            origin.scheme != "https"
            or not origin.host
            or origin.userinfo
            or origin.raw_path != b"/"
            or origin.fragment
        ):
            return None
        return origin.copy_with(path="/api/v2/health")

    def check_health(self) -> None:
        """Check the configured read-only health route independently of execution."""
        if self._health_url is None or not (
            self._api_key and all(32 < ord(char) < 127 for char in self._api_key)
        ):
            raise ConnectionError("CALDERA_HEALTH_DISCONNECTED")
        try:
            with httpx.Client(timeout=5.0, follow_redirects=False, trust_env=False) as client:
                response = client.get(self._health_url, headers={"KEY": self._api_key})
        except (httpx.HTTPError, httpx.InvalidURL):
            raise ConnectionError("CALDERA_HEALTH_COMMUNICATION_FAILED") from None

        if response.status_code != httpx.codes.OK:
            raise ConnectionError(f"CALDERA_HEALTH_HTTP_{response.status_code}")

        try:
            health = response.json()
        except ValueError:
            raise ConnectionError("CALDERA_INVALID_HEALTH_RESPONSE") from None
        if (
            not isinstance(health, dict)
            or health.get("application") != "Caldera"
            or health.get("version") != "5.3.0"
            or not isinstance(health.get("access"), str)
            or not health["access"]
            or not isinstance(health.get("plugins"), list)
        ):
            raise ConnectionError("CALDERA_INVALID_HEALTH_RESPONSE")

    def prepare(self, context: ExecutionContext) -> None:
        if context.behavior not in self._allowlist:
            raise PermissionError("CALDERA_SCOPE_UNAUTHORIZED")
        raise ConnectionError("CALDERA_EXECUTION_DISCONNECTED")

    def execute(self, context: ExecutionContext) -> bool:
        return False

    def collect(self, context: ExecutionContext) -> Collection:
        return Collection(
            events=(),
            telemetry_available=False,
            alerts_available=False,
            complete=False,
            error="CALDERA_DEFENSIVE_SOURCE_DISCONNECTED",
        )

    def cleanup(self, context: ExecutionContext) -> None:
        raise ConnectionError("CALDERA_CLEANUP_UNCONFIRMED")
