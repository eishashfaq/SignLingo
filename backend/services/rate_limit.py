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

_RECOGNITION_LOCK = threading.Lock()
_RECOGNITION_BUCKETS: dict[str, deque[float]] = {}
_RECOGNITION_LAST_CLEANUP_AT = 0.0

RECOGNITION_RATE_LIMIT = 5
RECOGNITION_RATE_WINDOW_SECONDS = 10 * 60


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


def _prune_recognition_buckets(cutoff: float) -> None:
    """Remove expired recognition entries and drop empty user buckets."""

    empty_keys = []

    for bucket_key, bucket in _RECOGNITION_BUCKETS.items():
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if not bucket:
            empty_keys.append(bucket_key)

    for bucket_key in empty_keys:
        del _RECOGNITION_BUCKETS[bucket_key]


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


def reset_recognition_rate_limit_state() -> None:
    """Clear in-memory recognition rate-limit state (intended for tests)."""

    global _RECOGNITION_LAST_CLEANUP_AT

    with _RECOGNITION_LOCK:
        _RECOGNITION_BUCKETS.clear()
        _RECOGNITION_LAST_CLEANUP_AT = 0.0


def enforce_recognition_rate_limit(user_id: object, scope: str = "recognition:predict") -> None:
    """Apply a per-process, per-user sliding-window limit to recognition."""

    global _RECOGNITION_LAST_CLEANUP_AT

    key = f"{scope}:user:{user_id}"
    now = time.monotonic()
    cutoff = now - RECOGNITION_RATE_WINDOW_SECONDS

    with _RECOGNITION_LOCK:
        if now - _RECOGNITION_LAST_CLEANUP_AT >= RECOGNITION_RATE_WINDOW_SECONDS:
            _prune_recognition_buckets(cutoff)
            _RECOGNITION_LAST_CLEANUP_AT = now

        bucket = _RECOGNITION_BUCKETS.get(key)

        if bucket is not None:
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if not bucket:
                del _RECOGNITION_BUCKETS[key]
                bucket = None

        if bucket is not None and len(bucket) >= RECOGNITION_RATE_LIMIT:
            retry_after = max(
                1,
                int(RECOGNITION_RATE_WINDOW_SECONDS - (now - bucket[0])),
            )
            raise api_error(
                429,
                "recognition_rate_limit_exceeded",
                "Too many recognition requests. Please wait before trying again.",
                headers={"Retry-After": str(retry_after)},
            )

        if bucket is None:
            bucket = deque()
            _RECOGNITION_BUCKETS[key] = bucket

        bucket.append(now)
