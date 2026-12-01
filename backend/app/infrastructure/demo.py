"""Datos de DEMOSTRACIÓN: catálogo con precios/duraciones ficticios, un administrador temporal y turnos de
personas inventadas. Idempotente: si ya hay clientes, no agrega turnos.

Lo usa `python -m app.cli seed-demo`, que sólo funciona con DEMO_MODE=true. Pasa por los mismos casos de uso
que el panel (CreateManualAppointment), así que respeta disponibilidad, superposición y auditoría.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from app.application.booking import CustomerData, ManualBookingCommand
from app.application.payments import PaymentInput
from app.container import Container
from app.domain.appointments import AppointmentStatus
from app.domain.errors import DomainError
from app.domain.payments import PaymentMethod, PaymentStatus
from app.domain.users import Role
from app.infrastructure.db.models import CustomerModel, ServiceModel, UserModel
from app.infrastructure.seed import seed_development

TZ = ZoneInfo("America/Argentina/Tucuman")

# Personas inventadas; teléfonos en un rango ficticio (381 555 01xx).
DEMO_PEOPLE = [
    ("Lucía", "Fernández", "381 555 0101"),
    ("Martín", "Gómez", "381 555 0102"),
    ("Sofía", "Ruiz", "381 555 0103"),
    ("Tomás", "Herrera", "381 555 0104"),
    ("Valentina", "Paz", "381 555 0105"),
    ("Joaquín", "Molina", "381 555 0106"),
]
DEMO_PLAN = [(0, time(10)), (0, time(17)), (1, time(11)), (2, time(18, 30)), (3, time(9, 30)), (4, time(16, 30))]
NOTE = "Turno de demostración (datos ficticios)."


@dataclass(frozen=True)
class DemoSeedResult:
    admin_created: bool
    appointments_created: int
    skipped: list[str]


def _weekdays(start: date, *, forward: bool, count: int) -> list[date]:
    step = 1 if forward else -1
    days: list[date] = []
    i = 1
    while len(days) < count:
        d = start + timedelta(days=i * step)
        if d.weekday() < 5:
            days.append(d)
        i += 1
    return days


def seed_demo(container: Container, *, admin_email: str, admin_name: str, admin_password: str) -> DemoSeedResult:
    sf = container.session_factory
    with sf.begin() as s:
        seed_development(s)  # catálogo, recursos y horarios (precios y duraciones FICTICIOS)
    with sf() as s:
        admin = s.scalar(select(UserModel).where(UserModel.email == admin_email.lower()))
        customers = s.scalar(select(func.count()).select_from(CustomerModel)) or 0
        service_ids = list(
            s.scalars(
                select(ServiceModel.id)
                .where(ServiceModel.duration_minutes.is_not(None), ServiceModel.online_booking.is_(True))
                .order_by(ServiceModel.id)
            )
        )

    admin_created = admin is None
    if admin is None:
        new_admin_id = container.auth.create_user(admin_email, admin_name, admin_password, Role.ADMIN).id
        assert new_admin_id is not None
        admin_id: int = new_admin_id
    else:
        admin_id = admin.id
    if customers or not service_ids:
        return DemoSeedResult(admin_created, 0, [])

    now = container.clock.now().astimezone(TZ)
    upcoming = _weekdays(now.date(), forward=True, count=5)
    created, skipped = 0, []

    def book(cmd: ManualBookingCommand) -> None:
        nonlocal created
        try:
            container.create_manual_appointment.execute(cmd)
            created += 1
        except DomainError as exc:
            skipped.append(exc.message)

    for i, ((first, last, phone), (day_i, at)) in enumerate(zip(DEMO_PEOPLE, DEMO_PLAN, strict=True)):
        book(
            ManualBookingCommand(
                service_id=service_ids[i % len(service_ids)],
                starts_at=datetime.combine(upcoming[day_i], at, TZ),
                customer_id=None,
                customer=CustomerData(first, last, phone),
                notes=None,
                internal_notes=NOTE,
                status=AppointmentStatus.CONFIRMED if i % 2 == 0 else AppointmentStatus.PENDING,
                allow_outside_hours=False,
                actor_user_id=admin_id,
            )
        )
    # Una sesión ya realizada y cobrada, para que el tablero muestre ingresos.
    book(
        ManualBookingCommand(
            service_id=service_ids[0],
            starts_at=datetime.combine(_weekdays(now.date(), forward=False, count=1)[0], time(10), TZ),
            customer_id=None,
            customer=CustomerData("Camila", "Ortiz", "381 555 0107"),
            notes=None,
            internal_notes="Sesión de demostración (datos ficticios).",
            status=AppointmentStatus.COMPLETED,
            allow_outside_hours=False,
            actor_user_id=admin_id,
            payment=PaymentInput(Decimal("15000"), PaymentMethod.CASH, PaymentStatus.PAID, None, None),
        )
    )
    return DemoSeedResult(admin_created, created, skipped)
