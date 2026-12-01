"""Horarios de atención, excepciones (feriados, días especiales) y bloqueos."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, time

from app.domain.availability import DaySchedule
from app.domain.time import LocalTimeWindow


@dataclass(slots=True)
class BusinessHours:
    id: int | None
    weekday: int  # 0 = lunes … 6 = domingo (ISO - 1)
    opens_at: time
    closes_at: time


@dataclass(slots=True)
class ScheduleException:
    """Día con horario distinto. `closed=True` → no se atiende (feriado, vacaciones)."""

    id: int | None
    day: date
    closed: bool
    opens_at: time | None = None
    closes_at: time | None = None
    reason: str | None = None


@dataclass(slots=True)
class BlockedSlot:
    id: int | None
    starts_at: datetime
    ends_at: datetime
    resource_id: int | None
    reason: str | None
    created_by: int | None = None


def resolve_day_schedule(
    day: date, weekly: Sequence[BusinessHours], exceptions: Sequence[ScheduleException]
) -> DaySchedule:
    day_exceptions = [e for e in exceptions if e.day == day]
    if any(e.closed for e in day_exceptions):
        return DaySchedule(day, ())
    special = [e for e in day_exceptions if e.opens_at and e.closes_at]
    if special:
        windows = tuple(
            sorted(
                (LocalTimeWindow(e.opens_at, e.closes_at) for e in special if e.opens_at and e.closes_at),
                key=lambda w: w.opens_at,
            )
        )
        return DaySchedule(day, windows)
    windows = tuple(
        sorted(
            (LocalTimeWindow(h.opens_at, h.closes_at) for h in weekly if h.weekday == day.weekday()),
            key=lambda w: w.opens_at,
        )
    )
    return DaySchedule(day, windows)


def windows_overlap(windows: Sequence[tuple[time, time]]) -> bool:
    ordered = sorted(windows)
    return any(ordered[i][1] > ordered[i + 1][0] for i in range(len(ordered) - 1))
