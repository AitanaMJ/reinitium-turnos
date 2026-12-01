"""Limpieza de datos de prueba: sólo marcadores exactos, nunca clientes reales."""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from app.infrastructure.db.models import AppointmentModel, AuditLogModel, CustomerModel, PaymentModel
from app.infrastructure.maintenance import TestDataChangedError, purge_test_data, report_test_data
from tests.integration.conftest import MONDAY, local, timedelta


def _create(client, service_id, day, first, last, phone):  # type: ignore[no-untyped-def]
    res = client.post(
        "/api/admin/appointments",
        json={
            "service_id": service_id,
            "starts_at": local(MONDAY + timedelta(days=day), 10).isoformat(),
            "customer": {"first_name": first, "last_name": last, "phone": phone},
            "status": "confirmed",
            "allow_outside_hours": True,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["id"]


def test_report_and_purge_only_touch_marked_records(admin_client, catalog, container) -> None:  # type: ignore[no-untyped-def]
    test_appt = _create(admin_client, catalog["masaje"], 1, "Prueba", "Automatizada", "381 400 1111")
    _create(admin_client, catalog["masaje"], 2, "Admin", "E2E", "381 400 2222")
    real_appt = _create(admin_client, catalog["masaje"], 3, "Pruebas", "Automatizadas", "381 400 3333")  # parecido
    for appt in (test_appt, real_appt):
        res = admin_client.post(
            f"/api/admin/appointments/{appt}/payments", json={"amount": "1000", "method": "cash", "status": "paid"}
        )
        assert res.status_code == 201

    with container.session_factory() as s:
        report = report_test_data(s)
    assert sorted(c["name"] for c in report.customers) == ["Admin E2E", "Prueba Automatizada"]
    assert len(report.appointment_ids) == 2 and len(report.payment_ids) == 1

    with container.session_factory.begin() as s:
        purge_test_data(s)
    with container.session_factory() as s:
        names = s.scalars(select(CustomerModel.first_name + " " + CustomerModel.last_name)).all()
        assert names == ["Pruebas Automatizadas"]
        assert s.scalar(select(func.count(AppointmentModel.id))) == 1
        assert s.scalar(select(func.count(PaymentModel.id))) == 1
        assert (
            s.scalar(select(func.count(AuditLogModel.id)).where(AuditLogModel.action == "maintenance.purge_test_data"))
            == 1
        )
        assert report_test_data(s).empty


def test_purge_aborts_if_selection_changed_since_review(admin_client, catalog, container) -> None:  # type: ignore[no-untyped-def]
    _create(admin_client, catalog["masaje"], 1, "Prueba", "Automatizada", "381 400 1111")
    with container.session_factory() as s:
        reviewed = {int(c["id"]) for c in report_test_data(s).customers}
    _create(admin_client, catalog["masaje"], 2, "Admin", "E2E", "381 400 2222")  # aparece después de revisar
    with pytest.raises(TestDataChangedError), container.session_factory.begin() as s:
        purge_test_data(s, expected_customer_ids=reviewed)
    with container.session_factory() as s:
        assert s.scalar(select(func.count(CustomerModel.id))) == 2
        assert s.scalar(select(func.count(AppointmentModel.id))) == 2
