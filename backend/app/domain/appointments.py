"""Turnos: estados, transiciones válidas y entidad Appointment."""

from __future__ import annotations

import secrets
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from app.domain.errors import InvalidTransitionError


class AppointmentStatus(StrEnum):
    PENDING = "pending"
    CONFIRMED = "confirmed"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    NO_SHOW = "no_show"


STATUS_LABELS: dict[AppointmentStatus, str] = {
    AppointmentStatus.PENDING: "Pendiente",
    AppointmentStatus.CONFIRMED: "Confirmado",
    AppointmentStatus.IN_PROGRESS: "En curso",
    AppointmentStatus.COMPLETED: "Completado",
    AppointmentStatus.CANCELLED: "Cancelado",
    AppointmentStatus.NO_SHOW: "No asistió",
}

_TRANSITIONS: dict[AppointmentStatus, frozenset[AppointmentStatus]] = {
    AppointmentStatus.PENDING: frozenset({AppointmentStatus.CONFIRMED, AppointmentStatus.CANCELLED}),
    AppointmentStatus.CONFIRMED: frozenset(
        {
            AppointmentStatus.IN_PROGRESS,
            AppointmentStatus.COMPLETED,
            AppointmentStatus.CANCELLED,
            AppointmentStatus.NO_SHOW,
        }
    ),
    AppointmentStatus.IN_PROGRESS: frozenset({AppointmentStatus.COMPLETED}),
    AppointmentStatus.COMPLETED: frozenset(),
    AppointmentStatus.CANCELLED: frozenset(),
    AppointmentStatus.NO_SHOW: frozenset(),
}

# Estados que ocupan agenda (bloquean recursos).
OCCUPYING_STATUSES = frozenset(
    {
        AppointmentStatus.PENDING,
        AppointmentStatus.CONFIRMED,
        AppointmentStatus.IN_PROGRESS,
        AppointmentStatus.COMPLETED,
    }
)

RESCHEDULABLE_STATUSES = frozenset({AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED})


def allowed_transitions(current: AppointmentStatus) -> frozenset[AppointmentStatus]:
    return _TRANSITIONS[current]


def ensure_transition(current: AppointmentStatus, target: AppointmentStatus) -> None:
    if target not in _TRANSITIONS[current]:
        raise InvalidTransitionError(
            f"No se puede pasar un turno de «{STATUS_LABELS[current]}» a «{STATUS_LABELS[target]}».",
            details={"from": current.value, "to": target.value},
        )


class AppointmentSource(StrEnum):
    ONLINE = "online"
    ADMIN = "admin"


_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # sin 0/O/1/I/L para dictarlo por teléfono


def generate_booking_code() -> str:
    return "RN-" + "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))


@dataclass(slots=True)
class Appointment:
    id: int | None
    code: str
    customer_id: int
    service_id: int
    starts_at: datetime
    ends_at: datetime
    buffer_minutes: int
    status: AppointmentStatus
    source: AppointmentSource
    service_name_snapshot: str
    duration_minutes_snapshot: int
    price_snapshot: Decimal | None
    customer_notes: str | None = None
    internal_notes: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    cancelled_at: datetime | None = None
    cancellation_reason: str | None = None
    resource_ids: list[int] = field(default_factory=list)

    def transition_to(self, target: AppointmentStatus, *, at: datetime, reason: str | None = None) -> AppointmentStatus:
        previous = self.status
        ensure_transition(previous, target)
        self.status = target
        if target is AppointmentStatus.CANCELLED:
            self.cancelled_at = at
            self.cancellation_reason = reason
        return previous

    @property
    def occupies_agenda(self) -> bool:
        return self.status in OCCUPYING_STATUSES

    @property
    def can_be_rescheduled(self) -> bool:
        return self.status in RESCHEDULABLE_STATUSES


@dataclass(frozen=True, slots=True)
class StatusChange:
    appointment_id: int
    from_status: AppointmentStatus | None
    to_status: AppointmentStatus
    changed_at: datetime
    actor_user_id: int | None
    source: str
    note: str | None = None
