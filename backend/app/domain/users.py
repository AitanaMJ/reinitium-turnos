"""Usuarios administrativos y roles."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum

from app.domain.errors import ValidationError


class Role(StrEnum):
    ADMIN = "admin"  # todo, incluida configuración, servicios y usuarios
    STAFF = "staff"  # operación diaria: agenda, turnos, clientes, cobros


MAX_FAILED_LOGINS = 5
LOCKOUT = timedelta(minutes=15)
MIN_PASSWORD_LENGTH = 10


@dataclass(slots=True)
class User:
    id: int | None
    email: str
    full_name: str
    role: Role
    password_hash: str
    active: bool = True
    failed_login_count: int = 0
    locked_until: datetime | None = None
    last_login_at: datetime | None = None

    def is_locked(self, now: datetime) -> bool:
        return self.locked_until is not None and self.locked_until > now

    def register_failed_login(self, now: datetime) -> None:
        self.failed_login_count += 1
        if self.failed_login_count >= MAX_FAILED_LOGINS:
            self.locked_until = now + LOCKOUT
            self.failed_login_count = 0

    def register_successful_login(self, now: datetime) -> None:
        self.failed_login_count = 0
        self.locked_until = None
        self.last_login_at = now

    def has_role(self, *roles: Role) -> bool:
        return self.role is Role.ADMIN or self.role in roles


def validate_password_strength(password: str) -> None:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ValidationError(f"La contraseña debe tener al menos {MIN_PASSWORD_LENGTH} caracteres.")
    if password.isdigit() or password.isalpha():
        raise ValidationError("La contraseña debe combinar letras y números o símbolos.")
