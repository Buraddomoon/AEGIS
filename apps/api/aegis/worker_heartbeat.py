"""One shared Redis heartbeat for the execution worker pool."""

from datetime import UTC, datetime
from typing import Literal, TypedDict

from redis import Redis
from redis.backoff import NoBackoff
from redis.exceptions import RedisError
from redis.retry import Retry

from aegis.config import settings

KEY = "aegis:worker:heartbeat"
INTERVAL_SECONDS = 5
TTL_SECONDS = 15


class Heartbeat(TypedDict):
    status: Literal["recent", "missing", "stale", "invalid", "redis_unavailable"]
    age_seconds: int | None


def client() -> Redis:
    return Redis.from_url(
        settings().redis_url,
        socket_connect_timeout=1,
        socket_timeout=1,
        retry=Retry(NoBackoff(), 0),
    )


def read() -> Heartbeat:
    try:
        # Bound even a value written by a misconfigured producer.
        with client() as redis:
            value = redis.getrange(KEY, 0, 64)
    except RedisError:
        return {"status": "redis_unavailable", "age_seconds": None}
    if not value:
        return {"status": "missing", "age_seconds": None}
    try:
        if len(value) > 64:
            raise ValueError("Unexpected heartbeat size")
        observed = datetime.fromisoformat(value.decode("ascii"))
        age = int((datetime.now(UTC) - observed).total_seconds() // 1)
    except (ValueError, TypeError, OverflowError):
        return {"status": "invalid", "age_seconds": None}
    if age < 0:
        return {"status": "invalid", "age_seconds": None}
    return {
        "status": "stale" if age >= TTL_SECONDS else "recent",
        "age_seconds": age,
    }
