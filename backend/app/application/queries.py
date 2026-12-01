"""Lado de lectura del panel (CQRS liviano).

Los listados, búsquedas y métricas no necesitan reconstruir entidades de dominio: se resuelven
con consultas optimizadas que devuelven estructuras planas listas para serializar. Este
contrato aísla a la presentación de SQLAlchemy.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from enum import StrEnum
from typing import Any, Protocol

from app.domain.appointments import AppointmentStatus
from app.domain.payments import PaymentMethod, PaymentStatus

DEFAULT_PAGE_SIZE = 10


class AppointmentQuickFilter(StrEnum):
    """Atajos del listado. Los límites del día se calculan en la zona horaria del negocio."""

    CREATED_TODAY = "created_today"  # registradas hoy, sin importar la fecha de la sesión
    TODAY = "today"  # la sesión es hoy
    UPCOMING = "upcoming"  # sesiones futuras pendientes o confirmadas
    PENDING = "pending"  # requieren confirmación


class AppointmentSort(StrEnum):
    CREATED_DESC = "created_desc"
    CREATED_ASC = "created_asc"
    STARTS_ASC = "starts_asc"
    STARTS_DESC = "starts_desc"


class CustomerQuickFilter(StrEnum):
    REGISTERED_TODAY = "registered_today"
    BOOKED_TODAY = "booked_today"  # con al menos un turno creado hoy


class CustomerSort(StrEnum):
    CREATED_DESC = "created_desc"
    CREATED_ASC = "created_asc"
    LAST_BOOKING = "last_booking"
    NAME_ASC = "name_asc"
    NAME_DESC = "name_desc"


@dataclass(frozen=True, slots=True)
class AppointmentFilters:
    date_from: date | None = None
    date_to: date | None = None
    service_id: int | None = None
    status: AppointmentStatus | None = None
    resource_id: int | None = None
    customer_id: int | None = None
    q: str | None = None
    quick: AppointmentQuickFilter | None = None
    sort: AppointmentSort = AppointmentSort.CREATED_DESC
    page: int = 1
    page_size: int = DEFAULT_PAGE_SIZE


@dataclass(frozen=True, slots=True)
class CustomerFilters:
    q: str | None = None
    quick: CustomerQuickFilter | None = None
    sort: CustomerSort = CustomerSort.CREATED_DESC
    page: int = 1
    page_size: int = DEFAULT_PAGE_SIZE


@dataclass(frozen=True, slots=True)
class PaymentFilters:
    date_from: date | None = None
    date_to: date | None = None
    method: PaymentMethod | None = None
    status: PaymentStatus | None = None
    q: str | None = None
    page: int = 1
    page_size: int = DEFAULT_PAGE_SIZE


@dataclass(frozen=True, slots=True)
class Page:
    items: list[dict[str, Any]]
    total: int
    page: int
    page_size: int
    totals: dict[str, Any] | None = None


class AdminQueries(Protocol):
    def appointments(self, filters: AppointmentFilters) -> Page: ...
    def appointment_detail(self, appointment_id: int) -> dict[str, Any] | None: ...
    def customers(self, filters: CustomerFilters) -> Page: ...
    def customer_detail(self, customer_id: int) -> dict[str, Any] | None: ...
    def payments(self, filters: PaymentFilters) -> Page: ...
    def dashboard(self, period_days: int) -> dict[str, Any]: ...
    def audit_logs(self, page: int, page_size: int) -> Page: ...
