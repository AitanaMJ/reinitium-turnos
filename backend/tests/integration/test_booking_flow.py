from decimal import Decimal

from sqlalchemy import select, text

from app.infrastructure.db.models import AppointmentModel, CustomerModel, ScheduleExceptionModel
from tests.integration.conftest import MONDAY, booking_payload, local, timedelta


def slots(client, service_id, day):  # type: ignore[no-untyped-def]
    res = client.get("/api/public/availability/slots", params={"service_id": service_id, "date": day.isoformat()})
    assert res.status_code == 200, res.text
    return [s["label"] for s in res.json()]


def test_public_services_list_flags_incomplete(client, catalog) -> None:  # type: ignore[no-untyped-def]
    data = client.get("/api/public/services").json()
    by_slug = {s["slug"]: s for s in data}
    assert by_slug["masajes"]["bookable"] is True
    assert by_slug["crioterapia"]["bookable"] is False
    assert by_slug["masajes"]["price"] == "15000.00"


def test_slots_consider_duration_buffer_and_break(client, catalog) -> None:  # type: ignore[no-untyped-def]
    labels = slots(client, catalog["masaje"], MONDAY)
    # Ahora = 08:00; aviso mínimo 120 min → desde 10:00. Masaje 60 min; cierre 13:00; descanso 13–16.
    assert labels[:5] == ["10:00", "10:30", "11:00", "11:30", "12:00"]
    assert "12:30" not in labels and "13:00" not in labels and "15:30" not in labels
    assert labels[5:] == ["16:00", "16:30", "17:00", "17:30", "18:00", "18:30", "19:00"]


def test_incomplete_service_cannot_be_booked(client, catalog) -> None:  # type: ignore[no-untyped-def]
    res = client.get(
        "/api/public/availability/slots", params={"service_id": catalog["incompleto"], "date": MONDAY.isoformat()}
    )
    assert res.status_code == 422
    res = client.post("/api/public/bookings", json=booking_payload(catalog["incompleto"], local(MONDAY, 10)))
    assert res.status_code == 422


def test_create_booking_persists_and_requires_approval(client, catalog, container) -> None:  # type: ignore[no-untyped-def]
    res = client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 10)))
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["status"] == "pending" and data["requires_approval"] is True
    assert data["code"].startswith("RN-")
    assert data["manage_url"].startswith("http://test.local/turno/")
    assert "wa.me/5493815224292" in data["whatsapp_url"]

    with container.session_factory() as s:
        appt = s.scalar(select(AppointmentModel).where(AppointmentModel.code == data["code"]))
        assert appt is not None
        assert appt.price_snapshot == Decimal("15000.00") and appt.duration_minutes_snapshot == 60
        assert appt.customer.phone == "+5493815224292"
        period = s.execute(text("SELECT lower(period), upper(period) FROM appointment_allocations")).one()
        assert period[1] - period[0] == timedelta(minutes=75)  # 60 + 15 de preparación

    labels = slots(client, catalog["masaje"], MONDAY)
    assert "10:00" not in labels and "10:30" not in labels and "11:00" not in labels
    assert "11:30" in labels  # 10:00–11:00 + 15 min preparación = 11:15


def test_price_snapshot_survives_price_change(client, catalog, container) -> None:  # type: ignore[no-untyped-def]
    code = client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 10))).json()[
        "code"
    ]
    with container.session_factory.begin() as s:
        s.execute(text("UPDATE services SET price = 99999 WHERE slug = 'masajes'"))
    with container.session_factory() as s:
        appt = s.scalar(select(AppointmentModel).where(AppointmentModel.code == code))
        assert appt is not None and appt.price_snapshot == Decimal("15000.00")


def test_automatic_confirmation_mode(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    res = admin_client.put("/api/admin/settings", json={"confirmation_mode": "automatic"})
    assert res.status_code == 200, res.text
    data = admin_client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 10))).json()
    assert data["status"] == "confirmed" and data["requires_approval"] is False


def test_duplicate_slot_rejected(client, catalog) -> None:  # type: ignore[no-untyped-def]
    assert (
        client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 10))).status_code
        == 201
    )
    res = client.post(
        "/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 10, 30), phone="381 400 0000")
    )
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "slot_unavailable"


def test_outside_hours_break_and_past_rejected(client, catalog) -> None:  # type: ignore[no-untyped-def]
    for start in (local(MONDAY, 14), local(MONDAY, 12, 30), local(MONDAY, 8, 30), local(MONDAY, 21)):
        res = client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], start))
        assert res.status_code == 409, start
    res = client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 10, 10)))
    assert res.status_code == 409  # fuera de la grilla de intervalos


def test_holiday_and_blocked_slot(client, catalog, container) -> None:  # type: ignore[no-untyped-def]
    tuesday = MONDAY + timedelta(days=1)
    with container.session_factory.begin() as s:
        s.add(ScheduleExceptionModel(day=tuesday, closed=True, reason="Feriado"))
    assert slots(client, catalog["masaje"], tuesday) == []
    days = client.get(
        "/api/public/availability/days",
        params={
            "service_id": catalog["masaje"],
            "from": MONDAY.isoformat(),
            "to": (MONDAY + timedelta(days=6)).isoformat(),
        },
    ).json()
    assert tuesday.isoformat() not in days and MONDAY.isoformat() in days
    assert (MONDAY + timedelta(days=6)).isoformat() not in days  # domingo sin horario


def test_validation_errors(client, catalog) -> None:  # type: ignore[no-untyped-def]
    res = client.post(
        "/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 10), accepted_policies=False)
    )
    assert res.status_code == 422
    res = client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 10), phone="12"))
    assert res.status_code == 422
    naive = booking_payload(catalog["masaje"], local(MONDAY, 10))
    naive["starts_at"] = "2030-03-04T10:00:00"
    assert client.post("/api/public/bookings", json=naive).status_code == 422
    honeypot = booking_payload(catalog["masaje"], local(MONDAY, 10), website="spam")
    assert client.post("/api/public/bookings", json=honeypot).status_code == 422


def test_customer_deduplicated_by_normalized_phone(client, catalog, container) -> None:  # type: ignore[no-untyped-def]
    client.post(
        "/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 10), phone="0381 15 522 4292")
    )
    client.post(
        "/api/public/bookings", json=booking_payload(catalog["masaje"], local(MONDAY, 16), phone="+54 9 381 522-4292")
    )
    with container.session_factory() as s:
        assert s.scalar(select(text("count(*)")).select_from(CustomerModel)) == 1
        assert s.scalar(select(text("count(*)")).select_from(AppointmentModel)) == 2


def test_equipment_capacity(client, catalog) -> None:  # type: ignore[no-untyped-def]
    start = local(MONDAY, 10)
    r1 = client.post("/api/public/bookings", json=booking_payload(catalog["botas"], start, phone="381 111 1111"))
    r2 = client.post("/api/public/bookings", json=booking_payload(catalog["botas"], start, phone="381 222 2222"))
    r3 = client.post("/api/public/bookings", json=booking_payload(catalog["botas"], start, phone="381 333 3333"))
    assert (r1.status_code, r2.status_code, r3.status_code) == (201, 201, 409)
