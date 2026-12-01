"""Rate limiting en memoria con ventana deslizante.

Suficiente para un único proceso/servidor (el despliegue previsto). Nginx aplica además un
límite por IP en `/api/` como primera barrera. Para múltiples réplicas, reemplazar por Redis.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque


class SlidingWindowRateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        """Registra un intento. Devuelve (permitido, segundos_hasta_reintentar)."""
        now = time.monotonic()
        with self._lock:
            bucket = self._hits[key]
            while bucket and bucket[0] <= now - window_seconds:
                bucket.popleft()
            if len(bucket) >= limit:
                retry = int(bucket[0] + window_seconds - now) + 1
                return False, retry
            bucket.append(now)
            if len(self._hits) > 50_000:  # evita crecimiento ilimitado
                for k in [k for k, v in self._hits.items() if not v][:10_000]:
                    del self._hits[k]
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
