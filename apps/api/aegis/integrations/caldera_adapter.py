import httpx
import logging
from typing import Any, List
from aegis.domain.contracts import Collection, ExecutionAdapter, ExecutionContext, TelemetryProvider, Event

logger = logging.getLogger(__name__)

class CalderaRestrictedAdapter(ExecutionAdapter, TelemetryProvider):
    """
    Adaptador Operacional para o MITRE Caldera.
    Implementa a execução e coleta de telemetria seguindo os contratos do ÆGIS.
    """

    def __init__(self, base_url: str, api_key: str, allowlist: List[str]):
        self.base_url = base_url.rstrip('/')
        self.headers = {
            "Authorization": f"Bearer {api_key}", 
            "Content-Type": "application/json"
        }
        self.allowlist = allowlist
        self.timeout = 30.0

    def check_health(self) -> None:
        """Verifica a saúde do servidor utilizando a chave de API."""
        try:
            with httpx.Client(timeout=5.0) as client:
                # Usando a chave no header KEY conforme última revisão do código oficial
                response = client.get(f"{self.base_url}/api/v2/health", headers={"KEY": self.headers.get("Authorization", "").replace("Bearer ", "")})
                if response.status_code != 200:
                    raise ConnectionError(f"CALDERA_HEALTH_HTTP_{response.status_code}")
                
                health = response.json()
                if health.get("application") != "Caldera" or health.get("version") != "5.3.0":
                    raise ConnectionError("CALDERA_INVALID_HEALTH_RESPONSE")
        except Exception as e:
            if isinstance(e, ConnectionError): raise e
            raise ConnectionError("CALDERA_HEALTH_COMMUNICATION_FAILED")

    def prepare(self, context: ExecutionContext) -> None:
        if context.behavior not in self.allowlist:
            raise PermissionError("CALDERA_SCOPE_UNAUTHORIZED")
        self.check_health()

    def execute(self, context: ExecutionContext) -> bool:
        if context.behavior not in self.allowlist:
            return False

        endpoint = f"{self.base_url}/api/v2/operations"
        payload = {
            "operation": {
                "name": f"AEGIS_{context.execution_id}",
                "abilities": [context.behavior],
                "targets": []
            }
        }

        try:
            with httpx.Client(timeout=self.timeout) as client:
                response = client.post(endpoint, json=payload, headers=self.headers)
                response.raise_for_status()
                return True
        except Exception:
            return False

    def collect(self, context: ExecutionContext) -> Collection:
        execution_id = context.execution_id
        status_endpoint = f"{self.base_url}/api/v2/operations/{execution_id}"
        telemetry_endpoint = f"{self.base_url}/api/v2/operations/{execution_id}/telemetry"

        try:
            with httpx.Client(timeout=self.timeout) as client:
                res_status = client.get(status_endpoint, headers=self.headers)
                if res_status.status_code != 200:
                    return Collection(telemetry_available=False, alerts_available=False, error="STATUS_ERROR")
                
                res_tel = client.get(telemetry_endpoint, headers=self.headers)
                if res_tel.status_code == 404:
                    return Collection(telemetry_available=False, alerts_available=False)
                
                res_tel.raise_for_status()
                raw_data = res_tel.json()

                events = []
                if isinstance(raw_data, list):
                    for item in raw_data:
                        events.append(Event(
                            source_id="caldera_api",
                            source="MITRE_CALDERA",
                            timestamp=item.get("timestamp"),
                            laboratory_id=context.laboratory_id,
                            asset_id=context.asset_id,
                            execution_id=context.execution_id,
                            marker=context.marker,
                            behavior=context.behavior,
                            kind="telemetry",
                            rule_id=None,
                            synthetic=context.synthetic,
                            raw=item
                        ))

                return Collection(
                    events=tuple(events),
                    telemetry_available=True,
                    alerts_available=False,
                    complete=True
                )
        except Exception as e:
            return Collection(telemetry_available=False, alerts_available=False, error=str(e))

    def cleanup(self, context: ExecutionContext) -> None:
        endpoint = f"{self.base_url}/api/v2/operations/{context.execution_id}/cancel"
        try:
            with httpx.Client(timeout=self.timeout) as client:
                client.post(endpoint, headers=self.headers)
        except Exception:
            pass
