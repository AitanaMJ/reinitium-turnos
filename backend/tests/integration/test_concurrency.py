"""Pruebas de concurrencia contra PostgreSQL real.

Demuestran que la restricción EXCLUDE USING gist impide que dos solicitudes simultáneas ocupen
el mismo recurso en horarios incompatibles, aunque ambas hayan visto el horario como libre.
"""

import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.application.booking import CustomerData, OnlineBookingCommand
from app.domain.errors import SlotUnavailableError
from tests.integration.conftest import MONDAY, local


def _attempt(container, service_id, start, idx, barrier):  # type: ignore[no-untyped-def]
    cmd = OnlineBookingCommand(
        service_id=service_id,
        starts_at=start,
        customer=CustomerData("Cliente", f"N{idx}", f"381 5{idx:02d} 0000"),
        notes=None,
        accepted_policies=True,
    )
    barrier.wait()
    try:
        container.create_online_booking.execute(cmd)
        return "ok"
    except SlotUnavailableError:
        return "conflict"


@pytest.mark.parametrize("workers", [2, 12])
def test_simultaneous_requests_same_slot_only_one_wins(container, catalog, workers) -> None:  # type: ignore[no-untyped-def]
    barrier = threading.Barrier(workers)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(
            pool.map(lambda i: _attempt(container, catalog["masaje"], local(MONDAY, 10), i, barrier), range(workers))
        )
    assert results.count("ok") == 1
    assert results.count("conflict") == workers - 1
    with container.engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM appointment_allocations WHERE active")).scalar() == 1
        # Los intentos fallidos no dejan turnos huérfanos.
        assert conn.execute(text("SELECT count(*) FROM appointments")).scalar() == 1


def test_simultaneous_overlapping_but_different_starts(container, catalog) -> None:  # type: ignore[no-untyped-def]
    """10:00 (60+15 min) y 10:30 se superponen: sólo una puede quedar."""
    barrier = threading.Barrier(2)
    starts = [local(MONDAY, 10), local(MONDAY, 10, 30)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda i: _attempt(container, catalog["masaje"], starts[i], i, barrier), range(2)))
    assert sorted(results) == ["conflict", "ok"]


def test_capacity_two_units_under_concurrency(container, catalog) -> None:  # type: ignore[no-untyped-def]
    workers = 6
    barrier = threading.Barrier(workers)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(
            pool.map(lambda i: _attempt(container, catalog["botas"], local(MONDAY, 10), i, barrier), range(workers))
        )
    assert results.count("ok") == 2  # hay exactamente dos pares de botas


def test_database_constraint_rejects_overlap_directly(container, catalog) -> None:  # type: ignore[no-untyped-def]
    """Aun saltando toda la lógica de aplicación, PostgreSQL rechaza la superposición."""
    with container.engine.begin() as conn:
        conn.execute(text("INSERT INTO customers (first_name, last_name, phone) VALUES ('A','B','+5493810000000')"))
        for code in ("RN-AAAAAA", "RN-BBBBBB"):
            conn.execute(
                text(
                    "INSERT INTO appointments (code, customer_id, service_id, starts_at, ends_at, status, source, "
                    "service_name_snapshot, duration_minutes_snapshot) VALUES (:c, 1, :s, now(), now() + interval '1h', "  # noqa: E501
                    "'confirmed', 'admin', 'X', 60)"
                ),
                {"c": code, "s": catalog["masaje"]},
            )
        conn.execute(
            text(
                "INSERT INTO appointment_allocations (appointment_id, resource_id, period) VALUES "
                "(1, :r, tstzrange('2030-03-04 10:00-03', '2030-03-04 11:00-03', '[)'))"
            ),
            {"r": catalog["pro"]},
        )
    with pytest.raises(IntegrityError) as exc, container.engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO appointment_allocations (appointment_id, resource_id, period) VALUES "
                "(2, :r, tstzrange('2030-03-04 10:59-03', '2030-03-04 12:00-03', '[)'))"
            ),
            {"r": catalog["pro"]},
        )
    assert exc.value.orig.sqlstate == "23P01"  # type: ignore[union-attr]
    # Rango contiguo [11:00, 12:00) no se superpone con [10:00, 11:00): se acepta.
    with container.engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO appointment_allocations (appointment_id, resource_id, period) VALUES "
                "(2, :r, tstzrange('2030-03-04 11:00-03', '2030-03-04 12:00-03', '[)'))"
            ),
            {"r": catalog["pro"]},
        )
    # Una ocupación inactiva (cancelada) no bloquea.
    with container.engine.begin() as conn:
        conn.execute(text("UPDATE appointment_allocations SET active = false WHERE appointment_id = 1"))
        conn.execute(
            text(
                "INSERT INTO appointment_allocations (appointment_id, resource_id, period) VALUES "
                "(2, :r, tstzrange('2030-03-04 10:00-03', '2030-03-04 10:30-03', '[)'))"
            ),
            {"r": catalog["pro"]},
        )
