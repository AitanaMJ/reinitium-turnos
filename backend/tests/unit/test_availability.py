from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.domain.availability import (
    AvailabilityContext,
    Block,
    BookingRules,
    DaySchedule,
    Occupation,
    ServiceRequirement,
    Unavailability,
    check_start,
    compute_slots,
)
from app.domain.catalog import Resource, ResourceKind
from app.domain.scheduling import BusinessHours, ScheduleException, resolve_day_schedule
from app.domain.time import LocalTimeWindow, TimeRange

TZ = ZoneInfo("America/Argentina/Tucuman")
DAY = date(2030, 3, 4)  # lunes
PRO = Resource(1, "Profesional", ResourceKind.PROFESSIONAL)
PRO2 = Resource(2, "Profesional 2", ResourceKind.PROFESSIONAL)
BOOTS1 = Resource(10, "Botas 1", ResourceKind.EQUIPMENT)
BOOTS2 = Resource(11, "Botas 2", ResourceKind.EQUIPMENT)


def at(h: int, m: int = 0, day: date = DAY) -> datetime:
    return datetime.combine(day, time(h, m), tzinfo=TZ)


def schedule(*windows: tuple[int, int]) -> DaySchedule:
    return DaySchedule(DAY, tuple(LocalTimeWindow(time(o), time(c)) for o, c in windows))


def ctx(**kw) -> AvailabilityContext:  # type: ignore[no-untyped-def]
    base = {
        "tz": TZ,
        "now": at(6),
        "rules": BookingRules(30, 60, 60),
        "resources": [PRO],
        "occupations": [],
        "blocks": [],
    }
    base.update(kw)
    return AvailabilityContext(**base)


REQ60 = ServiceRequirement(60, 0, True)


def labels(slots) -> list[str]:  # type: ignore[no-untyped-def]
    return [s.starts_at.strftime("%H:%M") for s in slots]


def test_slots_respect_service_duration_and_closing_time() -> None:
    slots = compute_slots(schedule((9, 12)), REQ60, ctx())
    assert labels(slots) == ["09:00", "09:30", "10:00", "10:30", "11:00"]


def test_breaks_are_gaps_between_windows() -> None:
    slots = compute_slots(schedule((9, 11), (14, 16)), REQ60, ctx())
    assert labels(slots) == ["09:00", "09:30", "10:00", "14:00", "14:30", "15:00"]
    assert "12:00" not in labels(slots)


def test_occupied_slots_are_excluded_including_buffer() -> None:
    occ = [Occupation(1, TimeRange(at(10), at(11, 15)))]  # turno 10–11 + 15 min preparación
    slots = compute_slots(schedule((9, 13)), REQ60, ctx(occupations=occ))
    assert labels(slots) == ["09:00", "11:30", "12:00"]


def test_service_buffer_blocks_following_slot() -> None:
    req = ServiceRequirement(60, 30, True)  # 60 min + 30 min preparación
    occ = [Occupation(1, TimeRange(at(11), at(12)))]
    slots = compute_slots(schedule((9, 13)), req, ctx(occupations=occ))
    # 09:30 terminaría 10:30 + 30 min preparación = 11:00 → libre. 10:00 + prep chocaría.
    assert "09:30" in labels(slots)
    assert "10:00" not in labels(slots)


def test_past_and_min_notice_are_blocked() -> None:
    slots = compute_slots(schedule((9, 13)), REQ60, ctx(now=at(9, 10)))  # +60 min aviso → desde 10:10
    assert labels(slots) == ["10:30", "11:00", "11:30", "12:00"]


def test_max_days_ahead() -> None:
    far = DAY + timedelta(days=61)
    sched = DaySchedule(far, (LocalTimeWindow(time(9), time(12)),))
    assert compute_slots(sched, REQ60, ctx()) == []


def test_global_block_removes_slots() -> None:
    blocks = [Block(TimeRange(at(10), at(11)), None)]
    slots = compute_slots(schedule((9, 12)), REQ60, ctx(blocks=blocks))
    assert labels(slots) == ["09:00", "11:00"]


def test_resource_block_only_affects_that_resource() -> None:
    blocks = [Block(TimeRange(at(9), at(12)), 1)]
    slots = compute_slots(schedule((9, 12)), REQ60, ctx(resources=[PRO, PRO2], blocks=blocks))
    assert len(slots) == 5 and all(s.resource_ids == (2,) for s in slots)


def test_capacity_with_multiple_equipment_units() -> None:
    req = ServiceRequirement(30, 0, False, (10, 11))
    occ = [Occupation(10, TimeRange(at(9), at(9, 30)))]
    slots = compute_slots(schedule((9, 10)), req, ctx(resources=[PRO, BOOTS1, BOOTS2], occupations=occ))
    assert slots[0].starts_at == at(9) and slots[0].resource_ids == (11,)
    occ.append(Occupation(11, TimeRange(at(9), at(9, 30))))
    slots = compute_slots(schedule((9, 10)), req, ctx(resources=[PRO, BOOTS1, BOOTS2], occupations=occ))
    assert labels(slots) == ["09:30"]


def test_two_professionals_allow_parallel_appointments() -> None:
    occ = [Occupation(1, TimeRange(at(9), at(10)))]
    slots = compute_slots(schedule((9, 10)), REQ60, ctx(resources=[PRO, PRO2], occupations=occ))
    assert slots[0].resource_ids == (2,)


def test_inactive_resources_are_ignored() -> None:
    inactive = Resource(1, "Profesional", ResourceKind.PROFESSIONAL, active=False)
    assert compute_slots(schedule((9, 12)), REQ60, ctx(resources=[inactive])) == []


def test_zero_duration_returns_nothing() -> None:
    assert compute_slots(schedule((9, 12)), ServiceRequirement(0, 0, True), ctx()) == []


def test_resolve_day_schedule_with_holiday_and_special_hours() -> None:
    weekly = [BusinessHours(None, 0, time(9), time(13)), BusinessHours(None, 0, time(16), time(20))]
    assert len(resolve_day_schedule(DAY, weekly, []).windows) == 2
    holiday = ScheduleException(None, DAY, True)
    assert resolve_day_schedule(DAY, weekly, [holiday]).windows == ()
    special = ScheduleException(None, DAY, False, time(10), time(12))
    assert resolve_day_schedule(DAY, weekly, [special]).windows == (LocalTimeWindow(time(10), time(12)),)
    assert resolve_day_schedule(DAY + timedelta(days=1), weekly, []).windows == ()


def test_time_range_requires_timezone() -> None:
    from app.domain.errors import ValidationError

    with pytest.raises(ValidationError):
        TimeRange(datetime(2030, 1, 1, 9), datetime(2030, 1, 1, 10))


# ------------------------------------------------------------ inicio exacto (check_start)
def test_exact_minute_is_valid_off_grid_but_not_online() -> None:
    sched = schedule((9, 13))
    assert check_start(at(10, 5), sched, REQ60, ctx()).available
    assert check_start(at(10, 23), sched, REQ60, ctx()).available
    assert check_start(at(10, 5), sched, REQ60, ctx(), on_grid=True).reason is Unavailability.OFF_GRID
    assert check_start(at(10, 30), sched, REQ60, ctx(), on_grid=True).available


@pytest.mark.parametrize(
    ("start", "reason"),
    [
        (at(12, 1), Unavailability.OUTSIDE_HOURS),  # la sesión termina 13:01
        (at(8, 59), Unavailability.OUTSIDE_HOURS),
        (at(6, 30), Unavailability.TOO_SOON),  # "ahora" 06:00 + 60 min de aviso
        (at(10, 50), Unavailability.NO_CAPACITY),  # pisa el turno 11:00–12:00
        (at(9, 40), Unavailability.BLOCKED),
    ],
)
def test_exact_minute_rejections(start: datetime, reason: Unavailability) -> None:
    occ = [Occupation(1, TimeRange(at(11), at(12)))]
    blocks = [Block(TimeRange(at(10), at(10, 15)))]
    assert check_start(start, schedule((9, 13)), REQ60, ctx(occupations=occ, blocks=blocks)).reason is reason


def test_exact_minute_includes_preparation_time() -> None:
    req = ServiceRequirement(60, 15, True)
    occ = [Occupation(1, TimeRange(at(11), at(12)))]
    assert check_start(at(9, 45), schedule((9, 13)), req, ctx(occupations=occ)).available  # 9:45+75 = 11:00
    assert check_start(at(9, 46), schedule((9, 13)), req, ctx(occupations=occ)).reason is Unavailability.NO_CAPACITY


def test_ignore_hours_never_ignores_capacity() -> None:
    occ = [Occupation(1, TimeRange(at(21), at(22)))]
    assert check_start(at(20, 30), schedule((9, 13)), REQ60, ctx(), ignore_hours=True).available
    assert (
        check_start(at(21, 30), schedule((9, 13)), REQ60, ctx(occupations=occ), ignore_hours=True).reason
        is Unavailability.NO_CAPACITY
    )


@pytest.mark.parametrize("step", [5, 10, 15, 20, 30, 60])
def test_grid_step_does_not_change_duration(step: int) -> None:
    slots = compute_slots(schedule((9, 11)), REQ60, ctx(rules=BookingRules(step, 0, 60)))
    assert labels(slots)[0] == "09:00" and labels(slots)[-1] == "10:00"
    assert len(slots) == 60 // step + 1
    assert all(s.ends_at - s.starts_at == timedelta(minutes=60) for s in slots)
