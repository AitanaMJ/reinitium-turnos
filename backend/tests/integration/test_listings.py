"""Listados del panel: filtros rápidos, ordenamiento, paginación de 10, búsqueda sin tildes y CSV completo."""

from __future__ import annotations

import csv
import io
from datetime import datetime

import pytest
from sqlalchemy import text

from tests.integration.conftest import MONDAY, NOW, local, timedelta

NAMES = [
    ("Lucía", "Pérez"),
    ("José", "Núñez"),
    ("Ana", "Zapata"),
    ("Bruno", "Álvarez"),
    ("Carla", "Gómez"),
    ("Diego", "Ibáñez"),
    ("Elena", "Ruiz"),
    ("Facundo", "Sosa"),
    ("Gabriela", "Toledo"),
    ("Hernán", "Vera"),
    ("Inés", "Ledesma"),
    ("Julián", "Medina"),
]


def _manual(client, service_id, start, i, *, status="confirmed", outside=True):  # type: ignore[no-untyped-def]
    first, last = NAMES[i % len(NAMES)]
    res = client.post(
        "/api/admin/appointments",
        json={
            "service_id": service_id,
            "starts_at": start.isoformat(),
            "customer": {"first_name": first, "last_name": last, "phone": f"381 500 {1000 + i}"},
            "status": status,
            "allow_outside_hours": outside,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["id"]


def _set_created(container, table: str, row_id: int, when: datetime) -> None:  # type: ignore[no-untyped-def]
    with container.engine.begin() as conn:
        conn.execute(text(f"UPDATE {table} SET created_at = :w WHERE id = :id"), {"w": when, "id": row_id})


def _customer_id(container, appointment_id: int) -> int:  # type: ignore[no-untyped-def]
    with container.engine.begin() as conn:
        return int(
            conn.execute(
                text("SELECT customer_id FROM appointments WHERE id = :id"), {"id": appointment_id}
            ).scalar_one()
        )


@pytest.fixture
def twelve(admin_client, catalog, container):  # type: ignore[no-untyped-def]
    """12 turnos en días distintos; el turno i se creó i horas después del primero."""
    ids = []
    for i in range(12):
        aid = _manual(admin_client, catalog["masaje"], local(MONDAY + timedelta(days=i + 1), 10), i)
        _set_created(container, "appointments", aid, NOW - timedelta(days=3) + timedelta(hours=i))
        ids.append(aid)
    return ids


# ------------------------------------------------------------------ turnos
def test_default_page_is_10_newest_created_first(admin_client, twelve) -> None:  # type: ignore[no-untyped-def]
    first = admin_client.get("/api/admin/appointments").json()
    assert first["page_size"] == 10 and first["total"] == 12 and len(first["items"]) == 10
    assert [a["id"] for a in first["items"]] == list(reversed(twelve))[:10]
    second = admin_client.get("/api/admin/appointments", params={"page": 2}).json()
    assert [a["id"] for a in second["items"]] == list(reversed(twelve))[10:]
    seen = {a["id"] for a in first["items"]} | {a["id"] for a in second["items"]}
    assert seen == set(twelve)  # sin repetidos ni faltantes entre páginas
    assert "created_at" in first["items"][0]


@pytest.mark.parametrize(
    ("sort", "key", "reverse"),
    [("created_asc", "created_at", False), ("starts_asc", "starts_at", False), ("starts_desc", "starts_at", True)],
)
def test_sort_options(admin_client, twelve, sort, key, reverse) -> None:  # type: ignore[no-untyped-def]
    items = admin_client.get("/api/admin/appointments", params={"sort": sort, "page_size": 50}).json()["items"]
    values = [a[key] for a in items]
    assert values == sorted(values, reverse=reverse) and len(values) == 12


def test_invalid_sort_and_page_size_are_rejected(admin_client) -> None:  # type: ignore[no-untyped-def]
    assert admin_client.get("/api/admin/appointments", params={"sort": "nope"}).status_code == 422
    assert admin_client.get("/api/admin/appointments", params={"quick": "ayer"}).status_code == 422
    assert admin_client.get("/api/admin/appointments", params={"page_size": 0}).status_code == 422
    assert admin_client.get("/api/admin/appointments", params={"page": 0}).status_code == 422


def test_quick_filters_use_business_day(admin_client, catalog, container) -> None:  # type: ignore[no-untyped-def]
    # A: sesión hoy, creada ayer 23:30 (no es "creado hoy"). B: sesión en una semana, creada hoy 00:10.
    a = _manual(admin_client, catalog["masaje"], local(MONDAY, 10), 0)
    b = _manual(admin_client, catalog["masaje"], local(MONDAY + timedelta(days=7), 10), 1)
    c = _manual(admin_client, catalog["masaje"], local(MONDAY + timedelta(days=2), 10), 2, status="pending")
    _set_created(container, "appointments", a, local(MONDAY - timedelta(days=1), 23, 30))
    _set_created(container, "appointments", b, local(MONDAY, 0, 10))
    _set_created(container, "appointments", c, NOW - timedelta(days=3))

    def ids(quick: str, **extra) -> list[int]:  # type: ignore[no-untyped-def]
        page = admin_client.get("/api/admin/appointments", params={"quick": quick, **extra}).json()
        return sorted(x["id"] for x in page["items"])

    assert ids("created_today") == [b]
    assert ids("today") == [a]
    assert ids("upcoming") == sorted([a, b, c])
    assert ids("pending") == [c]
    # Combinación con otros filtros y con paginación.
    assert ids("upcoming", status="pending") == [c]
    paged = admin_client.get("/api/admin/appointments", params={"quick": "upcoming", "page_size": 1, "page": 3}).json()
    assert paged["total"] == 3 and len(paged["items"]) == 1


def test_new_appointment_appears_first_by_default(admin_client, catalog, container, twelve) -> None:  # type: ignore[no-untyped-def]
    new_id = _manual(admin_client, catalog["masaje"], local(MONDAY + timedelta(days=20), 10), 5)
    _set_created(container, "appointments", new_id, NOW)  # el reloj de la prueba está en 2030
    assert admin_client.get("/api/admin/appointments").json()["items"][0]["id"] == new_id


def test_csv_export_includes_every_filtered_row(admin_client, twelve) -> None:  # type: ignore[no-untyped-def]
    res = admin_client.get("/api/admin/appointments/export.csv", params={"page_size": 10, "page": 1})
    assert res.status_code == 200
    rows = list(csv.reader(io.StringIO(res.text.lstrip("﻿")), delimiter=";"))
    assert len(rows) == 1 + 12  # encabezado + todos los registros, no sólo la página visible
    filtered = admin_client.get("/api/admin/appointments/export.csv", params={"q": "nuñez"}).text
    assert len(list(csv.reader(io.StringIO(filtered.lstrip("﻿")), delimiter=";"))) == 2


def test_appointment_search_ignores_accents_and_case(admin_client, twelve) -> None:  # type: ignore[no-untyped-def]
    for q in ("jose nunez", "JOSÉ NÚÑEZ", "nunez jose", "Núñez"):
        assert admin_client.get("/api/admin/appointments", params={"q": q}).json()["total"] == 1, q


# ------------------------------------------------------------------ clientes
def test_customer_filters_sort_and_search(admin_client, catalog, container) -> None:  # type: ignore[no-untyped-def]
    a1 = _manual(admin_client, catalog["masaje"], local(MONDAY + timedelta(days=1), 10), 1)  # José Núñez
    a2 = _manual(admin_client, catalog["masaje"], local(MONDAY + timedelta(days=2), 10), 2)  # Ana Zapata
    a3 = _manual(admin_client, catalog["masaje"], local(MONDAY + timedelta(days=3), 10), 3)  # Bruno Álvarez
    c1, c2, c3 = (_customer_id(container, a) for a in (a1, a2, a3))
    # Núñez se registró hace una semana pero reservó hoy; Zapata se registró hoy; Álvarez hace 2 días.
    _set_created(container, "customers", c1, NOW - timedelta(days=7))
    _set_created(container, "customers", c2, local(MONDAY, 7, 0))
    _set_created(container, "customers", c3, NOW - timedelta(days=2))
    _set_created(container, "appointments", a1, local(MONDAY, 7, 30))
    _set_created(container, "appointments", a2, NOW - timedelta(days=1))
    _set_created(container, "appointments", a3, NOW - timedelta(days=2))

    def ids(**params) -> list[int]:  # type: ignore[no-untyped-def]
        return [x["id"] for x in admin_client.get("/api/admin/customers", params=params).json()["items"]]

    assert ids() == [c2, c3, c1]  # por defecto: registrados recientemente
    assert ids(sort="created_asc") == [c1, c3, c2]
    assert ids(sort="name_asc") == [c3, c1, c2]  # Álvarez, Núñez, Zapata (sin importar tildes)
    assert ids(sort="name_desc") == [c2, c1, c3]
    assert ids(sort="last_booking") == [c1, c2, c3]
    assert ids(quick="registered_today") == [c2]
    assert ids(quick="booked_today") == [c1]
    assert ids(q="nunez") == [c1] and ids(q="ÁLVAREZ") == [c3] and ids(q="ana zap") == [c2]
    assert ids(q="500 1002") == [c2]  # teléfono
    row = admin_client.get("/api/admin/customers", params={"q": "nunez"}).json()["items"][0]
    assert row["created_at"] != row["last_booking_at"]  # alta y última reserva son datos distintos
    csv_text = admin_client.get("/api/admin/customers/export.csv", params={"quick": "registered_today"}).text
    assert len(list(csv.reader(io.StringIO(csv_text.lstrip("﻿")), delimiter=";"))) == 2


def test_customer_pagination_is_10(admin_client, twelve) -> None:  # type: ignore[no-untyped-def]
    first = admin_client.get("/api/admin/customers").json()
    assert first["total"] == 12 and len(first["items"]) == 10
    assert len(admin_client.get("/api/admin/customers", params={"page": 2}).json()["items"]) == 2


# ------------------------------------------------------------- servicios
def test_services_page_endpoint(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    page = admin_client.get("/api/admin/services/page", params={"page_size": 2}).json()
    assert page["total"] == 3 and len(page["items"]) == 2
    rest = admin_client.get("/api/admin/services/page", params={"page_size": 2, "page": 2}).json()
    assert len(rest["items"]) == 1
    assert isinstance(page["items"][0]["price"], str)  # importes como texto decimal, igual que el resto de la API


def test_simplified_service_edit_preserves_resources(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    body = {"name": "Botas de compresión", "duration_minutes": 30, "price": "8000", "online_booking": True}
    res = admin_client.put(f"/api/admin/services/{catalog['botas']}", json=body)
    assert res.status_code == 200, res.text
    data = res.json()
    assert sorted(data["resource_ids"]) == sorted([catalog["b1"], catalog["b2"]])
    assert data["requires_professional"] is False
    created = admin_client.post("/api/admin/services", json={"name": "Nuevo servicio"}).json()
    assert created["requires_professional"] is True and created["resource_ids"] == []


# --------------------------------------- creación manual, recursos y estado
@pytest.mark.parametrize("status", ["pending", "confirmed"])
def test_manual_appointment_respects_initial_status(admin_client, catalog, status) -> None:  # type: ignore[no-untyped-def]
    aid = _manual(
        admin_client, catalog["masaje"], local(MONDAY + timedelta(days=1), 10), 0, status=status, outside=False
    )
    detail = admin_client.get(f"/api/admin/appointments/{aid}").json()
    assert detail["status"] == status
    assert detail["resources"] == ["Profesional"]  # asignado automáticamente, sin elegirlo


def test_resources_assigned_automatically_without_overlaps(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    start = local(MONDAY + timedelta(days=1), 10)
    first = _manual(admin_client, catalog["botas"], start, 0, outside=False)
    second = _manual(admin_client, catalog["botas"], start, 1, outside=False)
    used = {admin_client.get(f"/api/admin/appointments/{a}").json()["resources"][0] for a in (first, second)}
    assert used == {"Botas 1", "Botas 2"}  # capacidad real: dos unidades, sin cambiarla
    third = admin_client.post(
        "/api/admin/appointments",
        json={
            "service_id": catalog["botas"],
            "starts_at": start.isoformat(),
            "customer": {"first_name": "Otro", "last_name": "Cliente", "phone": "381 500 9999"},
            "status": "confirmed",
            "allow_outside_hours": True,
        },
    )
    assert third.status_code == 409 and third.json()["error"]["code"] == "slot_unavailable"


def test_features_flag_is_exposed(admin_client) -> None:  # type: ignore[no-untyped-def]
    assert admin_client.get("/api/auth/me").json()["features"] == {"advanced_resources": False}
