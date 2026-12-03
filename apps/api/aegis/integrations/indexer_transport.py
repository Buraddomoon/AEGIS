"""Bounded HTTPS transport for self-managed defensive indexers."""

import asyncio
import ipaddress
import json
import ssl
import time
from collections.abc import Callable
from urllib.parse import urlsplit

import httpx


def pinned_origin(url: str, allowed_ip: str):
    parsed = urlsplit(url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path not in {"", "/"}
        or parsed.query
        or parsed.fragment
        or any(char.isspace() or ord(char) < 32 for char in url)
        or any(char in parsed.netloc for char in "%\\")
    ):
        raise ValueError("Indexer exige origem HTTPS sem caminho ou credenciais na URL.")
    if parsed.port is not None and not 1 <= parsed.port <= 65535:
        raise ValueError("Porta Indexer inválida.")
    ip = ipaddress.ip_address(allowed_ip)
    checked_ip = getattr(ip, "ipv4_mapped", None) or ip
    if (
        checked_ip.is_loopback
        or checked_ip.is_link_local
        or checked_ip.is_multicast
        or checked_ip.is_unspecified
        or getattr(ip, "scope_id", None) is not None
    ):
        raise ValueError("Destino de integração não permitido.")
    return parsed, ip


class PinnedIndexerClient:
    def __init__(
        self,
        url: str,
        allowed_ip: str,
        *,
        request_timeout_seconds: float,
        guard: Callable[[], None] = lambda: None,
        budget_end: float | None = None,
        ca_bundle: str | None = None,
        ca_data: str | None = None,
        auth: tuple[str, str] | None = None,
        headers: dict[str, str] | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
        product: str | None = None,
    ):
        parsed, ip = pinned_origin(url, allowed_ip)
        self.guard, self.budget_end = guard, budget_end
        self.request_timeout_seconds, self.product = request_timeout_seconds, product
        self.bytes_read = 0
        self.hostname = parsed.hostname
        self.authority = parsed.netloc
        address = f"[{ip}]" if ip.version == 6 else str(ip)
        self.base = f"https://{address}:{parsed.port or 443}"
        self.loop, self.closed = asyncio.Runner(), False
        self.client = httpx.AsyncClient(
            auth=auth,
            headers=headers,
            verify=ssl.create_default_context(cafile=ca_bundle, cadata=ca_data),
            transport=transport,
            timeout=httpx.Timeout(10, connect=3),
            follow_redirects=False,
            trust_env=False,
            limits=httpx.Limits(max_connections=2),
        )

    def _request(self, method: str, path: str, body: dict | None = None) -> dict:
        return self.loop.run(self._request_async(method, path, body))

    async def _request_async(self, method: str, path: str, body: dict | None) -> dict:
        cleanup = method == "DELETE"
        if not cleanup:
            self.guard()
        timeout = 0.5 if cleanup else self.request_timeout_seconds
        if self.budget_end is not None:
            timeout = min(timeout, self.budget_end + (1 if cleanup else 0) - time.monotonic())
            if timeout <= 0:
                raise TimeoutError("Orçamento de consulta esgotado.")
        request_end = time.monotonic() + timeout
        # Total timeout covers pool/connect/TLS/headers and even a trickling body.
        async with asyncio.timeout(timeout):
            request = self.client.build_request(
                method,
                self.base + path,
                json=body,
                timeout=httpx.Timeout(timeout, connect=min(timeout, 2)),
                headers={"Host": self.authority, "Accept-Encoding": "identity"},
                extensions={"sni_hostname": self.hostname},
            )
            response = await self.client.send(request, stream=True)
            try:
                response.raise_for_status()
                if 300 <= response.status_code < 400:
                    raise ValueError("Redirects de integração são proibidos.")
                if self.product and response.headers.get("x-elastic-product") != self.product:
                    raise ValueError("Produto de integração inesperado.")
                if response.headers.get("content-encoding", "identity") != "identity":
                    raise ValueError("Resposta comprimida não aceita neste contrato limitado.")
                chunks, size = [], 0
                async for chunk in response.aiter_bytes():
                    if not cleanup:
                        self.guard()
                    size += len(chunk)
                    self.bytes_read += len(chunk)
                    if size > 8_000_000 or self.bytes_read > 16_000_000:
                        raise ValueError("Resposta excede limite de tamanho.")
                    chunks.append(chunk)
                try:
                    value = json.loads(b"".join(chunks))
                except RecursionError:
                    raise ValueError("Documento JSON excessivamente aninhado.") from None
                if time.monotonic() > request_end:
                    raise TimeoutError("Orçamento esgotado durante parsing.")
            finally:
                try:
                    async with asyncio.timeout(0.5):
                        await response.aclose()
                except TimeoutError:
                    pass
        if not isinstance(value, dict):
            raise ValueError("Schema de resposta inesperado.")
        return value

    async def _close(self):
        async with asyncio.timeout(0.5):
            await self.client.aclose()

    def close(self):
        if not self.closed:
            self.closed = True
            try:
                self.loop.run(self._close())
            except TimeoutError:
                pass
            finally:
                self.loop.close()
