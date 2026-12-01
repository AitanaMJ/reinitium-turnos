"""API pública: catálogo, disponibilidad, reservas y gestión del turno por enlace seguro."""

from __future__ import annotations

from datetime import date
from typing import Any
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from app.application.booking import Actor, CustomerData, OnlineBookingCommand
from app.application.messaging import build_ics
from app.domain.appointments import AppointmentStatus
from app.domain.errors import NotFoundError
from app.domain.payments import PAYMENT_METHOD_LABELS, PaymentMethod
from app.presentation.deps import ContainerDep, rate_limit
from app.presentation.presenters import manage_url, public_appointment, slots_out
from app.presentation.schemas.common import ServiceOut, SlotOut
from app.presentation.schemas.requests import BookingIn, CancelIn, RescheduleIn

router = APIRouter(prefix="/api/public", tags=["Público"])

_read_limit = Depends(rate_limit("public-read", 240, 60))
_book_limit = Depends(rate_limit("public-book", 10, 600))
_manage_limit = Depends(rate_limit("public-manage", 30, 600))


@router.get("/settings", dependencies=[_read_limit], summary="Datos públicos del negocio")
def public_settings(c: ContainerDep) -> dict[str, Any]:
    s = c.settings.get()
    hours = c.schedule.business_hours()
    return {
        "business_name": s.business_name,
        "tagline": s.tagline,
        "address": s.address,
        "city": s.city,
        "whatsapp_phone": s.whatsapp_phone,
        "instagram_url": s.instagram_url,
        "maps_url": s.maps_url,
        "email": s.email,
        "logo_url": s.logo_url,
        "timezone": s.timezone,
        "confirmation_mode": s.confirmation_mode.value,
        "max_days_ahead": s.max_days_ahead,
        "cancellation_min_hours": s.cancellation_min_hours,
        "booking_policy": s.booking_policy,
        "cancellation_policy": s.cancellation_policy,
        "payment_methods": [{"code": m, "label": PAYMENT_METHOD_LABELS[PaymentMethod(m)]} for m in s.payment_methods],
        "faqs": s.faqs,
        "business_hours": [
            {"weekday": h.weekday, "opens_at": h.opens_at.strftime("%H:%M"), "closes_at": h.closes_at.strftime("%H:%M")}
            for h in hours
        ],
    }


@router.get("/services", response_model=list[ServiceOut], dependencies=[_read_limit], summary="Servicios activos")
def list_services(c: ContainerDep) -> list[ServiceOut]:
    cats = {cat.id: cat.name for cat in c.catalog.categories() if cat.id}
    return [ServiceOut.of(s, cats) for s in c.catalog.list_public()]


@router.get(
    "/availability/days", response_model=list[date], dependencies=[_read_limit], summary="Días con horarios disponibles"
)
def available_days(
    c: ContainerDep, service_id: int, start: date = Query(alias="from"), end: date = Query(alias="to")
) -> list[date]:
    if (end - start).days > 93:
        raise HTTPException(422, "El rango máximo es de tres meses.")
    return c.availability.available_days(service_id, start, end)


@router.get(
    "/availability/slots",
    response_model=list[SlotOut],
    dependencies=[_read_limit],
    summary="Horarios disponibles de un día",
)
def available_slots(c: ContainerDep, service_id: int, day: date = Query(alias="date")) -> list[SlotOut]:
    tz = ZoneInfo(c.settings.get().timezone)
    return slots_out(c.availability.slots_for_day(service_id, day), tz)


@router.post("/bookings", status_code=201, dependencies=[_book_limit], summary="Crear una reserva online")
def create_booking(body: BookingIn, c: ContainerDep) -> dict[str, Any]:
    if body.website:
        raise HTTPException(422, "No se pudo procesar la reserva.")
    result = c.create_online_booking.execute(
        OnlineBookingCommand(
            service_id=body.service_id,
            starts_at=body.starts_at,
            customer=CustomerData(
                body.customer.first_name, body.customer.last_name, body.customer.phone, body.customer.email
            ),
            notes=body.notes,
            accepted_policies=body.accepted_policies,
        )
    )
    data = public_appointment(result.appointment, result.settings, now=c.clock.now())
    data["customer_first_name"] = result.customer.first_name
    data["manage_token"] = result.management_token
    data["manage_url"] = manage_url(c.config.public_base_url, result.management_token)
    data["requires_approval"] = result.appointment.status is AppointmentStatus.PENDING
    return data


def _load(c: ContainerDep, token: str) -> Any:
    appointment_id = c.links.resolve(token)
    with c.uow_factory() as uow:
        appointment = uow.appointments.get(appointment_id)
        if appointment is None:
            raise NotFoundError("El turno no existe.")
        return appointment


@router.get("/manage/{token}", dependencies=[_manage_limit], summary="Ver un turno con el enlace de gestión")
def manage_view(token: str, c: ContainerDep) -> dict[str, Any]:
    appointment = _load(c, token)
    return public_appointment(appointment, c.settings.get(), now=c.clock.now())


@router.get("/manage/{token}/days", response_model=list[date], dependencies=[_manage_limit])
def manage_days(
    token: str, c: ContainerDep, start: date = Query(alias="from"), end: date = Query(alias="to")
) -> list[date]:
    appointment = _load(c, token)
    return c.availability.available_days(appointment.service_id, start, end, exclude_appointment_id=appointment.id)


@router.get("/manage/{token}/slots", response_model=list[SlotOut], dependencies=[_manage_limit])
def manage_slots(token: str, c: ContainerDep, day: date = Query(alias="date")) -> list[SlotOut]:
    appointment = _load(c, token)
    tz = ZoneInfo(c.settings.get().timezone)
    return slots_out(
        c.availability.slots_for_day(appointment.service_id, day, exclude_appointment_id=appointment.id), tz
    )


@router.post("/manage/{token}/cancel", dependencies=[_manage_limit], summary="Cancelar desde el enlace")
def manage_cancel(token: str, body: CancelIn, c: ContainerDep) -> dict[str, Any]:
    appointment = _load(c, token)
    updated = c.change_status.execute(
        appointment.id, AppointmentStatus.CANCELLED, Actor(None), note=body.reason or "Cancelado por el cliente"
    )
    return public_appointment(updated, c.settings.get(), now=c.clock.now())


@router.post("/manage/{token}/reschedule", dependencies=[_manage_limit], summary="Reprogramar desde el enlace")
def manage_reschedule(token: str, body: RescheduleIn, c: ContainerDep) -> dict[str, Any]:
    appointment = _load(c, token)
    updated = c.reschedule.execute(appointment.id, body.starts_at, Actor(None))
    return public_appointment(updated, c.settings.get(), now=c.clock.now())


@router.get("/manage/{token}/calendar.ics", dependencies=[_manage_limit], summary="Archivo de calendario")
def manage_ics(token: str, c: ContainerDep) -> Response:
    appointment = _load(c, token)
    domain = urlparse(c.config.public_base_url).hostname or "reinitium.local"
    ics = build_ics(appointment, c.settings.get(), now=c.clock.now(), domain=domain)
    return Response(
        ics,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="turno-{appointment.code}.ics"'},
    )
