"""Fixtures de integración: PostgreSQL real (base `reinitium_test`), migraciones Alembic reales.

La URL se toma de TEST_DATABASE_URL. Si la base no está disponible, las pruebas se omiten
explícitamente (nunca se reportan como aprobadas).
"""

from __future__ import annotations

import os
from collections.abc import Iterator
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from alembic import command
from alembic.config import Config
from app.container import Container
from app.domain.users import Role
from app.infrastructure.config import AppConfig
from app.infrastructure.db.models import (
    BusinessHoursModel,
    ResourceModel,
    ServiceModel,
)
from app.infrastructure.db.safety import UnsafeDatabaseError, assert_disposable_database
from app.main import create_app

TZ = ZoneInfo("America/Argentina/Tucuman")
BACKEND = Path(__file__).resolve().parents[2]


def _default_test_db() -> str:
    """Misma conexión que backend/.env (no versionado), pero a la base descartable `reinitium_test`."""
    return make_url(AppConfig().database_url).set(database="reinitium_test").render_as_string(hide_password=False)


TEST_DB = os.environ.get("TEST_DATABASE_URL") or _default_test_db()
# Lunes 4 de marzo de 2030, 08:00 en Tucumán.
NOW = datetime(2030, 3, 4, 8, 0, tzinfo=TZ)
MONDAY = date(2030, 3, 4)
PASSWORD = "Recuperar2030!"


class FakeClock:
    def __init__(self, now: datetime) -> None:
        self.current = now

    def now(self) -> datetime:
        return self.current


def local(day: date, h: int, m: int = 0) -> datetime:
    return datetime.combine(day, time(h, m), tzinfo=TZ)


@pytest.fixture(scope="session")
def migrated_db() -> str:
    # Estas pruebas borran el esquema completo: nunca contra la base de desarrollo o producción.
    try:
        assert_disposable_database(TEST_DB)
    except UnsafeDatabaseError as exc:
        pytest.exit(str(exc), returncode=3)
    engine = create_engine(TEST_DB)
    try:
        with engine.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS public CASCADE"))
            conn.execute(text("CREATE SCHEMA public"))
    except Exception as exc:  # pragma: no cover
        pytest.skip(f"PostgreSQL de pruebas no disponible: {exc}")
    finally:
        engine.dispose()
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    os.environ["ALEMBIC_DATABASE_URL"] = TEST_DB
    command.upgrade(cfg, "head")
    return TEST_DB


TABLES = (
    "audit_logs, business_settings, payments, appointment_management_tokens, appointment_status_history, "
    "appointment_allocations, appointments, blocked_slots, schedule_exceptions, business_hours, service_resources, "
    "resources, services, service_categories, customers, user_sessions, users, media_files"
)


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock(NOW)


@pytest.fixture
def container(migrated_db: str, clock: FakeClock, tmp_path: Path) -> Iterator[Container]:
    config = AppConfig(
        app_env="test",
        database_url=migrated_db,
        token_pepper="test-pepper-0123456789abcdef",
        media_dir=tmp_path / "media",
        rate_limit_enabled=False,
        public_base_url="http://test.local",
        cors_origins=["http://test.local"],
    )
    c = Container(config, clock=clock)
    with c.engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))
    yield c
    c.dispose()


@pytest.fixture
def catalog(container: Container) -> dict[str, int]:
    """Un profesional, sauna (recurso propio), dos botas, horario L–V 9–13 y 16–20, sábado 9–13."""
    with container.session_factory.begin() as s:
        pro = ResourceModel(name="Profesional", kind="professional")
        sauna = ResourceModel(name="Sauna", kind="room")
        b1 = ResourceModel(name="Botas 1", kind="equipment")
        b2 = ResourceModel(name="Botas 2", kind="equipment")
        s.add_all([pro, sauna, b1, b2])
        s.flush()
        masaje = ServiceModel(
            slug="masajes",
            name="Masajes",
            description="d",
            duration_minutes=60,
            price=Decimal("15000.00"),
            buffer_minutes=15,
            online_booking=True,
            display_order=1,
        )
        botas = ServiceModel(
            slug="botas",
            name="Botas de compresión",
            description="d",
            duration_minutes=30,
            price=Decimal("7500.00"),
            buffer_minutes=0,
            online_booking=True,
            display_order=2,
            requires_professional=False,
        )
        botas.resources = [b1, b2]
        incompleto = ServiceModel(
            slug="crioterapia", name="Crioterapia", description="d", online_booking=True, display_order=3
        )
        s.add_all([masaje, botas, incompleto])
        for wd in range(5):
            s.add(BusinessHoursModel(weekday=wd, opens_at=time(9), closes_at=time(13)))
            s.add(BusinessHoursModel(weekday=wd, opens_at=time(16), closes_at=time(20)))
        s.add(BusinessHoursModel(weekday=5, opens_at=time(9), closes_at=time(13)))
        s.flush()
        return {
            "pro": pro.id,
            "sauna": sauna.id,
            "b1": b1.id,
            "b2": b2.id,
            "masaje": masaje.id,
            "botas": botas.id,
            "incompleto": incompleto.id,
        }


@pytest.fixture
def client(container: Container) -> Iterator[TestClient]:
    app = create_app(container.config, container)
    with TestClient(app, base_url="http://test.local") as tc:
        yield tc


def _login(client: TestClient, email: str) -> TestClient:
    res = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert res.status_code == 200, res.text
    client.headers["X-CSRF-Token"] = res.json()["csrf_token"]
    return client


@pytest.fixture
def admin_client(client: TestClient, container: Container) -> TestClient:
    container.auth.create_user("admin@reinitium.test", "Admin", PASSWORD, Role.ADMIN)
    return _login(client, "admin@reinitium.test")


@pytest.fixture
def staff_client(client: TestClient, container: Container) -> TestClient:
    container.auth.create_user("staff@reinitium.test", "Staff", PASSWORD, Role.STAFF)
    return _login(client, "staff@reinitium.test")


def booking_payload(service_id: int, start: datetime, phone: str = "381 522 4292", **extra) -> dict:  # type: ignore[no-untyped-def,type-arg]
    body = {
        "service_id": service_id,
        "starts_at": start.isoformat(),
        "customer": {"first_name": "Lucía", "last_name": "Pérez", "phone": phone, "email": "lucia@example.com"},
        "notes": "Llego en bici",
        "accepted_policies": True,
    }
    body.update(extra)
    return body


__all__ = ["MONDAY", "NOW", "TZ", "booking_payload", "local", "timedelta"]
