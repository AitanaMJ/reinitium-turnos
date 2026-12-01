"""Transformaciones de salida compartidas por varios routers."""

from __future__ import annotations

from datetime import UTC, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app.application.messaging import customer_to_business_link
from app.domain.appointments import STATUS_LABELS, Appointment, AppointmentStatus
from app.domain.availability import Slot
from app.domain.settings import BusinessSettings
from app.presentation.schemas.common import SlotOut


def slots_out(slots: list[Slot], tz: ZoneInfo) -> list[SlotOut]:
    return [
        SlotOut(starts_at=s.starts_at, ends_at=s.ends_at, label=s.starts_at.astimezone(tz).strftime("%H:%M"))
        for s in slots
    ]


def manage_url(base: str, token: str) -> str:
    return f"{base.rstrip('/')}/turno/{token}"


def public_appointment(appointment: Appointment, settings: BusinessSettings, *, now: Any) -> dict[str, Any]:
    deadline = appointment.starts_at - timedelta(hours=settings.cancellation_min_hours)
    within_policy = now <= deadline
    active = appointment.status in (AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED)
    return {
        "code": appointment.code,
        "status": appointment.status.value,
        "status_label": STATUS_LABELS[appointment.status],
        "service_id": appointment.service_id,
        "service_name": appointment.service_name_snapshot,
        "starts_at": appointment.starts_at.astimezone(UTC),
        "ends_at": appointment.ends_at.astimezone(UTC),
        "duration_minutes": appointment.duration_minutes_snapshot,
        "price": appointment.price_snapshot,
        "can_cancel": active and within_policy,
        "can_reschedule": active and within_policy,
        "change_deadline": deadline.astimezone(UTC),
        "whatsapp_url": customer_to_business_link(appointment, settings),
        "business": {
            "name": settings.business_name,
            "address": settings.address,
            "city": settings.city,
            "whatsapp_phone": settings.whatsapp_phone,
            "maps_url": settings.maps_url,
        },
    }
