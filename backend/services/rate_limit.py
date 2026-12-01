from __future__ import annotations

import threading
import time
from collections import deque

from fastapi import Request

from errors import api_error

_LOCK = threading.Lock()
_BUCKETS: dict[str, deque[float]] = {}
_LAST_CLEANUP_AT = 0.0

AUTH_RATE_LIMIT = 30
AUTH_RATE_WINDOW_SECONDS = 60


def _prune_expired_buckets(cutoff: float) -> None:
    """Remove expired entries across buckets and drop empty IP buckets."""

    empty_keys = []

    for bucket_key, bucket in _BUCKETS.items():
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if not bucket:
            empty_keys.append(bucket_key)

    for bucket_key in empty_keys:
        del _BUCKETS[bucket_key]


def enforce_auth_rate_limit(request: Request, scope: str) -> None:
    """Apply a simple per-process sliding-window limit to auth endpoints."""

    global _LAST_CLEANUP_AT

    client_host = request.client.host if request.client else "unknown"
    key = f"{scope}:{client_host}"
    now = time.monotonic()
    cutoff = now - AUTH_RATE_WINDOW_SECONDS

    with _LOCK:
        if now - _LAST_CLEANUP_AT >= AUTH_RATE_WINDOW_SECONDS:
            _prune_expired_buckets(cutoff)
            _LAST_CLEANUP_AT = now

        bucket = _BUCKETS.get(key)

        if bucket is not None:
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if not bucket:
                del _BUCKETS[key]
                bucket = None

        if bucket is not None and len(bucket) >= AUTH_RATE_LIMIT:
            retry_after = max(1, int(AUTH_RATE_WINDOW_SECONDS - (now - bucket[0])))
            raise api_error(
                429,
                "rate_limit_exceeded",
                "Too many authentication attempts. Please try again later.",
                headers={"Retry-After": str(retry_after)},
            )

        if bucket is None:
            bucket = deque()
            _BUCKETS[key] = bucket

        bucket.append(now)
