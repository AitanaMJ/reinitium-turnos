"""Motor de disponibilidad.

Función pura: recibe la configuración de agenda y la ocupación existente y devuelve los
horarios en los que un servicio puede comenzar, junto con los recursos que se asignarían.
No conoce la base de datos: la capa de aplicación arma el `AvailabilityContext`.

La garantía final contra turnos superpuestos NO depende de este cálculo sino de la
restricción EXCLUDE USING gist en PostgreSQL; este motor sólo evita ofrecer horarios
que ya se sabe que están ocupados.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from enum import StrEnum
from zoneinfo import ZoneInfo

from app.domain.catalog import Resource, ResourceKind
from app.domain.time import LocalTimeWindow, TimeRange


@dataclass(frozen=True, slots=True)
class BookingRules:
    slot_interval_minutes: int = 30
    min_notice_minutes: int = 120
    max_days_ahead: int = 60


@dataclass(frozen=True, slots=True)
class DaySchedule:
    """Franjas de atención efectivas de un día (ya resueltas feriados/excepciones).

    Los descansos son los huecos entre franjas: 09:00–13:00 y 16:00–20:00 implican un descanso
    de 13:00 a 16:00.
    """

    day: date
    windows: tuple[LocalTimeWindow, ...]


@dataclass(frozen=True, slots=True)
class Block:
    """Bloqueo manual. `resource_id=None` bloquea todo el establecimiento."""

    range: TimeRange
    resource_id: int | None = None


@dataclass(frozen=True, slots=True)
class Occupation:
    resource_id: int
    range: TimeRange


@dataclass(frozen=True, slots=True)
class ServiceRequirement:
    duration_minutes: int
    buffer_minutes: int
    requires_professional: bool
    candidate_resource_ids: tuple[int, ...] = ()


@dataclass(slots=True)
class AvailabilityContext:
    tz: ZoneInfo
    now: datetime
    rules: BookingRules
    resources: Sequence[Resource]
    occupations: Sequence[Occupation] = field(default_factory=list)
    blocks: Sequence[Block] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class Slot:
    starts_at: datetime
    ends_at: datetime
    resource_ids: tuple[int, ...]


def booking_window(ctx: AvailabilityContext) -> tuple[datetime, datetime]:
    earliest = ctx.now + timedelta(minutes=ctx.rules.min_notice_minutes)
    last_day = ctx.now.astimezone(ctx.tz).date() + timedelta(days=ctx.rules.max_days_ahead)
    latest = datetime.combine(last_day + timedelta(days=1), datetime.min.time(), tzinfo=ctx.tz)
    return earliest, latest


def occupied_range(start: datetime, req: ServiceRequirement) -> TimeRange:
    """Rango que el turno ocupa en los recursos: sesión + tiempo de preparación."""
    return TimeRange(start, start + timedelta(minutes=req.duration_minutes + req.buffer_minutes))


def _is_free(resource_id: int, rng: TimeRange, occupations: Iterable[Occupation], blocks: Iterable[Block]) -> bool:
    for occ in occupations:
        if occ.resource_id == resource_id and occ.range.overlaps(rng):
            return False
    return all(not (blk.resource_id == resource_id and blk.range.overlaps(rng)) for blk in blocks)


def pick_resources(
    rng: TimeRange,
    req: ServiceRequirement,
    resources: Sequence[Resource],
    occupations: Sequence[Occupation],
    blocks: Sequence[Block],
    *,
    exclude_ranges_of: Iterable[int] = (),
) -> list[tuple[int, ...]]:
    """Devuelve combinaciones de recursos libres para el rango, en orden de preferencia.

    Se devuelven varias para que el caso de uso pueda reintentar con otra combinación si la
    base de datos rechaza la primera por una reserva concurrente.
    """
    active = [r for r in resources if r.active and r.id is not None]
    professionals = [r.id for r in active if r.kind is ResourceKind.PROFESSIONAL]
    active_ids = {r.id for r in active}
    candidates = [rid for rid in req.candidate_resource_ids if rid in active_ids]

    ignore = set(exclude_ranges_of)
    occ = [o for o in occupations if o.resource_id not in ignore] if ignore else list(occupations)

    pro_options: list[int | None]
    if req.requires_professional:
        pro_options = [pid for pid in professionals if pid is not None and _is_free(pid, rng, occ, blocks)]
        if not pro_options:
            return []
    else:
        pro_options = [None]

    if req.candidate_resource_ids:
        equip_options: list[int | None] = [
            rid for rid in candidates if rid not in professionals and _is_free(rid, rng, occ, blocks)
        ]
        if not equip_options:
            return []
    else:
        equip_options = [None]

    combos: list[tuple[int, ...]] = []
    for pro in pro_options:
        for eq in equip_options:
            combo = tuple(x for x in (pro, eq) if x is not None)
            if combo:
                combos.append(combo)
    return combos


class Unavailability(StrEnum):
    """Por qué un inicio exacto no se puede reservar."""

    INVALID_SERVICE = "invalid_service"
    TOO_SOON = "too_soon"
    TOO_FAR = "too_far"
    OUTSIDE_HOURS = "outside_hours"
    OFF_GRID = "off_grid"
    BLOCKED = "blocked"
    NO_CAPACITY = "no_capacity"


UNAVAILABILITY_MESSAGES: dict[Unavailability, str] = {
    Unavailability.INVALID_SERVICE: "Este servicio no tiene duración o recursos para calcular la agenda.",
    Unavailability.TOO_SOON: "Ese horario ya pasó o no cumple la anticipación mínima.",
    Unavailability.TOO_FAR: "Ese horario está fuera del período habilitado para reservar.",
    Unavailability.OUTSIDE_HOURS: "Fuera del horario de atención: la sesión completa tiene que entrar en una franja.",
    Unavailability.OFF_GRID: "Ese horario no se ofrece para reservar online.",
    Unavailability.BLOCKED: "Ese horario está bloqueado en la agenda.",
    Unavailability.NO_CAPACITY: "Se superpone con otro turno: no hay capacidad libre en ese horario.",
}


@dataclass(frozen=True, slots=True)
class StartCheck:
    """Resultado de validar un inicio: `reason=None` significa disponible."""

    reason: Unavailability | None
    combos: tuple[tuple[int, ...], ...] = ()

    @property
    def available(self) -> bool:
        return self.reason is None


def check_start(
    start: datetime,
    day_schedule: DaySchedule,
    req: ServiceRequirement,
    ctx: AvailabilityContext,
    *,
    on_grid: bool = False,
    ignore_hours: bool = False,
) -> StartCheck:
    """Valida un inicio EXACTO (cualquier minuto). Única fuente de verdad de la disponibilidad.

    - Anticipación/fecha actual y período máximo (`booking_window`).
    - La sesión completa (duración) debe entrar en una franja de atención: los descansos y
      feriados ya vienen resueltos en `day_schedule`.
    - `on_grid`: además debe coincidir con el intervalo configurado desde el inicio de la franja
      (reservas online y horarios sugeridos). El panel valida minutos exactos sin grilla.
    - Bloqueos generales y capacidad real: sesión + preparación con recursos libres.
    - `ignore_hours` (horario excepcional del panel): omite franjas, grilla, anticipación y
      bloqueos generales, pero NUNCA la superposición ni la capacidad.
    """
    if req.duration_minutes <= 0 or (req.requires_professional is False and not req.candidate_resource_ids):
        # Sin profesional ni recurso no hay nada que limite la capacidad: no se agenda.
        return StartCheck(Unavailability.INVALID_SERVICE)
    session = TimeRange(start, start + timedelta(minutes=req.duration_minutes))
    if not ignore_hours:
        earliest, latest = booking_window(ctx)
        if start < earliest:
            return StartCheck(Unavailability.TOO_SOON)
        if session.end > latest:
            return StartCheck(Unavailability.TOO_FAR)
        window = next(
            (
                rng
                for rng in (w.on(day_schedule.day, ctx.tz) for w in day_schedule.windows)
                if rng.start <= session.start and session.end <= rng.end
            ),
            None,
        )
        if window is None:
            return StartCheck(Unavailability.OUTSIDE_HOURS)
        if on_grid and (start - window.start) % timedelta(minutes=ctx.rules.slot_interval_minutes):
            return StartCheck(Unavailability.OFF_GRID)
        if any(b.resource_id is None and b.range.overlaps(session) for b in ctx.blocks):
            return StartCheck(Unavailability.BLOCKED)
    combos = pick_resources(occupied_range(start, req), req, ctx.resources, ctx.occupations, ctx.blocks)
    if not combos:
        return StartCheck(Unavailability.NO_CAPACITY)
    return StartCheck(None, tuple(combos))


def compute_slots(day_schedule: DaySchedule, req: ServiceRequirement, ctx: AvailabilityContext) -> list[Slot]:
    """Horarios ofrecidos: los inicios de la grilla configurada que `check_start` acepta."""
    if req.duration_minutes <= 0:
        return []
    step = timedelta(minutes=ctx.rules.slot_interval_minutes)
    session = timedelta(minutes=req.duration_minutes)
    slots: list[Slot] = []
    for window in day_schedule.windows:
        open_range = window.on(day_schedule.day, ctx.tz)
        start = open_range.start
        while start + session <= open_range.end:
            result = check_start(start, day_schedule, req, ctx, on_grid=True)
            if result.available:
                slots.append(Slot(start, start + session, result.combos[0]))
            start += step
    return slots


def is_start_offered(
    start: datetime, day_schedule: DaySchedule, req: ServiceRequirement, ctx: AvailabilityContext
) -> bool:
    return check_start(start, day_schedule, req, ctx, on_grid=True).available
