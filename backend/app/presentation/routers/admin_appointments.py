"""Panel: dashboard, agenda, turnos, clientes, cobros y exportaciones."""

from __future__ import annotations

from datetime import date
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import AwareDatetime

from app.application.booking import Actor, CustomerData, ManualBookingCommand
from app.application.messaging import TEMPLATE_KEYS, business_to_customer_link
from app.application.payments import PaymentInput
from app.application.queries import (
    DEFAULT_PAGE_SIZE,
    AppointmentFilters,
    AppointmentQuickFilter,
    AppointmentSort,
    CustomerFilters,
    CustomerQuickFilter,
    CustomerSort,
    PaymentFilters,
)
from app.domain.appointments import STATUS_LABELS, AppointmentStatus, allowed_transitions
from app.domain.availability import UNAVAILABILITY_MESSAGES
from app.domain.errors import NotFoundError
from app.domain.payments import PaymentMethod, PaymentStatus
from app.presentation.deps import ContainerDep, StaffUser
from app.presentation.presenters import manage_url, slots_out
from app.presentation.schemas.common import PageOut, SlotOut
from app.presentation.schemas.requests import (
    CustomerUpdateIn,
    ManualAppointmentIn,
    NotesIn,
    PaymentIn,
    RescheduleIn,
    StatusIn,
)

router = APIRouter(prefix="/api/admin", tags=["Panel: operación"])


def _csv(content: str, name: str) -> Response:
    return Response(
        content, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'}
    )


def appointment_filters(
    date_from: date | None = None,
    date_to: date | None = None,
    service_id: int | None = None,
    status: AppointmentStatus | None = None,
    resource_id: int | None = None,
    customer_id: int | None = None,
    q: str | None = Query(None, max_length=100),
    quick: AppointmentQuickFilter | None = Query(
        None, description="created_today | today | upcoming | pending (día según la zona del negocio)"
    ),
    sort: AppointmentSort = Query(AppointmentSort.CREATED_DESC, description="Por defecto: creados más recientes"),
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=500),
) -> AppointmentFilters:
    """Filtros comunes del listado y de la exportación (la exportación ignora la paginación)."""
    return AppointmentFilters(
        date_from=date_from,
        date_to=date_to,
        service_id=service_id,
        status=status,
        resource_id=resource_id,
        customer_id=customer_id,
        q=(q or "").strip() or None,
        quick=quick,
        sort=sort,
        page=page,
        page_size=page_size,
    )


AppointmentFiltersDep = Annotated[AppointmentFilters, Depends(appointment_filters)]


def customer_filters(
    q: str | None = Query(None, max_length=100),
    quick: CustomerQuickFilter | None = Query(None, description="registered_today | booked_today"),
    sort: CustomerSort = Query(CustomerSort.CREATED_DESC),
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=200),
) -> CustomerFilters:
    return CustomerFilters(q=(q or "").strip() or None, quick=quick, sort=sort, page=page, page_size=page_size)


CustomerFiltersDep = Annotated[CustomerFilters, Depends(customer_filters)]


@router.get("/dashboard", summary="Métricas del panel")
def dashboard(_: StaffUser, c: ContainerDep, period_days: int = Query(30, ge=7, le=365)) -> dict[str, Any]:
    return c.queries.dashboard(period_days)


@router.get("/appointments", response_model=PageOut, summary="Buscar, filtrar y ordenar turnos (paginado)")
def list_appointments(_: StaffUser, c: ContainerDep, filters: AppointmentFiltersDep) -> PageOut:
    page_ = c.queries.appointments(filters)
    return PageOut(items=page_.items, total=page_.total, page=page_.page, page_size=page_.page_size)


@router.get("/appointments/export.csv", summary="Exportar TODOS los turnos que coinciden con los filtros")
def export_appointments(user: StaffUser, c: ContainerDep, filters: AppointmentFiltersDep) -> Response:
    tz = ZoneInfo(c.settings.get().timezone)
    content = c.exporter.appointments(filters, tz)
    with c.uow_factory() as uow:
        uow.audit.add(
            actor_user_id=user.id,
            action="export.appointments",
            entity="appointment",
            entity_id=None,
            details={
                "from": str(filters.date_from),
                "to": str(filters.date_to),
                "quick": filters.quick.value if filters.quick else None,
            },
        )
        uow.commit()
    return _csv(content, "turnos.csv")


@router.post("/appointments", status_code=201, summary="Crear turno manual")
def create_appointment(body: ManualAppointmentIn, user: StaffUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    result = c.create_manual_appointment.execute(
        ManualBookingCommand(
            service_id=body.service_id,
            starts_at=body.starts_at,
            customer_id=body.customer_id,
            customer=CustomerData(
                body.customer.first_name, body.customer.last_name, body.customer.phone, body.customer.email
            )
            if body.customer
            else None,
            notes=body.notes,
            internal_notes=body.internal_notes,
            status=body.status,
            allow_outside_hours=body.allow_outside_hours,
            actor_user_id=user.id,
            payment=_payment_input(body.payment) if body.payment else None,
        )
    )
    assert result.appointment.id is not None
    return {
        "id": result.appointment.id,
        "code": result.appointment.code,
        "manage_url": manage_url(c.config.public_base_url, result.management_token),
    }


def _payment_input(body: PaymentIn) -> PaymentInput:
    return PaymentInput(body.amount, body.method, body.status, body.paid_at, body.reference)


def _detail(c: ContainerDep, appointment_id: int) -> dict[str, Any]:
    data = c.queries.appointment_detail(appointment_id)
    if data is None:
        raise NotFoundError("El turno no existe.")
    status = AppointmentStatus(data["status"])
    data["status_label"] = STATUS_LABELS[status]
    data["allowed_transitions"] = [s.value for s in allowed_transitions(status)]
    settings = c.settings.get()
    with c.uow_factory() as uow:
        appointment = uow.appointments.get(appointment_id)
        customer = uow.customers.get(data["customer_id"])
    assert appointment is not None and customer is not None
    data["whatsapp_links"] = {k: business_to_customer_link(k, appointment, customer, settings) for k in TEMPLATE_KEYS}
    return data


@router.get("/appointments/{appointment_id}", summary="Detalle de turno con historial y cobros")
def get_appointment(appointment_id: int, _: StaffUser, c: ContainerDep) -> dict[str, Any]:
    return _detail(c, appointment_id)


@router.post("/appointments/{appointment_id}/status", summary="Cambiar estado (transiciones validadas)")
def change_status(appointment_id: int, body: StatusIn, user: StaffUser, c: ContainerDep) -> dict[str, Any]:
    c.change_status.execute(appointment_id, body.status, Actor(user.id), note=body.note)
    return _detail(c, appointment_id)


@router.post("/appointments/{appointment_id}/reschedule", summary="Reprogramar turno")
def reschedule(appointment_id: int, body: RescheduleIn, user: StaffUser, c: ContainerDep) -> dict[str, Any]:
    c.reschedule.execute(appointment_id, body.starts_at, Actor(user.id), allow_outside_hours=body.allow_outside_hours)
    return _detail(c, appointment_id)


@router.put("/appointments/{appointment_id}/notes", summary="Observaciones internas")
def update_notes(appointment_id: int, body: NotesIn, user: StaffUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    c.update_notes.execute(appointment_id, body.internal_notes, user.id)
    return _detail(c, appointment_id)


@router.post("/appointments/{appointment_id}/link", summary="Regenerar enlace de gestión (revoca el anterior)")
def regenerate_link(appointment_id: int, user: StaffUser, c: ContainerDep) -> dict[str, str]:
    assert user.id is not None
    token = c.links.regenerate(appointment_id, user.id)
    return {"manage_url": manage_url(c.config.public_base_url, token)}


@router.delete("/appointments/{appointment_id}/link", status_code=204, summary="Revocar enlaces de gestión")
def revoke_link(appointment_id: int, user: StaffUser, c: ContainerDep) -> Response:
    assert user.id is not None
    c.links.revoke(appointment_id, user.id)
    return Response(status_code=204)


@router.get("/availability/slots", response_model=list[SlotOut], summary="Horarios libres (panel)")
def admin_slots(
    _: StaffUser,
    c: ContainerDep,
    service_id: int,
    day: date = Query(alias="date"),
    exclude_appointment_id: int | None = None,
    include_past: bool = Query(False, description="Incluir horarios ya transcurridos (carga de sesiones realizadas)"),
) -> list[SlotOut]:
    tz = ZoneInfo(c.settings.get().timezone)
    return slots_out(
        c.availability.slots_for_day(
            service_id, day, exclude_appointment_id=exclude_appointment_id, admin=True, include_past=include_past
        ),
        tz,
    )


@router.get("/availability/check", summary="¿Está libre este inicio exacto? (indicador del panel)")
def admin_check_start(
    _: StaffUser,
    c: ContainerDep,
    service_id: int,
    starts_at: AwareDatetime,
    exclude_appointment_id: int | None = None,
    include_past: bool = False,
    allow_outside_hours: bool = False,
) -> dict[str, Any]:
    result = c.availability.check(
        service_id,
        starts_at,
        exclude_appointment_id=exclude_appointment_id,
        include_past=include_past,
        allow_outside_hours=allow_outside_hours,
    )
    return {
        "available": result.available,
        "reason": result.reason.value if result.reason else None,
        "message": UNAVAILABILITY_MESSAGES[result.reason] if result.reason else "Horario disponible.",
    }


# ---------------------------------------------------------------- clientes
@router.get("/customers", response_model=PageOut, summary="Listado de clientes (búsqueda sin tildes, paginado)")
def list_customers(_: StaffUser, c: ContainerDep, filters: CustomerFiltersDep) -> PageOut:
    p = c.queries.customers(filters)
    return PageOut(items=p.items, total=p.total, page=p.page, page_size=p.page_size)


@router.get("/customers/export.csv", summary="Exportar TODOS los clientes que coinciden con los filtros")
def export_customers(user: StaffUser, c: ContainerDep, filters: CustomerFiltersDep) -> Response:
    content = c.exporter.customers(filters, ZoneInfo(c.settings.get().timezone))
    with c.uow_factory() as uow:
        uow.audit.add(actor_user_id=user.id, action="export.customers", entity="customer", entity_id=None, details={})
        uow.commit()
    return _csv(content, "clientes.csv")


@router.get("/customers/{customer_id}", summary="Ficha de cliente con historial")
def get_customer(customer_id: int, _: StaffUser, c: ContainerDep) -> dict[str, Any]:
    data = c.queries.customer_detail(customer_id)
    if data is None:
        raise NotFoundError("El cliente no existe.")
    return data


@router.put("/customers/{customer_id}", summary="Editar cliente")
def update_customer(customer_id: int, body: CustomerUpdateIn, user: StaffUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    c.customers.update(
        customer_id,
        first_name=body.first_name,
        last_name=body.last_name,
        phone=body.phone,
        email=body.email,
        admin_notes=body.admin_notes,
        actor_user_id=user.id,
    )
    return get_customer(customer_id, user, c)


# ------------------------------------------------------------------ cobros
@router.get("/payments", response_model=PageOut, summary="Registro de cobros")
def list_payments(
    _: StaffUser,
    c: ContainerDep,
    date_from: date | None = None,
    date_to: date | None = None,
    method: PaymentMethod | None = None,
    status: PaymentStatus | None = None,
    q: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=500),
) -> PageOut:
    p = c.queries.payments(PaymentFilters(date_from, date_to, method, status, q, page, page_size))
    return PageOut(items=p.items, total=p.total, page=p.page, page_size=p.page_size, totals=p.totals)


@router.get("/payments/export.csv", summary="Exportar cobros (respeta filtros)")
def export_payments(
    user: StaffUser,
    c: ContainerDep,
    date_from: date | None = None,
    date_to: date | None = None,
    method: PaymentMethod | None = None,
    status: PaymentStatus | None = None,
    q: str | None = Query(None, max_length=100),
) -> Response:
    content = c.exporter.payments(
        PaymentFilters(date_from, date_to, method, status, q), ZoneInfo(c.settings.get().timezone)
    )
    with c.uow_factory() as uow:
        uow.audit.add(actor_user_id=user.id, action="export.payments", entity="payment", entity_id=None, details={})
        uow.commit()
    return _csv(content, "cobros.csv")


@router.post("/appointments/{appointment_id}/payments", status_code=201, summary="Registrar cobro")
def create_payment(appointment_id: int, body: PaymentIn, user: StaffUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    c.payments.register(appointment_id, _payment_input(body), user.id)
    return _detail(c, appointment_id)


@router.put("/payments/{payment_id}", summary="Editar cobro")
def update_payment(payment_id: int, body: PaymentIn, user: StaffUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    payment = c.payments.update(payment_id, _payment_input(body), user.id)
    return _detail(c, payment.appointment_id)


@router.get("/audit-logs", response_model=PageOut, summary="Auditoría")
def audit_logs(
    user: StaffUser,
    c: ContainerDep,
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=200),
) -> PageOut:
    if user.role.value != "admin":
        raise HTTPException(403, "No tenés permisos para ver la auditoría.")
    p = c.queries.audit_logs(page, page_size)
    return PageOut(items=p.items, total=p.total, page=p.page, page_size=p.page_size)
