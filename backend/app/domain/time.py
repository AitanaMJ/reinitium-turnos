"""Value objects temporales.

Todas las fechas/horas que circulan dentro del dominio son `datetime` con zona horaria
(aware). Se persisten en UTC y se convierten a la zona del negocio sólo al presentar
o al interpretar la agenda (horarios de atención expresados en hora local).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.domain.errors import ValidationError


@dataclass(frozen=True, slots=True)
class TimeRange:
    """Intervalo semiabierto [start, end)."""

    start: datetime
    end: datetime

    def __post_init__(self) -> None:
        if self.start.tzinfo is None or self.end.tzinfo is None:
            raise ValidationError("Las fechas deben incluir zona horaria.")
        if self.end <= self.start:
            raise ValidationError("El fin debe ser posterior al inicio.")

    def overlaps(self, other: TimeRange) -> bool:
        return self.start < other.end and other.start < self.end

    def contains(self, other: TimeRange) -> bool:
        return self.start <= other.start and other.end <= self.end

    @property
    def duration(self) -> timedelta:
        return self.end - self.start


@dataclass(frozen=True, slots=True)
class LocalTimeWindow:
    """Franja horaria local (p. ej. 09:00–13:00) sin fecha."""

    opens_at: time
    closes_at: time

    def __post_init__(self) -> None:
        if self.closes_at <= self.opens_at:
            raise ValidationError("El horario de cierre debe ser posterior al de apertura.")

    def on(self, day: date, tz: ZoneInfo) -> TimeRange:
        return TimeRange(
            datetime.combine(day, self.opens_at, tzinfo=tz),
            datetime.combine(day, self.closes_at, tzinfo=tz),
        )
