"""Tareas operativas: base aislada para E2E y detección/limpieza de datos generados por pruebas.

La limpieza NUNCA se ejecuta sola: `report_test_data` sólo lee; `purge_test_data` exige que el
operador lo pida explícitamente (`--confirm`) y elimina únicamente clientes que coinciden EXACTAMENTE
con los marcadores conocidos de las pruebas automatizadas, junto con sus turnos y cobros.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sqlalchemy import and_, create_engine, delete, func, or_, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from alembic import command
from alembic.config import Config
from app.infrastructure.db.models import (
    AppointmentModel,
    AuditLogModel,
    CustomerModel,
    PaymentModel,
)
from app.infrastructure.db.safety import assert_disposable_database

BACKEND_DIR = Path(__file__).resolve().parents[2]

# (nombre, apellido) que crean las pruebas E2E históricas. Se comparan sin distinguir mayúsculas.
TEST_CUSTOMER_MARKERS: tuple[tuple[str, str], ...] = (
    ("Admin", "E2E"),
    ("Admin", "Automatizada"),
    ("Prueba", "Automatizada"),
)


# ------------------------------------------------------------------ base E2E
def reset_disposable_database(database_url: str) -> None:
    """Crea (si falta) y deja vacía y migrada una base de pruebas. Rechaza cualquier otra base."""
    assert_disposable_database(database_url)
    url = make_url(database_url)
    name = url.database or ""
    admin_engine = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        with admin_engine.connect() as conn:
            exists = conn.scalar(text("SELECT 1 FROM pg_database WHERE datname = :n"), {"n": name})
            if not exists:
                conn.execute(text(f'CREATE DATABASE "{name}"'))
    finally:
        admin_engine.dispose()

    engine = create_engine(database_url)
    try:
        with engine.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS public CASCADE"))
            conn.execute(text("CREATE SCHEMA public"))
    finally:
        engine.dispose()

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    previous = os.environ.get("ALEMBIC_DATABASE_URL")
    os.environ["ALEMBIC_DATABASE_URL"] = database_url
    try:
        command.upgrade(cfg, "head")
    finally:
        if previous is None:
            os.environ.pop("ALEMBIC_DATABASE_URL", None)
        else:
            os.environ["ALEMBIC_DATABASE_URL"] = previous


# --------------------------------------------------------- datos de prueba
@dataclass
class TestDataReport:
    customers: list[dict[str, Any]] = field(default_factory=list)
    appointment_ids: list[int] = field(default_factory=list)
    payment_ids: list[int] = field(default_factory=list)

    @property
    def empty(self) -> bool:
        return not self.customers


def _marker_condition() -> Any:
    return or_(
        *(
            and_(func.lower(CustomerModel.first_name) == f.lower(), func.lower(CustomerModel.last_name) == ln.lower())
            for f, ln in TEST_CUSTOMER_MARKERS
        )
    )


def report_test_data(session: Session) -> TestDataReport:
    report = TestDataReport()
    customers = session.scalars(select(CustomerModel).where(_marker_condition()).order_by(CustomerModel.id)).all()
    ids = [c.id for c in customers]
    if not ids:
        return report
    rows = session.execute(
        select(AppointmentModel.customer_id, func.count(AppointmentModel.id))
        .where(AppointmentModel.customer_id.in_(ids))
        .group_by(AppointmentModel.customer_id)
    ).all()
    counts: dict[int, int] = {int(cid): int(n) for cid, n in rows}
    report.customers = [
        {
            "id": c.id,
            "name": f"{c.first_name} {c.last_name}",
            "phone": c.phone,
            "created_at": c.created_at,
            "appointments": int(counts.get(c.id, 0)),
        }
        for c in customers
    ]
    report.appointment_ids = list(
        session.scalars(select(AppointmentModel.id).where(AppointmentModel.customer_id.in_(ids))).all()
    )
    if report.appointment_ids:
        report.payment_ids = list(
            session.scalars(
                select(PaymentModel.id).where(PaymentModel.appointment_id.in_(report.appointment_ids))
            ).all()
        )
    return report


class TestDataChangedError(RuntimeError):
    """Los registros a eliminar no coinciden con los que se revisaron: no se borra nada."""

    __test__ = False  # no es una clase de pruebas de pytest


def purge_test_data(session: Session, *, expected_customer_ids: set[int] | None = None) -> TestDataReport:
    """Elimina lo informado por `report_test_data` en una sola transacción (la abre quien llama).

    Orden: cobros (RESTRICT) → turnos (asignaciones, historial y enlaces caen en cascada) → clientes.
    Deja un registro en la auditoría. Si se indica `expected_customer_ids` (lo que se mostró al
    operador) y la selección actual difiere, no se elimina nada.
    """
    report = report_test_data(session)
    if expected_customer_ids is not None and {c["id"] for c in report.customers} != expected_customer_ids:
        raise TestDataChangedError("Los registros de prueba cambiaron desde la revisión. No se eliminó nada.")
    if report.empty:
        return report
    if report.payment_ids:
        session.execute(delete(PaymentModel).where(PaymentModel.id.in_(report.payment_ids)))
    if report.appointment_ids:
        session.execute(delete(AppointmentModel).where(AppointmentModel.id.in_(report.appointment_ids)))
    session.execute(delete(CustomerModel).where(CustomerModel.id.in_([c["id"] for c in report.customers])))
    session.add(
        AuditLogModel(
            actor_user_id=None,
            action="maintenance.purge_test_data",
            entity="customer",
            entity_id=None,
            details={
                "customers": [c["id"] for c in report.customers],
                "appointments": len(report.appointment_ids),
                "payments": len(report.payment_ids),
            },
        )
    )
    return report
