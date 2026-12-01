"""Caso de uso: consultar disponibilidad.

Arma el contexto (horarios, excepciones, bloqueos, ocupación) desde los repositorios y delega
el cálculo al motor puro del dominio.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.application.ports import Clock, UnitOfWork, UnitOfWorkFactory
from app.domain.availability import (
    AvailabilityContext,
    Block,
    BookingRules,
    DaySchedule,
    ServiceRequirement,
    Slot,
    StartCheck,
    booking_window,
    check_start,
    compute_slots,
)
from app.domain.catalog import Service
from app.domain.errors import NotFoundError, ServiceNotBookableError
from app.domain.scheduling import resolve_day_schedule
from app.domain.time import TimeRange

ADMIN_RULES_MAX_DAYS = 365


def requirement_for(service: Service) -> ServiceRequirement:
    return ServiceRequirement(
        duration_minutes=service.duration_minutes or 0,
        buffer_minutes=service.buffer_minutes,
        requires_professional=service.requires_professional,
        candidate_resource_ids=tuple(service.resource_ids),
    )


def day_bounds(day: date, tz: ZoneInfo) -> TimeRange:
    start = datetime.combine(day, time.min, tzinfo=tz)
    return TimeRange(start, start + timedelta(days=1))


@dataclass(frozen=True, slots=True)
class PlanningData:
    tz: ZoneInfo
    schedules: dict[date, DaySchedule]
    ctx: AvailabilityContext


def load_planning(
    uow: UnitOfWork,
    clock: Clock,
    first_day: date,
    last_day: date,
    *,
    exclude_appointment_id: int | None = None,
    admin: bool = False,
    include_past: bool = False,
) -> PlanningData:
    """Carga todo lo necesario para calcular disponibilidad en [first_day, last_day].

    `include_past` (sólo panel) toma como referencia el inicio de `first_day` en lugar de "ahora",
    para poder registrar sesiones ya realizadas. La ocupación y los bloqueos se respetan igual.
    """
    if include_past and not admin:
        raise ValueError("Sólo el panel puede consultar horarios pasados.")
    settings = uow.settings.load()
    tz = ZoneInfo(settings.timezone)
    rules = settings.booking_rules
    if admin:
        rules = BookingRules(rules.slot_interval_minutes, 0, ADMIN_RULES_MAX_DAYS)

    weekly = uow.schedule.business_hours()
    exceptions = uow.schedule.exceptions_between(first_day, last_day)
    window = TimeRange(
        datetime.combine(first_day, time.min, tzinfo=tz) - timedelta(days=1),
        datetime.combine(last_day, time.min, tzinfo=tz) + timedelta(days=2),
    )
    occupations = uow.appointments.occupations(window, exclude_appointment_id=exclude_appointment_id)
    blocks = [Block(TimeRange(b.starts_at, b.ends_at), b.resource_id) for b in uow.schedule.blocks_between(window)]
    resources = uow.resources.list(active_only=True)

    schedules: dict[date, DaySchedule] = {}
    day = first_day
    while day <= last_day:
        schedules[day] = resolve_day_schedule(day, weekly, exceptions)
        day += timedelta(days=1)

    now = clock.now()
    if include_past:
        now = min(now, datetime.combine(first_day, time.min, tzinfo=tz))
    ctx = AvailabilityContext(tz=tz, now=now, rules=rules, resources=resources, occupations=occupations, blocks=blocks)
    return PlanningData(tz, schedules, ctx)


@dataclass(frozen=True, slots=True)
class DayAvailability:
    day: date
    slots: list[Slot]


class AvailabilityQuery:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow_factory = uow_factory
        self._clock = clock

    def _service(self, uow: UnitOfWork, service_id: int, admin: bool) -> Service:
        service = uow.services.get(service_id)
        if service is None:
            raise NotFoundError("El servicio no existe.")
        bookable = service.is_bookable_by_admin if admin else service.is_bookable_online
        if not bookable:
            raise ServiceNotBookableError("Este servicio todavía no está disponible para reservar online.")
        return service

    def slots_for_day(
        self,
        service_id: int,
        day: date,
        *,
        exclude_appointment_id: int | None = None,
        admin: bool = False,
        include_past: bool = False,
    ) -> list[Slot]:
        with self._uow_factory() as uow:
            service = self._service(uow, service_id, admin)
            data = load_planning(
                uow,
                self._clock,
                day,
                day,
                exclude_appointment_id=exclude_appointment_id,
                admin=admin,
                include_past=include_past and admin,
            )
            return compute_slots(data.schedules[day], requirement_for(service), data.ctx)

    def check(
        self,
        service_id: int,
        start: datetime,
        *,
        exclude_appointment_id: int | None = None,
        include_past: bool = False,
        allow_outside_hours: bool = False,
    ) -> StartCheck:
        """Disponibilidad de un inicio exacto para el panel (indicador previo; se revalida al guardar)."""
        with self._uow_factory() as uow:
            service = self._service(uow, service_id, admin=True)
            tz = ZoneInfo(uow.settings.load().timezone)
            day = start.astimezone(tz).date()
            data = load_planning(
                uow,
                self._clock,
                day,
                day,
                exclude_appointment_id=exclude_appointment_id,
                admin=True,
                include_past=include_past,
            )
            return check_start(
                start, data.schedules[day], requirement_for(service), data.ctx, ignore_hours=allow_outside_hours
            )

    def available_days(
        self, service_id: int, start: date, end: date, *, exclude_appointment_id: int | None = None
    ) -> list[date]:
        """Días con al menos un horario libre (para pintar el calendario)."""
        with self._uow_factory() as uow:
            service = self._service(uow, service_id, admin=False)
            settings = uow.settings.load()
            tz = ZoneInfo(settings.timezone)
            today = self._clock.now().astimezone(tz).date()
            _, latest = booking_window(
                AvailabilityContext(tz=tz, now=self._clock.now(), rules=settings.booking_rules, resources=[])
            )
            first = max(start, today)
            last = min(end, latest.date() - timedelta(days=1))
            if last < first:
                return []
            data = load_planning(uow, self._clock, first, last, exclude_appointment_id=exclude_appointment_id)
            req = requirement_for(service)
            return [d for d, sched in data.schedules.items() if sched.windows and compute_slots(sched, req, data.ctx)]
