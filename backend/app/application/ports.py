"""Puertos de la capa de aplicación (Dependency Inversion).

Los casos de uso dependen de estas abstracciones; la infraestructura las implementa y el
composition root (`app.container`) las conecta.
"""

from __future__ import annotations

from datetime import datetime
from types import TracebackType
from typing import Protocol

from app.domain.repositories import (
    AppointmentRepository,
    AuditLogRepository,
    CategoryRepository,
    CustomerRepository,
    ManagementTokenRepository,
    PaymentRepository,
    ResourceRepository,
    ScheduleRepository,
    ServiceRepository,
    SessionRepository,
    SettingsRepository,
    UserRepository,
)


class UnitOfWork(Protocol):
    """Agrupa repositorios en una única transacción."""

    services: ServiceRepository
    categories: CategoryRepository
    resources: ResourceRepository
    customers: CustomerRepository
    appointments: AppointmentRepository
    tokens: ManagementTokenRepository
    schedule: ScheduleRepository
    payments: PaymentRepository
    settings: SettingsRepository
    users: UserRepository
    sessions: SessionRepository
    audit: AuditLogRepository

    def __enter__(self) -> UnitOfWork: ...
    def __exit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, tb: TracebackType | None
    ) -> None: ...
    def commit(self) -> None: ...
    def rollback(self) -> None: ...


class UnitOfWorkFactory(Protocol):
    def __call__(self) -> UnitOfWork: ...


class Clock(Protocol):
    def now(self) -> datetime: ...


class PasswordHasher(Protocol):
    def hash(self, password: str) -> str: ...
    def verify(self, password_hash: str, password: str) -> bool: ...
    def needs_rehash(self, password_hash: str) -> bool: ...


class SecretTokenService(Protocol):
    """Genera tokens opacos no predecibles y su huella para almacenar (nunca se guarda el token)."""

    def generate(self) -> str: ...
    def digest(self, token: str) -> str: ...


class ImageStorage(Protocol):
    def save_image(self, content: bytes, *, prefix: str) -> str:
        """Valida, normaliza y guarda una imagen. Devuelve la URL pública relativa."""
        ...


class CustomerMessenger(Protocol):
    """Adaptador de mensajería saliente.

    Hoy la implementación por defecto no envía nada (los mensajes se abren manualmente vía
    enlaces wa.me). Queda preparado para conectar WhatsApp Business API con credenciales reales.
    """

    def send(self, phone_e164: str, message: str) -> bool: ...
