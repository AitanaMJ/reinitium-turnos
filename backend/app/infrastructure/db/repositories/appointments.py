from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import exists, select, update
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.domain.appointments import Appointment, AppointmentSource, AppointmentStatus, StatusChange
from app.domain.availability import Occupation
from app.domain.customers import Customer
from app.domain.errors import SlotUnavailableError
from app.domain.time import TimeRange
from app.infrastructure.db.models import (
    AllocationModel,
    AppointmentModel,
    CustomerModel,
    ManagementTokenModel,
    StatusHistoryModel,
)

EXCLUSION_VIOLATION = "23P01"


def _to_appointment(m: AppointmentModel) -> Appointment:
    return Appointment(
        id=m.id,
        code=m.code,
        customer_id=m.customer_id,
        service_id=m.service_id,
        starts_at=m.starts_at,
        ends_at=m.ends_at,
        buffer_minutes=m.buffer_minutes,
        status=AppointmentStatus(m.status),
        source=AppointmentSource(m.source),
        service_name_snapshot=m.service_name_snapshot,
        duration_minutes_snapshot=m.duration_minutes_snapshot,
        price_snapshot=m.price_snapshot,
        customer_notes=m.customer_notes,
        internal_notes=m.internal_notes,
        created_at=m.created_at,
        updated_at=m.updated_at,
        cancelled_at=m.cancelled_at,
        cancellation_reason=m.cancellation_reason,
        resource_ids=[a.resource_id for a in m.allocations if a.active],
    )


class SqlAppointmentRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def get(self, appointment_id: int, *, for_update: bool = False) -> Appointment | None:
        if for_update:
            m = self._s.scalar(
                select(AppointmentModel)
                .where(AppointmentModel.id == appointment_id)
                .with_for_update(of=AppointmentModel)
            )
        else:
            m = self._s.get(AppointmentModel, appointment_id)
        return _to_appointment(m) if m else None

    def get_by_code(self, code: str) -> Appointment | None:
        m = self._s.scalar(select(AppointmentModel).where(AppointmentModel.code == code.upper()))
        return _to_appointment(m) if m else None

    def code_exists(self, code: str) -> bool:
        return bool(self._s.scalar(select(exists().where(AppointmentModel.code == code))))

    def add(self, a: Appointment) -> Appointment:
        m = AppointmentModel(
            code=a.code,
            customer_id=a.customer_id,
            service_id=a.service_id,
            starts_at=a.starts_at,
            ends_at=a.ends_at,
            buffer_minutes=a.buffer_minutes,
            status=a.status.value,
            source=a.source.value,
            service_name_snapshot=a.service_name_snapshot,
            duration_minutes_snapshot=a.duration_minutes_snapshot,
            price_snapshot=a.price_snapshot,
            customer_notes=a.customer_notes,
            internal_notes=a.internal_notes,
        )
        self._s.add(m)
        self._s.flush()
        a.id, a.created_at, a.updated_at = m.id, m.created_at, m.updated_at
        return a

    def update(self, a: Appointment) -> None:
        m = self._s.get(AppointmentModel, a.id)
        assert m is not None
        m.starts_at, m.ends_at, m.status = a.starts_at, a.ends_at, a.status.value
        m.internal_notes, m.customer_notes = a.internal_notes, a.customer_notes
        m.cancelled_at, m.cancellation_reason = a.cancelled_at, a.cancellation_reason
        self._s.flush()

    def allocate(self, appointment_id: int, resource_ids: Sequence[int], period: TimeRange) -> None:
        rng = Range(period.start, period.end, bounds="[)")
        try:
            # Savepoint: si PostgreSQL rechaza la fila por la restricción EXCLUDE, sólo se deshace
            # este bloque y el caso de uso puede reintentar con otros recursos.
            with self._s.begin_nested():
                self._s.add_all(
                    AllocationModel(appointment_id=appointment_id, resource_id=rid, period=rng, active=True)
                    for rid in resource_ids
                )
                self._s.flush()
        except IntegrityError as exc:
            if getattr(exc.orig, "sqlstate", None) == EXCLUSION_VIOLATION:
                raise SlotUnavailableError() from exc
            raise

    def release(self, appointment_id: int) -> None:
        self._s.execute(
            update(AllocationModel)
            .where(AllocationModel.appointment_id == appointment_id, AllocationModel.active.is_(True))
            .values(active=False)
        )
        self._s.expire_all()

    def occupations(self, window: TimeRange, *, exclude_appointment_id: int | None = None) -> list[Occupation]:
        stmt = select(AllocationModel.resource_id, AllocationModel.period).where(
            AllocationModel.active.is_(True),
            AllocationModel.period.overlaps(Range(window.start, window.end, bounds="[)")),
        )
        if exclude_appointment_id is not None:
            stmt = stmt.where(AllocationModel.appointment_id != exclude_appointment_id)
        return [
            Occupation(rid, TimeRange(p.lower, p.upper))
            for rid, p in self._s.execute(stmt)
            if p.lower is not None and p.upper is not None
        ]

    def add_status_change(self, c: StatusChange) -> None:
        self._s.add(
            StatusHistoryModel(
                appointment_id=c.appointment_id,
                from_status=c.from_status.value if c.from_status else None,
                to_status=c.to_status.value,
                source=c.source,
                note=c.note,
                changed_by=c.actor_user_id,
                changed_at=c.changed_at,
            )
        )
        self._s.flush()


class SqlManagementTokenRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def add(self, appointment_id: int, token_hash: str, expires_at: datetime) -> None:
        self._s.add(ManagementTokenModel(appointment_id=appointment_id, token_hash=token_hash, expires_at=expires_at))
        self._s.flush()

    def find_active(self, token_hash: str, now: datetime) -> int | None:
        return self._s.scalar(
            select(ManagementTokenModel.appointment_id).where(
                ManagementTokenModel.token_hash == token_hash,
                ManagementTokenModel.revoked_at.is_(None),
                ManagementTokenModel.expires_at > now,
            )
        )

    def revoke_all(self, appointment_id: int, now: datetime) -> None:
        self._s.execute(
            update(ManagementTokenModel)
            .where(ManagementTokenModel.appointment_id == appointment_id, ManagementTokenModel.revoked_at.is_(None))
            .values(revoked_at=now)
        )


def _to_customer(m: CustomerModel) -> Customer:
    return Customer(
        id=m.id,
        first_name=m.first_name,
        last_name=m.last_name,
        phone=m.phone,
        email=m.email,
        admin_notes=m.admin_notes,
        created_at=m.created_at,
    )


class SqlCustomerRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def get(self, customer_id: int) -> Customer | None:
        m = self._s.get(CustomerModel, customer_id)
        return _to_customer(m) if m else None

    def get_by_phone(self, phone: str) -> Customer | None:
        m = self._s.scalar(select(CustomerModel).where(CustomerModel.phone == phone))
        return _to_customer(m) if m else None

    def add(self, c: Customer) -> Customer:
        m = CustomerModel(
            first_name=c.first_name, last_name=c.last_name, phone=c.phone, email=c.email, admin_notes=c.admin_notes
        )
        try:
            with self._s.begin_nested():
                self._s.add(m)
                self._s.flush()
        except IntegrityError:
            # Otra reserva simultánea creó el mismo cliente: usamos ese registro.
            existing = self.get_by_phone(c.phone)
            if existing is None:
                raise
            return existing
        return _to_customer(m)

    def update(self, c: Customer) -> Customer:
        m = self._s.get(CustomerModel, c.id)
        assert m is not None
        m.first_name, m.last_name, m.phone = c.first_name, c.last_name, c.phone
        m.email, m.admin_notes = c.email, c.admin_notes
        self._s.flush()
        return _to_customer(m)
