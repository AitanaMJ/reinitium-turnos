"""Casos de uso de reservas: crear (online/manual), reprogramar, cancelar, cambiar estado.

Garantía de no superposición: el caso de uso elige recursos libres, pero la escritura de
`appointment_allocations` está protegida por una restricción EXCLUDE USING gist. Si una
reserva concurrente gana la carrera, el repositorio lanza SlotUnavailableError y se prueba
con la siguiente combinación de recursos; si no queda ninguna, se informa al usuario.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.application.availability import load_planning, requirement_for
from app.application.payments import PaymentInput, record_payment
from app.application.ports import Clock, SecretTokenService, UnitOfWork, UnitOfWorkFactory
from app.domain.appointments import (
    Appointment,
    AppointmentSource,
    AppointmentStatus,
    StatusChange,
    generate_booking_code,
)
from app.domain.availability import UNAVAILABILITY_MESSAGES, check_start, occupied_range
from app.domain.catalog import Service
from app.domain.customers import Customer, normalize_phone
from app.domain.errors import (
    NotFoundError,
    PolicyViolationError,
    ServiceNotBookableError,
    SlotUnavailableError,
    TokenInvalidError,
    ValidationError,
)
from app.domain.settings import BusinessSettings, ConfirmationMode
from app.domain.time import TimeRange

MANAGEMENT_TOKEN_GRACE = timedelta(days=1)


@dataclass(frozen=True, slots=True)
class CustomerData:
    first_name: str
    last_name: str
    phone: str
    email: str | None = None


@dataclass(frozen=True, slots=True)
class OnlineBookingCommand:
    service_id: int
    starts_at: datetime
    customer: CustomerData
    notes: str | None
    accepted_policies: bool


@dataclass(frozen=True, slots=True)
class ManualBookingCommand:
    service_id: int
    starts_at: datetime
    customer_id: int | None
    customer: CustomerData | None
    notes: str | None
    internal_notes: str | None
    status: AppointmentStatus
    allow_outside_hours: bool
    actor_user_id: int
    payment: PaymentInput | None = None


# Estados con los que el panel puede dar de alta un turno. COMPLETED sirve para cargar sesiones
# que ya se realizaron (sólo si el turno ya terminó).
MANUAL_INITIAL_STATUSES = frozenset(
    {AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED}
)


@dataclass(frozen=True, slots=True)
class BookingResult:
    appointment: Appointment
    customer: Customer
    management_token: str
    settings: BusinessSettings


def upsert_customer(uow: UnitOfWork, data: CustomerData) -> Customer:
    """Evita duplicados usando el teléfono normalizado como identidad natural."""
    first = data.first_name.strip()
    last = data.last_name.strip()
    if not first or not last:
        raise ValidationError("Completá nombre y apellido.")
    phone = normalize_phone(data.phone)
    email = data.email.strip().lower() if data.email and data.email.strip() else None
    existing = uow.customers.get_by_phone(phone)
    if existing:
        changed = False
        if email and existing.email != email:
            existing.email = email
            changed = True
        if changed:
            uow.customers.update(existing)
        return existing
    return uow.customers.add(Customer(id=None, first_name=first, last_name=last, phone=phone, email=email))


def _unique_code(uow: UnitOfWork) -> str:
    for _ in range(10):
        code = generate_booking_code()
        if not uow.appointments.code_exists(code):
            return code
    raise RuntimeError("No se pudo generar un código de reserva único.")


def _allocate(
    uow: UnitOfWork,
    clock: Clock,
    appointment_id: int,
    service: Service,
    start: datetime,
    *,
    admin: bool,
    allow_outside_hours: bool = False,
    exclude_appointment_id: int | None = None,
    include_past: bool = False,
) -> tuple[int, ...]:
    """Valida el horario y ocupa recursos. Devuelve los recursos asignados."""
    settings = uow.settings.load()
    tz = ZoneInfo(settings.timezone)
    day = start.astimezone(tz).date()
    data = load_planning(
        uow,
        clock,
        day,
        day,
        exclude_appointment_id=exclude_appointment_id,
        admin=admin,
        include_past=include_past and admin,
    )
    req = requirement_for(service)
    # El panel valida el minuto exacto; las reservas online además deben coincidir con el
    # intervalo configurado. Misma función que la grilla: no hay lógica duplicada.
    check = check_start(start, data.schedules[day], req, data.ctx, on_grid=not admin, ignore_hours=allow_outside_hours)
    if check.reason is not None:
        raise SlotUnavailableError(UNAVAILABILITY_MESSAGES[check.reason])

    rng = occupied_range(start, req)
    for combo in check.combos:
        try:
            uow.appointments.allocate(appointment_id, combo, rng)
            return combo
        except SlotUnavailableError:
            continue  # otra reserva concurrente tomó ese recurso: probamos la siguiente combinación
    raise SlotUnavailableError()


def _issue_token(uow: UnitOfWork, tokens: SecretTokenService, appointment: Appointment) -> str:
    assert appointment.id is not None
    raw = tokens.generate()
    uow.tokens.add(appointment.id, tokens.digest(raw), appointment.ends_at + MANAGEMENT_TOKEN_GRACE)
    return raw


class CreateOnlineBooking:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock, tokens: SecretTokenService) -> None:
        self._uow_factory = uow_factory
        self._clock = clock
        self._tokens = tokens

    def execute(self, cmd: OnlineBookingCommand) -> BookingResult:
        if not cmd.accepted_policies:
            raise ValidationError("Para reservar tenés que aceptar las políticas de reserva.")
        if cmd.starts_at.tzinfo is None:
            raise ValidationError("El horario debe incluir zona horaria.")
        with self._uow_factory() as uow:
            service = uow.services.get(cmd.service_id)
            if service is None:
                raise NotFoundError("El servicio no existe.")
            if not service.is_bookable_online:
                raise ServiceNotBookableError("Este servicio todavía no está disponible para reservar online.")
            settings = uow.settings.load()
            customer = upsert_customer(uow, cmd.customer)
            assert customer.id is not None and service.duration_minutes

            status = (
                AppointmentStatus.CONFIRMED
                if settings.confirmation_mode is ConfirmationMode.AUTOMATIC
                else AppointmentStatus.PENDING
            )
            appointment = uow.appointments.add(
                Appointment(
                    id=None,
                    code=_unique_code(uow),
                    customer_id=customer.id,
                    service_id=service.id or 0,
                    starts_at=cmd.starts_at,
                    ends_at=cmd.starts_at + timedelta(minutes=service.duration_minutes),
                    buffer_minutes=service.buffer_minutes,
                    status=status,
                    source=AppointmentSource.ONLINE,
                    service_name_snapshot=service.name,
                    duration_minutes_snapshot=service.duration_minutes,
                    price_snapshot=service.price,
                    customer_notes=(cmd.notes or "").strip() or None,
                )
            )
            assert appointment.id is not None
            appointment.resource_ids = list(
                _allocate(uow, self._clock, appointment.id, service, cmd.starts_at, admin=False)
            )
            uow.appointments.add_status_change(
                StatusChange(appointment.id, None, status, self._clock.now(), None, "online", "Reserva online")
            )
            token = _issue_token(uow, self._tokens, appointment)
            uow.commit()
            return BookingResult(appointment, customer, token, settings)


class CreateManualAppointment:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock, tokens: SecretTokenService) -> None:
        self._uow_factory = uow_factory
        self._clock = clock
        self._tokens = tokens

    def execute(self, cmd: ManualBookingCommand) -> BookingResult:
        if cmd.status not in MANUAL_INITIAL_STATUSES:
            raise ValidationError("Un turno nuevo sólo puede crearse como pendiente, confirmado o completado.")
        if cmd.starts_at.tzinfo is None:
            raise ValidationError("El horario debe incluir zona horaria.")
        now = self._clock.now()
        realized = cmd.status is AppointmentStatus.COMPLETED
        with self._uow_factory() as uow:
            service = uow.services.get(cmd.service_id)
            if service is None:
                raise NotFoundError("El servicio no existe.")
            if not service.is_bookable_by_admin:
                raise ServiceNotBookableError("El servicio está inactivo o no tiene duración configurada.")
            if cmd.customer_id is not None:
                customer = uow.customers.get(cmd.customer_id)
                if customer is None:
                    raise NotFoundError("El cliente no existe.")
            elif cmd.customer is not None:
                customer = upsert_customer(uow, cmd.customer)
            else:
                raise ValidationError("Indicá un cliente.")
            assert customer.id is not None and service.duration_minutes
            ends_at = cmd.starts_at + timedelta(minutes=service.duration_minutes)
            if realized and ends_at > now:
                raise ValidationError(
                    "Sólo podés registrar como completado un turno que ya terminó. Elegí una fecha u hora anterior."
                )
            appointment = uow.appointments.add(
                Appointment(
                    id=None,
                    code=_unique_code(uow),
                    customer_id=customer.id,
                    service_id=service.id or 0,
                    starts_at=cmd.starts_at,
                    ends_at=ends_at,
                    buffer_minutes=service.buffer_minutes,
                    status=cmd.status,
                    source=AppointmentSource.ADMIN,
                    service_name_snapshot=service.name,
                    duration_minutes_snapshot=service.duration_minutes,
                    price_snapshot=service.price,
                    customer_notes=(cmd.notes or "").strip() or None,
                    internal_notes=(cmd.internal_notes or "").strip() or None,
                )
            )
            assert appointment.id is not None
            appointment.resource_ids = list(
                _allocate(
                    uow,
                    self._clock,
                    appointment.id,
                    service,
                    cmd.starts_at,
                    admin=True,
                    allow_outside_hours=cmd.allow_outside_hours,
                    include_past=realized,
                )
            )
            note = "Sesión realizada (carga posterior)" if realized else "Turno manual"
            uow.appointments.add_status_change(
                StatusChange(appointment.id, None, cmd.status, now, cmd.actor_user_id, "admin", note)
            )
            uow.audit.add(
                actor_user_id=cmd.actor_user_id,
                action="appointment.create",
                entity="appointment",
                entity_id=str(appointment.id),
                details={
                    "code": appointment.code,
                    "service_id": service.id,
                    "status": cmd.status.value,
                    "past": cmd.starts_at < now,
                },
            )
            if cmd.payment is not None:
                # Mismo commit que el turno: si el cobro es inválido no queda un turno a medias.
                record_payment(
                    uow,
                    self._clock,
                    appointment.id,
                    cmd.payment,
                    cmd.actor_user_id,
                    default_paid_at=min(now, ends_at),
                )
            token = _issue_token(uow, self._tokens, appointment)
            uow.commit()
            return BookingResult(appointment, customer, token, uow.settings.load())


@dataclass(frozen=True, slots=True)
class Actor:
    """Quién ejecuta la acción: un administrador (user_id) o el cliente vía enlace (user_id=None)."""

    user_id: int | None

    @property
    def is_customer(self) -> bool:
        return self.user_id is None

    @property
    def source(self) -> str:
        return "customer" if self.is_customer else "admin"


def _enforce_customer_policy(settings: BusinessSettings, appointment: Appointment, now: datetime) -> None:
    limit = appointment.starts_at - timedelta(hours=settings.cancellation_min_hours)
    if now > limit:
        raise PolicyViolationError(
            f"Los cambios online se permiten hasta {settings.cancellation_min_hours} horas antes del turno. "
            "Escribinos por WhatsApp y lo resolvemos."
        )


class RescheduleAppointment:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow_factory = uow_factory
        self._clock = clock

    def execute(
        self, appointment_id: int, new_start: datetime, actor: Actor, *, allow_outside_hours: bool = False
    ) -> Appointment:
        now = self._clock.now()
        with self._uow_factory() as uow:
            appointment = uow.appointments.get(appointment_id, for_update=True)
            if appointment is None:
                raise NotFoundError("El turno no existe.")
            if not appointment.can_be_rescheduled:
                raise PolicyViolationError("Este turno ya no se puede reprogramar.")
            settings = uow.settings.load()
            if actor.is_customer:
                _enforce_customer_policy(settings, appointment, now)
                allow_outside_hours = False
            service = uow.services.get(appointment.service_id)
            if service is None:
                raise NotFoundError("El servicio no existe.")
            if actor.is_customer and not service.is_bookable_online:
                raise ServiceNotBookableError("Este servicio no admite cambios online. Escribinos por WhatsApp.")
            if new_start < now:
                # Nadie (ni el panel con horario excepcional) reprograma hacia el pasado.
                raise ValidationError("No se puede reprogramar a una fecha u hora que ya pasó.")

            old_start = appointment.starts_at
            uow.appointments.release(appointment_id)
            duration = appointment.duration_minutes_snapshot
            # Se respeta la duración contratada (snapshot), no la actual del servicio.
            service.duration_minutes = duration
            service.buffer_minutes = appointment.buffer_minutes
            appointment.resource_ids = list(
                _allocate(
                    uow,
                    self._clock,
                    appointment_id,
                    service,
                    new_start,
                    admin=not actor.is_customer,
                    allow_outside_hours=allow_outside_hours,
                    exclude_appointment_id=appointment_id,
                )
            )
            appointment.starts_at = new_start
            appointment.ends_at = new_start + timedelta(minutes=duration)
            uow.appointments.update(appointment)
            tz = ZoneInfo(settings.timezone)
            note = (
                f"Reprogramado de {old_start.astimezone(tz):%d/%m/%Y %H:%M} a {new_start.astimezone(tz):%d/%m/%Y %H:%M}"
            )
            uow.appointments.add_status_change(
                StatusChange(
                    appointment_id, appointment.status, appointment.status, now, actor.user_id, actor.source, note
                )
            )
            if not actor.is_customer:
                uow.audit.add(
                    actor_user_id=actor.user_id,
                    action="appointment.reschedule",
                    entity="appointment",
                    entity_id=str(appointment_id),
                    details={"from": old_start.isoformat(), "to": new_start.isoformat()},
                )
            uow.commit()
            return appointment


class ChangeAppointmentStatus:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow_factory = uow_factory
        self._clock = clock

    def execute(
        self, appointment_id: int, target: AppointmentStatus, actor: Actor, *, note: str | None = None
    ) -> Appointment:
        now = self._clock.now()
        with self._uow_factory() as uow:
            appointment = uow.appointments.get(appointment_id, for_update=True)
            if appointment is None:
                raise NotFoundError("El turno no existe.")
            if actor.is_customer:
                if target is not AppointmentStatus.CANCELLED:
                    raise PolicyViolationError("Sólo podés cancelar el turno desde este enlace.")
                _enforce_customer_policy(uow.settings.load(), appointment, now)
            previous = appointment.transition_to(target, at=now, reason=note)
            if target is AppointmentStatus.CANCELLED:
                uow.appointments.release(appointment_id)
            uow.appointments.update(appointment)
            uow.appointments.add_status_change(
                StatusChange(appointment_id, previous, target, now, actor.user_id, actor.source, note)
            )
            if not actor.is_customer:
                uow.audit.add(
                    actor_user_id=actor.user_id,
                    action="appointment.status",
                    entity="appointment",
                    entity_id=str(appointment_id),
                    details={"from": previous.value, "to": target.value},
                )
            uow.commit()
            return appointment


class UpdateInternalNotes:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    def execute(self, appointment_id: int, notes: str | None, actor_user_id: int) -> None:
        with self._uow_factory() as uow:
            appointment = uow.appointments.get(appointment_id, for_update=True)
            if appointment is None:
                raise NotFoundError("El turno no existe.")
            appointment.internal_notes = (notes or "").strip() or None
            uow.appointments.update(appointment)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="appointment.notes",
                entity="appointment",
                entity_id=str(appointment_id),
                details={},
            )
            uow.commit()


class ManagementLinks:
    """Resolución, emisión y revocación de enlaces de gestión sin login."""

    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock, tokens: SecretTokenService) -> None:
        self._uow_factory = uow_factory
        self._clock = clock
        self._tokens = tokens

    def resolve(self, raw_token: str) -> int:
        if not raw_token or len(raw_token) > 200:
            raise TokenInvalidError()
        with self._uow_factory() as uow:
            appointment_id = uow.tokens.find_active(self._tokens.digest(raw_token), self._clock.now())
        if appointment_id is None:
            raise TokenInvalidError()
        return appointment_id

    def regenerate(self, appointment_id: int, actor_user_id: int) -> str:
        """Revoca los enlaces anteriores y emite uno nuevo (p. ej. si el cliente lo compartió por error)."""
        with self._uow_factory() as uow:
            appointment = uow.appointments.get(appointment_id)
            if appointment is None:
                raise NotFoundError("El turno no existe.")
            uow.tokens.revoke_all(appointment_id, self._clock.now())
            token = _issue_token(uow, self._tokens, appointment)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="appointment.token_regenerated",
                entity="appointment",
                entity_id=str(appointment_id),
                details={},
            )
            uow.commit()
            return token

    def revoke(self, appointment_id: int, actor_user_id: int) -> None:
        with self._uow_factory() as uow:
            uow.tokens.revoke_all(appointment_id, self._clock.now())
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="appointment.token_revoked",
                entity="appointment",
                entity_id=str(appointment_id),
                details={},
            )
            uow.commit()


__all__ = [
    "Actor",
    "BookingResult",
    "ChangeAppointmentStatus",
    "CreateManualAppointment",
    "CreateOnlineBooking",
    "CustomerData",
    "ManagementLinks",
    "ManualBookingCommand",
    "OnlineBookingCommand",
    "RescheduleAppointment",
    "TimeRange",
    "UpdateInternalNotes",
]
