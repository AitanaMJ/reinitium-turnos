import io

from PIL import Image

from app.domain.users import Role
from tests.integration.conftest import MONDAY, PASSWORD, booking_payload, local, timedelta

TUESDAY = MONDAY + timedelta(days=1)


def _book(client, catalog, start=None, phone="381 522 4292"):  # type: ignore[no-untyped-def]
    res = client.post(
        "/api/public/bookings", json=booking_payload(catalog["masaje"], start or local(TUESDAY, 10), phone=phone)
    )
    assert res.status_code == 201, res.text
    return res.json()


def _first_id(client) -> int:  # type: ignore[no-untyped-def]
    return client.get("/api/admin/appointments").json()["items"][0]["id"]


# ---------------------------------------------------------------- autenticación
def test_login_logout_and_me(client, container) -> None:  # type: ignore[no-untyped-def]
    container.auth.create_user("admin@reinitium.test", "Admin", PASSWORD, Role.ADMIN)
    assert client.get("/api/auth/me").status_code == 401
    bad = client.post("/api/auth/login", json={"email": "admin@reinitium.test", "password": "incorrecta"})
    assert bad.status_code == 401 and bad.json()["error"]["message"] == "Email o contraseña incorrectos."
    unknown = client.post("/api/auth/login", json={"email": "nadie@x.com", "password": "incorrecta"})
    assert unknown.json()["error"]["message"] == bad.json()["error"]["message"]  # sin enumeración
    ok = client.post("/api/auth/login", json={"email": "ADMIN@reinitium.test", "password": PASSWORD})
    assert ok.status_code == 200
    cookie_header = ok.headers.get("set-cookie", "")
    assert "rn_session=" in cookie_header and "HttpOnly" in cookie_header and "SameSite=lax" in cookie_header
    assert client.get("/api/auth/me").json()["user"]["role"] == "admin"
    client.headers["X-CSRF-Token"] = ok.json()["csrf_token"]
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_brute_force_lockout(client, container) -> None:  # type: ignore[no-untyped-def]
    container.auth.create_user("admin@reinitium.test", "Admin", PASSWORD, Role.ADMIN)
    for _ in range(5):
        client.post("/api/auth/login", json={"email": "admin@reinitium.test", "password": "mala-clave"})
    locked = client.post("/api/auth/login", json={"email": "admin@reinitium.test", "password": PASSWORD})
    assert locked.status_code == 429 and locked.json()["error"]["code"] == "account_locked"


def test_rate_limit_on_login(client, container) -> None:  # type: ignore[no-untyped-def]
    container.config.rate_limit_enabled = True
    container.rate_limiter.reset()
    codes = [
        client.post("/api/auth/login", json={"email": f"x{i}@x.com", "password": "x"}).status_code for i in range(12)
    ]
    assert 429 in codes
    container.config.rate_limit_enabled = False


def test_csrf_required_for_mutations(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    token = admin_client.headers.pop("X-CSRF-Token")
    res = admin_client.post("/api/admin/categories", json={"name": "Nueva"})
    assert res.status_code == 403
    admin_client.headers["X-CSRF-Token"] = token
    assert admin_client.post("/api/admin/categories", json={"name": "Nueva"}).status_code == 201


def test_change_password(admin_client, container) -> None:  # type: ignore[no-untyped-def]
    res = admin_client.post(
        "/api/auth/change-password", json={"current_password": "incorrecta", "new_password": "NuevaClave2031!"}
    )
    assert res.status_code == 401
    res = admin_client.post(
        "/api/auth/change-password", json={"current_password": PASSWORD, "new_password": "NuevaClave2031!"}
    )
    assert res.status_code == 204
    assert container.auth.login("admin@reinitium.test", "NuevaClave2031!").user.email == "admin@reinitium.test"


# ---------------------------------------------------------------- autorización
def test_unauthenticated_admin_endpoints(client, catalog) -> None:  # type: ignore[no-untyped-def]
    for path in ("/api/admin/dashboard", "/api/admin/appointments", "/api/admin/customers", "/api/admin/settings"):
        assert client.get(path).status_code == 401


def test_staff_cannot_change_configuration(staff_client, catalog) -> None:  # type: ignore[no-untyped-def]
    assert staff_client.get("/api/admin/appointments").status_code == 200
    assert staff_client.post("/api/admin/services", json={"name": "X"}).status_code == 403
    assert staff_client.put("/api/admin/settings", json={"business_name": "X"}).status_code == 403
    assert staff_client.put("/api/admin/schedule/hours", json={"windows": []}).status_code == 403
    assert staff_client.get("/api/admin/audit-logs").status_code == 403


# ------------------------------------------------------------------- servicios
def test_service_crud_and_deactivation_keeps_history(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    res = admin_client.post(
        "/api/admin/services",
        json={
            "name": "Masaje descontracturante",
            "description": "Prueba",
            "duration_minutes": 50,
            "price": "18000.50",
            "buffer_minutes": 10,
            "online_booking": True,
            "display_order": 5,
        },
    )
    assert res.status_code == 201, res.text
    svc = res.json()
    assert svc["slug"] == "masaje-descontracturante" and svc["bookable"] is True and svc["price"] == "18000.50"

    res = admin_client.put(
        f"/api/admin/services/{svc['id']}",
        json={
            **{
                k: svc[k]
                for k in (
                    "name",
                    "description",
                    "duration_minutes",
                    "buffer_minutes",
                    "online_booking",
                    "display_order",
                )
            },
            "price": None,
        },
    )
    assert res.json()["bookable"] is False and res.json()["missing_configuration"] == ["precio"]

    _book(admin_client, catalog)
    res = admin_client.post(f"/api/admin/services/{catalog['masaje']}/active", json={"active": False})
    assert res.status_code == 200 and res.json()["active"] is False
    public = {s["slug"] for s in admin_client.get("/api/public/services").json()}
    assert "masajes" not in public
    items = admin_client.get("/api/admin/appointments").json()["items"]
    assert items[0]["service_name"] == "Masajes"  # el historial se conserva


def test_service_validation(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    assert admin_client.post("/api/admin/services", json={"name": "X", "duration_minutes": 2}).status_code == 422
    assert admin_client.post("/api/admin/services", json={"name": "X", "price": "-1"}).status_code == 422
    assert (
        admin_client.post("/api/admin/services", json={"name": "X", "image_url": "javascript:alert(1)"}).status_code
        == 422
    )
    assert (
        admin_client.post("/api/admin/services", json={"name": "X", "resource_ids": [catalog["pro"]]}).status_code
        == 422
    )


def test_image_upload_validation(admin_client) -> None:  # type: ignore[no-untyped-def]
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), "orange").save(buf, "PNG")
    res = admin_client.post("/api/admin/uploads/image", files={"file": ("a.png", buf.getvalue(), "image/png")})
    assert res.status_code == 201 and res.json()["url"].endswith(".webp")
    fake = admin_client.post(
        "/api/admin/uploads/image", files={"file": ("x.png", b"<script>alert(1)</script>", "image/png")}
    )
    assert fake.status_code == 422


# ---------------------------------------------------------------- turnos admin
def test_status_transitions_and_history(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    _book(admin_client, catalog)
    aid = _first_id(admin_client)
    detail = admin_client.get(f"/api/admin/appointments/{aid}").json()
    assert detail["status"] == "pending" and set(detail["allowed_transitions"]) == {"confirmed", "cancelled"}
    assert set(detail["whatsapp_links"]) == {"confirmation", "reminder", "reschedule", "cancellation"}

    bad = admin_client.post(f"/api/admin/appointments/{aid}/status", json={"status": "completed"})
    assert bad.status_code == 409 and bad.json()["error"]["code"] == "invalid_transition"
    for status in ("confirmed", "in_progress", "completed"):
        res = admin_client.post(f"/api/admin/appointments/{aid}/status", json={"status": status})
        assert res.status_code == 200, res.text
    detail = admin_client.get(f"/api/admin/appointments/{aid}").json()
    assert [h["to_status"] for h in detail["history"]] == ["pending", "confirmed", "in_progress", "completed"]
    assert detail["history"][1]["changed_by"] == "Admin"
    assert admin_client.post(f"/api/admin/appointments/{aid}/status", json={"status": "cancelled"}).status_code == 409


def test_manual_appointment_reschedule_notes_and_block(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    res = admin_client.post(
        "/api/admin/appointments",
        json={
            "service_id": catalog["masaje"],
            "starts_at": local(TUESDAY, 9).isoformat(),
            "customer": {"first_name": "Juan", "last_name": "Gómez", "phone": "381 400 1234"},
            "internal_notes": "Cliente frecuente",
        },
    )
    assert res.status_code == 201, res.text
    aid = res.json()["id"]
    # Fuera de horario sólo con permiso explícito.
    outside = {
        "service_id": catalog["masaje"],
        "starts_at": local(TUESDAY, 21).isoformat(),
        "customer": {"first_name": "Ana", "last_name": "Ruiz", "phone": "381 400 9999"},
    }
    assert admin_client.post("/api/admin/appointments", json=outside).status_code == 409
    assert (
        admin_client.post("/api/admin/appointments", json={**outside, "allow_outside_hours": True}).status_code == 201
    )

    res = admin_client.post(
        f"/api/admin/appointments/{aid}/reschedule", json={"starts_at": local(TUESDAY, 11).isoformat()}
    )
    assert res.status_code == 200 and "Reprogramado" in (res.json()["history"][-1]["note"] or "")
    res = admin_client.put(f"/api/admin/appointments/{aid}/notes", json={"internal_notes": "Trae toalla"})
    assert res.json()["internal_notes"] == "Trae toalla"

    block = admin_client.post(
        "/api/admin/schedule/blocks",
        json={
            "starts_at": local(TUESDAY, 16).isoformat(),
            "ends_at": local(TUESDAY, 18).isoformat(),
            "reason": "Curso",
        },
    )
    assert block.status_code == 201
    labels = [
        s["label"]
        for s in admin_client.get(
            "/api/public/availability/slots", params={"service_id": catalog["masaje"], "date": TUESDAY.isoformat()}
        ).json()
    ]
    assert "16:00" not in labels and "17:00" not in labels and "18:00" in labels
    assert admin_client.delete(f"/api/admin/schedule/blocks/{block.json()['id']}").status_code == 204


def test_search_and_filters(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    a = _book(admin_client, catalog)
    _book(admin_client, catalog, local(TUESDAY, 16), phone="381 600 7000")
    assert admin_client.get("/api/admin/appointments", params={"q": a["code"]}).json()["total"] == 1
    assert admin_client.get("/api/admin/appointments", params={"q": "6007000"}).json()["total"] == 1
    assert admin_client.get("/api/admin/appointments", params={"q": "lucía"}).json()["total"] == 2
    assert admin_client.get("/api/admin/appointments", params={"status": "confirmed"}).json()["total"] == 0
    assert (
        admin_client.get(
            "/api/admin/appointments", params={"date_from": TUESDAY.isoformat(), "date_to": TUESDAY.isoformat()}
        ).json()["total"]
        == 2
    )
    assert admin_client.get("/api/admin/appointments", params={"resource_id": catalog["pro"]}).json()["total"] == 2


# --------------------------------------------------------------------- clientes
def test_customers(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    _book(admin_client, catalog)
    _book(admin_client, catalog, local(TUESDAY, 16), phone="381 600 7000")
    page = admin_client.get("/api/admin/customers", params={"q": "522 4292"}).json()
    assert page["total"] == 1
    cid = page["items"][0]["id"]
    detail = admin_client.get(f"/api/admin/customers/{cid}").json()
    assert detail["completed_sessions"] == 0 and detail["total_appointments"] == 1
    history = admin_client.get("/api/admin/appointments", params={"customer_id": cid}).json()
    assert history["total"] == 1
    res = admin_client.put(
        f"/api/admin/customers/{cid}",
        json={"first_name": "Lucía", "last_name": "Pérez Díaz", "phone": "0381 15 522 4292", "admin_notes": "VIP"},
    )
    assert res.status_code == 200 and res.json()["last_name"] == "Pérez Díaz"
    dup = admin_client.put(
        f"/api/admin/customers/{cid}", json={"first_name": "Lucía", "last_name": "P", "phone": "381 600 7000"}
    )
    assert dup.status_code == 409


# ------------------------------------------------------------- cobros/exports
def test_payments_and_exports(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    _book(admin_client, catalog)
    aid = _first_id(admin_client)
    res = admin_client.post(
        f"/api/admin/appointments/{aid}/payments",
        json={"amount": "15000.00", "method": "transfer", "status": "paid", "reference": "Op 123"},
    )
    assert res.status_code == 201, res.text
    assert res.json()["paid_total"] == "15000.00"
    admin_client.post(
        f"/api/admin/appointments/{aid}/payments", json={"amount": "2000", "method": "cash", "status": "pending"}
    )
    page = admin_client.get("/api/admin/payments").json()
    assert page["total"] == 2 and page["totals"] == {"paid": "15000.00", "pending": "2000.00"}
    assert admin_client.get("/api/admin/payments", params={"method": "cash"}).json()["total"] == 1
    assert (
        admin_client.post(f"/api/admin/appointments/{aid}/payments", json={"amount": "0", "method": "cash"}).status_code
        == 422
    )

    pid = next(i["id"] for i in page["items"] if i["status"] == "pending")
    upd = admin_client.put(f"/api/admin/payments/{pid}", json={"amount": "2000", "method": "cash", "status": "paid"})
    assert upd.status_code == 200

    csv_ = admin_client.get("/api/admin/payments/export.csv", params={"method": "transfer"})
    assert csv_.status_code == 200 and csv_.headers["content-type"].startswith("text/csv")
    lines = csv_.text.lstrip("﻿").strip().splitlines()
    assert len(lines) == 2 and "Transferencia" in lines[1]

    _book(admin_client, catalog, local(TUESDAY, 16), phone="381 600 7000")
    appts = admin_client.get("/api/admin/appointments/export.csv", params={"q": "6007000"}).text
    assert len(appts.strip().splitlines()) == 2
    full = admin_client.get("/api/admin/appointments/export.csv").text
    assert len(full.strip().splitlines()) == 3 and "Pendiente" in full
    customers = admin_client.get("/api/admin/customers/export.csv").text
    assert len(customers.strip().splitlines()) == 3


def test_disabled_payment_method_rejected(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    _book(admin_client, catalog)
    admin_client.put("/api/admin/settings", json={"payment_methods": ["cash"]})
    aid = _first_id(admin_client)
    res = admin_client.post(f"/api/admin/appointments/{aid}/payments", json={"amount": "10", "method": "transfer"})
    assert res.status_code == 422


# -------------------------------------------------------- dashboard/config
def test_dashboard(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    _book(admin_client, catalog)
    data = admin_client.get("/api/admin/dashboard", params={"period_days": 30}).json()
    assert data["customers"] == 1 and len(data["series"]) == 30
    assert {"today", "pending", "confirmed_upcoming", "completed", "cancelled", "revenue_paid"} <= set(data)


def test_settings_and_faqs(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    res = admin_client.put(
        "/api/admin/settings",
        json={
            "faqs": [{"question": "¿Aceptan transferencia?", "answer": "Sí."}],
            "cancellation_min_hours": 24,
            "whatsapp_templates": {"reminder": "Hola {nombre}, te esperamos {fecha}."},
        },
    )
    assert res.status_code == 200, res.text
    public = admin_client.get("/api/public/settings").json()
    assert public["faqs"] == [{"question": "¿Aceptan transferencia?", "answer": "Sí."}]
    assert public["cancellation_min_hours"] == 24
    bad = admin_client.put("/api/admin/settings", json={"whatsapp_templates": {"reminder": "Hola {desconocido}"}})
    assert bad.status_code == 422
    assert admin_client.put("/api/admin/settings", json={"slot_interval_minutes": 7}).status_code == 422
    audit = admin_client.get("/api/admin/audit-logs").json()
    assert any(i["action"] == "settings.update" for i in audit["items"])


def test_business_hours_and_exceptions(admin_client, catalog) -> None:  # type: ignore[no-untyped-def]
    overlap = {
        "windows": [
            {"weekday": 0, "opens_at": "09:00", "closes_at": "13:00"},
            {"weekday": 0, "opens_at": "12:00", "closes_at": "15:00"},
        ]
    }
    assert admin_client.put("/api/admin/schedule/hours", json=overlap).status_code == 422
    ok = {"windows": [{"weekday": 1, "opens_at": "10:00", "closes_at": "12:00"}]}
    assert len(admin_client.put("/api/admin/schedule/hours", json=ok).json()) == 1
    labels = [
        s["label"]
        for s in admin_client.get(
            "/api/public/availability/slots", params={"service_id": catalog["masaje"], "date": TUESDAY.isoformat()}
        ).json()
    ]
    assert labels == ["10:00", "10:30", "11:00"]
    exc = admin_client.post(
        "/api/admin/schedule/exceptions",
        json={"day": TUESDAY.isoformat(), "closed": False, "opens_at": "17:00", "closes_at": "19:00"},
    )
    assert exc.status_code == 201
    labels = [
        s["label"]
        for s in admin_client.get(
            "/api/public/availability/slots", params={"service_id": catalog["masaje"], "date": TUESDAY.isoformat()}
        ).json()
    ]
    assert labels == ["17:00", "17:30", "18:00"]
    assert admin_client.delete(f"/api/admin/schedule/exceptions/{exc.json()['id']}").status_code == 204
