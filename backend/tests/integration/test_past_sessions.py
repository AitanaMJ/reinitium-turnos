"""Carga de sesiones ya realizadas (sólo panel) con su cobro, y feriados paginados."""

from __future__ import annotations

from datetime import datetime

from tests.integration.conftest import MONDAY, booking_payload, local, timedelta

FRIDAY = MONDAY - timedelta(days=3)  # viernes anterior a "hoy" (lunes 08:00)
CUSTOMER = {"first_name": "Marta", "last_name": "Quiroga", "phone": "381 433 2211"}


def _past(catalog, start, **extra):  # type: ignore[no-untyped-def]
    body = {
        "service_id": catalog["masaje"],
        "starts_at": start.isoformat(),
        "customer": CUSTOMER,
        "status": "completed",
    }
    body.update(extra)
    return body


def _count(admin_client) -> int:  # type: ignore[no-untyped-def]
    return int(admin_client.get("/api/admin/appointments").json()["total"])


def test_admin_sees_past_slots_only_when_requested(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    params = {"service_id": catalog["masaje"], "date": FRIDAY.isoformat()}
    assert admin_client.get("/api/admin/availability/slots", params=params).json() == []
    past = admin_client.get("/api/admin/availability/slots", params={**params, "include_past": True}).json()
    assert [s["label"] for s in past][:2] == ["09:00", "09:30"]


def test_public_site_never_offers_or_accepts_past_dates(client, catalog) -> None:  # type: ignore[no-untyped-def]
    params = {"service_id": catalog["masaje"], "date": FRIDAY.isoformat(), "include_past": True}
    assert client.get("/api/public/availability/slots", params=params).json() == []
    res = client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], local(FRIDAY, 10)))
    assert res.status_code == 409
    assert client.get("/api/admin/availability/slots", params=params).status_code == 401


def test_register_completed_past_session_with_payment(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    res = admin_client.post(
        "/api/admin/appointments",
        json=_past(catalog, local(FRIDAY, 10), payment={"amount": "15000", "method": "cash", "status": "paid"}),
    )
    assert res.status_code == 201, res.text
    detail = admin_client.get(f"/api/admin/appointments/{res.json()['id']}").json()
    assert detail["status"] == "completed"
    assert detail["allowed_transitions"] == []
    assert detail["history"][0]["to_status"] == "completed"
    assert "Sesión realizada" in detail["history"][0]["note"]
    [payment] = detail["payments"]
    assert payment["status"] == "paid" and payment["amount"] == "15000.00"
    # Sin fecha de cobro explícita se usa el fin de la sesión, no "hoy".
    assert datetime.fromisoformat(payment["paid_at"]) == local(FRIDAY, 11)
    actions = [i["action"] for i in admin_client.get("/api/admin/audit-logs", params={"page_size": 50}).json()["items"]]
    assert "appointment.create" in actions and "payment.create" in actions
    # Aparece en la ficha del cliente y en el filtro de completados.
    assert admin_client.get("/api/admin/appointments", params={"status": "completed"}).json()["total"] == 1


def test_completed_requires_a_session_that_already_ended(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    future = admin_client.post("/api/admin/appointments", json=_past(catalog, local(MONDAY + timedelta(days=1), 10)))
    assert future.status_code == 422
    assert "ya terminó" in future.json()["error"]["message"]
    # Hoy 07:30 terminaría 08:30, después de "ahora" (08:00).
    running = admin_client.post(
        "/api/admin/appointments", json=_past(catalog, local(MONDAY, 7, 30), allow_outside_hours=True)
    )
    assert running.status_code == 422
    assert (
        admin_client.post(
            "/api/admin/appointments", json={**_past(catalog, local(FRIDAY, 10)), "status": "cancelled"}
        ).status_code
        == 422
    )


def test_past_sessions_keep_availability_rules(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    assert admin_client.post("/api/admin/appointments", json=_past(catalog, local(FRIDAY, 10))).status_code == 201
    # El profesional ya estaba ocupado: la base impide la superposición también hacia atrás.
    other = {**CUSTOMER, "phone": "381 433 9999"}
    clash = admin_client.post(
        "/api/admin/appointments", json={**_past(catalog, local(FRIDAY, 10, 30)), "customer": other}
    )
    assert clash.status_code == 409
    # Fuera del horario de atención sólo con permiso explícito.
    late = _past(catalog, local(FRIDAY, 21))
    assert admin_client.post("/api/admin/appointments", json=late).status_code == 409
    assert admin_client.post("/api/admin/appointments", json={**late, "allow_outside_hours": True}).status_code == 201


def test_invalid_payment_rolls_back_the_appointment(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    admin_client.put("/api/admin/settings", json={"payment_methods": ["cash"]})
    before = _count(admin_client)
    res = admin_client.post(
        "/api/admin/appointments",
        json=_past(catalog, local(FRIDAY, 10), payment={"amount": "15000", "method": "transfer"}),
    )
    assert res.status_code == 422
    assert _count(admin_client) == before
    # El mismo horario sigue libre: no quedó ninguna asignación huérfana.
    assert admin_client.post("/api/admin/appointments", json=_past(catalog, local(FRIDAY, 10))).status_code == 201


def test_payment_can_also_be_registered_with_a_future_appointment(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    res = admin_client.post(
        "/api/admin/appointments",
        json={
            **_past(catalog, local(MONDAY + timedelta(days=1), 10)),
            "status": "confirmed",
            "payment": {"amount": "5000", "method": "cash", "status": "pending"},
        },
    )
    assert res.status_code == 201, res.text
    [payment] = admin_client.get(f"/api/admin/appointments/{res.json()['id']}").json()["payments"]
    assert payment["status"] == "pending" and payment["paid_at"] is None


def test_exceptions_are_paginated_by_10(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    admin_client.post("/api/admin/schedule/exceptions", json={"day": FRIDAY.isoformat(), "closed": True})
    for i in range(12):
        day = MONDAY + timedelta(days=30 - i)
        res = admin_client.post("/api/admin/schedule/exceptions", json={"day": day.isoformat(), "closed": True})
        assert res.status_code == 201
    first = admin_client.get("/api/admin/schedule/exceptions/page", params={"from": MONDAY.isoformat()}).json()
    assert first["total"] == 12 and len(first["items"]) == 10  # el feriado pasado no cuenta
    days = [i["day"] for i in first["items"]]
    assert days == sorted(days)
    second = admin_client.get(
        "/api/admin/schedule/exceptions/page", params={"from": MONDAY.isoformat(), "page": 2}
    ).json()
    assert len(second["items"]) == 2 and second["items"][0]["day"] > days[-1]
