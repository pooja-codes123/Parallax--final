"""Lightweight in-memory sliding-window rate limiter using Python stdlib only."""

from __future__ import annotations

import math
import threading
import time
from collections import deque
from typing import Callable, Deque, Dict, Tuple


class SlidingWindowRateLimiter:
    """Thread-safe per-key sliding-window rate limiter with bounded bucket growth."""

    def __init__(
        self,
        clock: Callable[[], float] | None = None,
        max_buckets: int = 4096,
    ) -> None:
        self._clock = clock or time.monotonic
        self._max_buckets = max(64, max_buckets)
        self._lock = threading.Lock()
        self._buckets: Dict[str, Deque[float]] = {}

    def _prune_empty_or_stale(self, now: float, window_seconds: int) -> None:
        cutoff = now - window_seconds
        stale_keys = []
        for key, dq in self._buckets.items():
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if not dq:
                stale_keys.append(key)
        for key in stale_keys:
            self._buckets.pop(key, None)

        if len(self._buckets) >= self._max_buckets:
            # Drop oldest bucket key to guarantee bounded memory under spoofed load
            oldest_key = next(iter(self._buckets), None)
            if oldest_key is not None:
                self._buckets.pop(oldest_key, None)

    def check_and_consume(
        self,
        key: str,
        limit: int,
        window_seconds: int,
    ) -> Tuple[bool, int]:
        """Consume 1 attempt for key if under limit; otherwise return (False, retry_after_sec)."""
        if limit <= 0 or window_seconds <= 0:
            return True, 0

        now = self._clock()
        cutoff = now - window_seconds

        with self._lock:
            bucket = self._buckets.get(key)
            if bucket is None:
                if len(self._buckets) >= self._max_buckets:
                    self._prune_empty_or_stale(now, window_seconds)
                bucket = deque()
                self._buckets[key] = bucket

            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= limit:
                retry_after = max(1, math.ceil((bucket[0] + window_seconds) - now))
                return False, retry_after

            bucket.append(now)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()
