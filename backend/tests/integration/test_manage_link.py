from tests.integration.conftest import MONDAY, booking_payload, local, timedelta

TUESDAY = MONDAY + timedelta(days=1)


def _book(client, catalog, start=None):  # type: ignore[no-untyped-def]
    res = client.post("/api/public/bookings", json=booking_payload(catalog["masaje"], start or local(TUESDAY, 10)))
    assert res.status_code == 201, res.text
    return res.json()


def test_view_with_token(client, catalog) -> None:  # type: ignore[no-untyped-def]
    booking = _book(client, catalog)
    res = client.get(f"/api/public/manage/{booking['manage_token']}")
    assert res.status_code == 200
    data = res.json()
    assert data["code"] == booking["code"] and data["can_cancel"] is True
    assert "manage_token" not in data


def test_invalid_token(client, catalog) -> None:  # type: ignore[no-untyped-def]
    assert client.get("/api/public/manage/no-existe").status_code == 404
    assert client.get("/api/public/manage/" + "x" * 300).status_code == 404


def test_cancel_frees_slot(client, catalog) -> None:  # type: ignore[no-untyped-def]
    booking = _book(client, catalog)
    res = client.post(f"/api/public/manage/{booking['manage_token']}/cancel", json={"reason": "No llego"})
    assert res.status_code == 200 and res.json()["status"] == "cancelled"
    assert res.json()["can_cancel"] is False
    again = client.post(f"/api/public/manage/{booking['manage_token']}/cancel", json={})
    assert again.status_code == 409
    assert (
        client.post(
            "/api/public/bookings", json=booking_payload(catalog["masaje"], local(TUESDAY, 10), phone="381 999 9999")
        ).status_code
        == 201
    )


def test_reschedule_moves_allocation(client, catalog) -> None:  # type: ignore[no-untyped-def]
    booking = _book(client, catalog)
    token = booking["manage_token"]
    res = client.post(f"/api/public/manage/{token}/reschedule", json={"starts_at": local(TUESDAY, 16).isoformat()})
    assert res.status_code == 200, res.text
    assert res.json()["starts_at"].startswith("2030-03-05T19:00:00")  # 16:00 -03 en UTC
    labels = [
        s["label"]
        for s in client.get(
            "/api/public/availability/slots", params={"service_id": catalog["masaje"], "date": TUESDAY.isoformat()}
        ).json()
    ]
    assert "10:00" in labels and "16:00" not in labels
    # El propio turno no se bloquea a sí mismo al consultar horarios para reprogramar.
    own = [
        s["label"] for s in client.get(f"/api/public/manage/{token}/slots", params={"date": TUESDAY.isoformat()}).json()
    ]
    assert "16:00" in own


def test_reschedule_to_occupied_slot_fails(client, catalog) -> None:  # type: ignore[no-untyped-def]
    first = _book(client, catalog)
    client.post(
        "/api/public/bookings", json=booking_payload(catalog["masaje"], local(TUESDAY, 16), phone="381 777 7777")
    )
    res = client.post(
        f"/api/public/manage/{first['manage_token']}/reschedule", json={"starts_at": local(TUESDAY, 16, 30).isoformat()}
    )
    assert res.status_code == 409
    # El turno original sigue intacto.
    view = client.get(f"/api/public/manage/{first['manage_token']}").json()
    assert view["starts_at"].startswith("2030-03-05T13:00:00")


def test_policy_deadline_blocks_customer_changes(client, catalog, clock) -> None:  # type: ignore[no-untyped-def]
    booking = _book(client, catalog, local(MONDAY + timedelta(days=1), 10))
    clock.current = local(MONDAY + timedelta(days=1), 0)  # faltan 10 h; la política exige 12 h
    res = client.post(f"/api/public/manage/{booking['manage_token']}/cancel", json={})
    assert res.status_code == 409 and res.json()["error"]["code"] == "policy_violation"
    assert client.get(f"/api/public/manage/{booking['manage_token']}").json()["can_cancel"] is False


def test_regenerate_revokes_previous_token(admin_client, catalog, container) -> None:  # type: ignore[no-untyped-def]
    booking = _book(admin_client, catalog)
    detail_id = admin_client.get("/api/admin/appointments").json()["items"][0]["id"]
    res = admin_client.post(f"/api/admin/appointments/{detail_id}/link")
    assert res.status_code == 200
    new_token = res.json()["manage_url"].rsplit("/", 1)[1]
    assert admin_client.get(f"/api/public/manage/{booking['manage_token']}").status_code == 404
    assert admin_client.get(f"/api/public/manage/{new_token}").status_code == 200
    assert admin_client.delete(f"/api/admin/appointments/{detail_id}/link").status_code == 204
    assert admin_client.get(f"/api/public/manage/{new_token}").status_code == 404


def test_ics_download(client, catalog) -> None:  # type: ignore[no-untyped-def]
    booking = _book(client, catalog)
    res = client.get(f"/api/public/manage/{booking['manage_token']}/calendar.ics")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/calendar")
    assert "BEGIN:VEVENT" in res.text and booking["code"] in res.text
