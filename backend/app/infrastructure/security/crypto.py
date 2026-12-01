from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import UTC, datetime

from argon2 import PasswordHasher as _Argon2
from argon2 import Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(UTC)


class Argon2PasswordHasher:
    """Argon2id con parámetros recomendados por OWASP (m=19 MiB, t=2, p=1) o superiores."""

    def __init__(self) -> None:
        self._ph = _Argon2(time_cost=3, memory_cost=65536, parallelism=2, hash_len=32, salt_len=16, type=Type.ID)

    def hash(self, password: str) -> str:
        return self._ph.hash(password)

    def verify(self, password_hash: str, password: str) -> bool:
        try:
            return self._ph.verify(password_hash, password)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False

    def needs_rehash(self, password_hash: str) -> bool:
        return self._ph.check_needs_rehash(password_hash)


class HmacTokenService:
    """Tokens de 256 bits (`secrets.token_urlsafe`). En base se guarda HMAC-SHA256(pepper, token):
    aun con un volcado de la base, sin el pepper no se pueden usar ni verificar tokens."""

    def __init__(self, pepper: str) -> None:
        self._key = pepper.encode()

    def generate(self) -> str:
        return secrets.token_urlsafe(32)

    def digest(self, token: str) -> str:
        return hmac.new(self._key, token.encode(), hashlib.sha256).hexdigest()
