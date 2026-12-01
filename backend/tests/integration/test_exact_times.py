"""Horarios exactos en el panel (cualquier minuto) e intervalo configurable de las reservas online."""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from itertools import pairwise

import pytest
from sqlalchemy import text

from app.application.booking import CustomerData, ManualBookingCommand
from app.domain.appointments import AppointmentStatus
from app.domain.errors import SlotUnavailableError
from app.domain.users import Role
from tests.integration.conftest import MONDAY, booking_payload, local, timedelta

TUESDAY = MONDAY + timedelta(days=1)  # L–V 09–13 y 16–20; "ahora" = lunes 08:00


def _create(client, service_id: int, start: datetime, phone: str = "381 600 0001", **extra):  # type: ignore[no-untyped-def]
    body = {
        "service_id": service_id,
        "starts_at": start.isoformat(),
        "customer": {"first_name": "Lara", "last_name": "Ibarra", "phone": phone},
        "status": "confirmed",
    }
    body.update(extra)
    return client.post("/api/admin/appointments", json=body)


def _starts(client, appointment_id: int) -> datetime:  # type: ignore[no-untyped-def]
    return datetime.fromisoformat(client.get(f"/api/admin/appointments/{appointment_id}").json()["starts_at"])


@pytest.mark.parametrize("minute", [5, 23])
def test_admin_creates_any_exact_minute_without_exception(admin_client, catalog, minute) -> None:  # type: ignore[no-untyped-def]
    res = _create(admin_client, catalog["masaje"], local(TUESDAY, 17, minute))
    assert res.status_code == 201, res.text
    # Sin redondeos: se guarda exactamente el minuto pedido.
    assert _starts(admin_client, res.json()["id"]) == local(TUESDAY, 17, minute)


def test_overlap_duration_and_preparation_are_enforced_for_exact_minutes(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    # Masaje 60 min + 15 min de preparación: 17:00 ocupa al profesional hasta 18:15.
    assert _create(admin_client, catalog["masaje"], local(TUESDAY, 17)).status_code == 201
    clash = _create(admin_client, catalog["masaje"], local(TUESDAY, 17, 10), phone="381 600 0002")
    assert clash.status_code == 409
    assert "superpone" in clash.json()["error"]["message"]
    # Termina la sesión (18:00) pero no la preparación (18:15).
    assert _create(admin_client, catalog["masaje"], local(TUESDAY, 18, 10), phone="381 600 0003").status_code == 409
    # 18:15 queda libre aunque no pertenezca a la grilla.
    ok = _create(admin_client, catalog["masaje"], local(TUESDAY, 18, 15), phone="381 600 0004")
    assert ok.status_code == 201, ok.text
    # Antes del turno existente: 15:55 + 60 + 15 = 17:10 > 17:00 → no; además empieza antes de las 16.
    assert _create(admin_client, catalog["masaje"], local(TUESDAY, 15, 55), phone="381 600 0005").status_code == 409


def test_business_hours_and_service_duration_are_respected(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    # La sesión completa tiene que entrar en la franja 09–13.
    late = _create(admin_client, catalog["masaje"], local(TUESDAY, 12, 5))
    assert late.status_code == 409
    assert "horario de atención" in late.json()["error"]["message"]
    assert _create(admin_client, catalog["masaje"], local(TUESDAY, 12), phone="381 600 0006").status_code == 201
    # Descanso 13–16.
    assert _create(admin_client, catalog["botas"], local(TUESDAY, 14, 10), phone="381 600 0007").status_code == 409
    # Botas (30 min, sin preparación): 12:30 entra, 12:31 no.
    assert _create(admin_client, catalog["botas"], local(TUESDAY, 12, 30), phone="381 600 0008").status_code == 201
    assert _create(admin_client, catalog["botas"], local(TUESDAY, 12, 31), phone="381 600 0009").status_code == 409
    # El horario excepcional permite el descanso (13–16) si el profesional está libre (12:00+75 = 13:15).
    assert (
        _create(
            admin_client, catalog["masaje"], local(TUESDAY, 13, 20), phone="381 600 0010", allow_outside_hours=True
        ).status_code
        == 201
    )


def test_exceptional_time_still_checks_overlap(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    assert _create(admin_client, catalog["masaje"], local(TUESDAY, 21, 7), allow_outside_hours=True).status_code == 201
    clash = _create(
        admin_client, catalog["masaje"], local(TUESDAY, 21, 30), phone="381 600 0011", allow_outside_hours=True
    )
    assert clash.status_code == 409


def test_blocks_and_closed_days_apply_to_exact_minutes(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    admin_client.post(
        "/api/admin/schedule/blocks",
        json={
            "starts_at": local(TUESDAY, 10, 40).isoformat(),
            "ends_at": local(TUESDAY, 11).isoformat(),
            "reason": "Trámite",
        },
    )
    assert _create(admin_client, catalog["masaje"], local(TUESDAY, 10, 5)).status_code == 409
    assert _create(admin_client, catalog["masaje"], local(TUESDAY, 9, 35), phone="381 600 0012").status_code == 201
    admin_client.post(
        "/api/admin/schedule/exceptions", json={"day": (TUESDAY + timedelta(days=1)).isoformat(), "closed": True}
    )
    holiday = _create(admin_client, catalog["masaje"], local(TUESDAY + timedelta(days=1), 10, 5), phone="381 600 0013")
    assert holiday.status_code == 409


def test_reschedule_to_exact_minute_and_never_to_the_past(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    aid = _create(admin_client, catalog["masaje"], local(TUESDAY, 10)).json()["id"]
    res = admin_client.post(
        f"/api/admin/appointments/{aid}/reschedule", json={"starts_at": local(TUESDAY, 10, 25).isoformat()}
    )
    assert res.status_code == 200, res.text
    assert _starts(admin_client, aid) == local(TUESDAY, 10, 25)
    # Un minuto en el pasado se rechaza incluso con horario excepcional.
    past = admin_client.post(
        f"/api/admin/appointments/{aid}/reschedule",
        json={"starts_at": local(MONDAY, 7, 55).isoformat(), "allow_outside_hours": True},
    )
    assert past.status_code == 422
    assert _starts(admin_client, aid) == local(TUESDAY, 10, 25)


def test_exact_availability_indicator(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    _create(admin_client, catalog["masaje"], local(TUESDAY, 17))

    def check(start: datetime, **extra):  # type: ignore[no-untyped-def]
        params = {"service_id": catalog["masaje"], "starts_at": start.isoformat(), **extra}
        return admin_client.get("/api/admin/availability/check", params=params).json()

    assert check(local(TUESDAY, 18, 35)) == {"available": True, "reason": None, "message": "Horario disponible."}
    assert check(local(TUESDAY, 17, 10))["reason"] == "no_capacity"
    assert check(local(TUESDAY, 12, 5))["reason"] == "outside_hours"
    assert check(local(TUESDAY, 12, 5), allow_outside_hours=True)["available"] is True
    assert check(local(MONDAY, 7))["reason"] == "too_soon"
    # Consultar no reserva nada.
    assert admin_client.get("/api/admin/appointments").json()["total"] == 1


@pytest.mark.parametrize("interval", [5, 10, 15, 20, 30, 60])
def test_public_slots_follow_configured_interval(admin_client, client, catalog, interval) -> None:  # type: ignore[no-untyped-def]
    res = admin_client.put("/api/admin/settings", json={"slot_interval_minutes": interval})
    assert res.status_code == 200, res.text
    assert admin_client.get("/api/admin/settings").json()["slot_interval_minutes"] == interval  # persistido
    slots = client.get(
        "/api/public/availability/slots", params={"service_id": catalog["masaje"], "date": TUESDAY.isoformat()}
    ).json()
    starts = [datetime.fromisoformat(s["starts_at"]) for s in slots]
    morning = [s for s in starts if s < local(TUESDAY, 13)]
    # 09:00 a 12:00 (la sesión de 60 min tiene que terminar antes de las 13:00), cada `interval` minutos.
    assert morning[0] == local(TUESDAY, 9) and morning[-1] == local(TUESDAY, 12)
    assert len(morning) == 180 // interval + 1
    assert all((b - a) == timedelta(minutes=interval) for a, b in pairwise(morning))
    # La duración del servicio no cambia con el intervalo: 60 min de sesión.
    assert all(
        datetime.fromisoformat(s["ends_at"]) - datetime.fromisoformat(s["starts_at"]) == timedelta(minutes=60)
        for s in slots
    )


def test_public_slots_hide_occupied_times_with_small_interval(admin_client, client, catalog) -> None:  # type: ignore[no-untyped-def]
    admin_client.put("/api/admin/settings", json={"slot_interval_minutes": 5})
    _create(admin_client, catalog["masaje"], local(TUESDAY, 10, 5))  # ocupa 10:05–11:20
    labels = [
        s["label"]
        for s in client.get(
            "/api/public/availability/slots", params={"service_id": catalog["masaje"], "date": TUESDAY.isoformat()}
        ).json()
    ]
    # Ningún inicio cuya sesión + preparación (75 min) pise 10:05–11:20; 11:20 vuelve a estar libre.
    assert "11:20" in labels and "11:15" not in labels
    assert not [lbl for lbl in labels if "08:50" < lbl < "11:20"]


def test_public_booking_must_match_interval(admin_client, client, catalog) -> None:  # type: ignore[no-untyped-def]
    off_grid = client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], local(TUESDAY, 10, 5)))
    assert off_grid.status_code == 409  # intervalo por defecto: 30 min
    admin_client.put("/api/admin/settings", json={"slot_interval_minutes": 5})
    ok = client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], local(TUESDAY, 10, 5)))
    assert ok.status_code == 201, ok.text


def test_settings_reject_unknown_interval(admin_client) -> None:  # type: ignore[no-untyped-def]
    assert admin_client.put("/api/admin/settings", json={"slot_interval_minutes": 7}).status_code == 422


def test_concurrent_manual_bookings_at_exact_minute(container, catalog) -> None:  # type: ignore[no-untyped-def]
    admin = container.auth.create_user("conc@reinitium.test", "Concurrencia", "Recuperar2030!", Role.ADMIN)
    workers = 8
    barrier = threading.Barrier(workers)

    def attempt(i: int) -> str:
        cmd = ManualBookingCommand(
            service_id=catalog["masaje"],
            starts_at=local(TUESDAY, 17, 5 + (i % 2) * 10),  # 17:05 y 17:15 se superponen
            customer_id=None,
            customer=CustomerData("Cliente", f"Exacto{i}", f"381 7{i:02d} 0000"),
            notes=None,
            internal_notes=None,
            status=AppointmentStatus.CONFIRMED,
            allow_outside_hours=False,
            actor_user_id=admin.id,
        )
        barrier.wait()
        try:
            container.create_manual_appointment.execute(cmd)
            return "ok"
        except SlotUnavailableError:
            return "conflict"

    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(attempt, range(workers)))
    assert results.count("ok") == 1
    with container.engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM appointment_allocations WHERE active")).scalar() == 1
