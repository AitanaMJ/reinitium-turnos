"""Repositorios de agenda, cobros, configuración, usuarios, sesiones y auditoría."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import asdict, fields
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.domain.payments import Payment, PaymentMethod, PaymentStatus
from app.domain.scheduling import BlockedSlot, BusinessHours, ScheduleException
from app.domain.settings import BusinessSettings, ConfirmationMode
from app.domain.time import TimeRange
from app.domain.users import Role, User
from app.infrastructure.db.models import (
    AuditLogModel,
    BlockedSlotModel,
    BusinessHoursModel,
    BusinessSettingModel,
    PaymentModel,
    RoleModel,
    ScheduleExceptionModel,
    UserModel,
    UserSessionModel,
)


class SqlScheduleRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def business_hours(self) -> list[BusinessHours]:
        rows = self._s.scalars(
            select(BusinessHoursModel).order_by(BusinessHoursModel.weekday, BusinessHoursModel.opens_at)
        )
        return [BusinessHours(r.id, r.weekday, r.opens_at, r.closes_at) for r in rows]

    def replace_business_hours(self, hours: Sequence[BusinessHours]) -> None:
        self._s.execute(delete(BusinessHoursModel))
        self._s.add_all(
            BusinessHoursModel(weekday=h.weekday, opens_at=h.opens_at, closes_at=h.closes_at) for h in hours
        )
        self._s.flush()

    def exceptions_between(self, start: date, end: date) -> list[ScheduleException]:
        rows = self._s.scalars(
            select(ScheduleExceptionModel)
            .where(ScheduleExceptionModel.day >= start, ScheduleExceptionModel.day <= end)
            .order_by(ScheduleExceptionModel.day)
        )
        return [ScheduleException(r.id, r.day, r.closed, r.opens_at, r.closes_at, r.reason) for r in rows]

    def exceptions_page(self, *, start: date, offset: int, limit: int) -> tuple[list[ScheduleException], int]:
        cond = ScheduleExceptionModel.day >= start
        total = self._s.scalar(select(func.count(ScheduleExceptionModel.id)).where(cond)) or 0
        rows = self._s.scalars(
            select(ScheduleExceptionModel)
            .where(cond)
            .order_by(ScheduleExceptionModel.day, ScheduleExceptionModel.id)
            .offset(offset)
            .limit(limit)
        )
        items = [ScheduleException(r.id, r.day, r.closed, r.opens_at, r.closes_at, r.reason) for r in rows]
        return items, int(total)

    def add_exception(self, exc: ScheduleException) -> ScheduleException:
        m = ScheduleExceptionModel(
            day=exc.day,
            closed=exc.closed,
            opens_at=None if exc.closed else exc.opens_at,
            closes_at=None if exc.closed else exc.closes_at,
            reason=exc.reason,
        )
        self._s.add(m)
        self._s.flush()
        return ScheduleException(m.id, m.day, m.closed, m.opens_at, m.closes_at, m.reason)

    def delete_exception(self, exception_id: int) -> bool:
        res = self._s.execute(delete(ScheduleExceptionModel).where(ScheduleExceptionModel.id == exception_id))
        return bool(res.rowcount)  # type: ignore[attr-defined]

    def blocks_between(self, window: TimeRange) -> list[BlockedSlot]:
        rows = self._s.scalars(
            select(BlockedSlotModel)
            .where(BlockedSlotModel.starts_at < window.end, BlockedSlotModel.ends_at > window.start)
            .order_by(BlockedSlotModel.starts_at)
        )
        return [BlockedSlot(r.id, r.starts_at, r.ends_at, r.resource_id, r.reason, r.created_by) for r in rows]

    def add_block(self, block: BlockedSlot) -> BlockedSlot:
        m = BlockedSlotModel(
            starts_at=block.starts_at,
            ends_at=block.ends_at,
            resource_id=block.resource_id,
            reason=block.reason,
            created_by=block.created_by,
        )
        self._s.add(m)
        self._s.flush()
        return BlockedSlot(m.id, m.starts_at, m.ends_at, m.resource_id, m.reason, m.created_by)

    def delete_block(self, block_id: int) -> bool:
        res = self._s.execute(delete(BlockedSlotModel).where(BlockedSlotModel.id == block_id))
        return bool(res.rowcount)  # type: ignore[attr-defined]


def _to_payment(m: PaymentModel) -> Payment:
    return Payment(
        m.id,
        m.appointment_id,
        m.amount,
        PaymentMethod(m.method),
        PaymentStatus(m.status),
        m.paid_at,
        m.reference,
        m.created_by,
        m.created_at,
    )


class SqlPaymentRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def get(self, payment_id: int) -> Payment | None:
        m = self._s.get(PaymentModel, payment_id)
        return _to_payment(m) if m else None

    def add(self, p: Payment) -> Payment:
        m = PaymentModel(
            appointment_id=p.appointment_id,
            amount=p.amount,
            method=p.method.value,
            status=p.status.value,
            paid_at=p.paid_at,
            reference=p.reference,
            created_by=p.created_by,
        )
        self._s.add(m)
        self._s.flush()
        return _to_payment(m)

    def update(self, p: Payment) -> None:
        m = self._s.get(PaymentModel, p.id)
        assert m is not None
        m.amount, m.method, m.status = p.amount, p.method.value, p.status.value
        m.paid_at, m.reference = p.paid_at, p.reference
        self._s.flush()

    def for_appointment(self, appointment_id: int) -> list[Payment]:
        rows = self._s.scalars(
            select(PaymentModel).where(PaymentModel.appointment_id == appointment_id).order_by(PaymentModel.created_at)
        )
        return [_to_payment(m) for m in rows]


class SqlSettingsRepository:
    """Configuración como pares clave/valor JSONB. Las claves ausentes toman el valor por defecto."""

    def __init__(self, session: Session) -> None:
        self._s = session

    def load(self) -> BusinessSettings:
        stored = {r.key: r.value for r in self._s.scalars(select(BusinessSettingModel))}
        defaults = BusinessSettings()
        values: dict[str, Any] = {}
        for f in fields(BusinessSettings):
            values[f.name] = stored.get(f.name, getattr(defaults, f.name))
        values["confirmation_mode"] = ConfirmationMode(values["confirmation_mode"])
        return BusinessSettings(**values)

    def save(self, settings: BusinessSettings) -> None:
        data = asdict(settings)
        data["confirmation_mode"] = settings.confirmation_mode.value
        existing = {r.key: r for r in self._s.scalars(select(BusinessSettingModel))}
        for key, value in data.items():
            if key in existing:
                existing[key].value = value
            else:
                self._s.add(BusinessSettingModel(key=key, value=value))
        self._s.flush()


def _to_user(m: UserModel) -> User:
    return User(
        m.id,
        m.email,
        m.full_name,
        Role(m.role.code),
        m.password_hash,
        m.active,
        m.failed_login_count,
        m.locked_until,
        m.last_login_at,
    )


class SqlUserRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def get(self, user_id: int) -> User | None:
        m = self._s.get(UserModel, user_id)
        return _to_user(m) if m else None

    def get_by_email(self, email: str) -> User | None:
        m = self._s.scalar(select(UserModel).where(func.lower(UserModel.email) == email.lower()))
        return _to_user(m) if m else None

    def _role_id(self, role: Role) -> int:
        rid = self._s.scalar(select(RoleModel.id).where(RoleModel.code == role.value))
        if rid is None:
            r = RoleModel(code=role.value, name=role.value.capitalize())
            self._s.add(r)
            self._s.flush()
            rid = r.id
        return rid

    def add(self, u: User) -> User:
        m = UserModel(
            email=u.email,
            full_name=u.full_name,
            password_hash=u.password_hash,
            role_id=self._role_id(u.role),
            active=u.active,
        )
        self._s.add(m)
        self._s.flush()
        self._s.refresh(m)
        return _to_user(m)

    def update(self, u: User) -> None:
        m = self._s.get(UserModel, u.id)
        assert m is not None
        m.full_name, m.password_hash, m.active = u.full_name, u.password_hash, u.active
        m.failed_login_count, m.locked_until, m.last_login_at = u.failed_login_count, u.locked_until, u.last_login_at
        if m.role.code != u.role.value:
            m.role_id = self._role_id(u.role)
        self._s.flush()

    def count(self) -> int:
        return int(self._s.scalar(select(func.count(UserModel.id))) or 0)


class SqlSessionRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def add(self, user_id: int, token_hash: str, expires_at: datetime) -> None:
        self._s.add(UserSessionModel(user_id=user_id, token_hash=token_hash, expires_at=expires_at))
        self._s.flush()

    def find_user_id(self, token_hash: str, now: datetime) -> int | None:
        return self._s.scalar(
            select(UserSessionModel.user_id).where(
                UserSessionModel.token_hash == token_hash, UserSessionModel.expires_at > now
            )
        )

    def delete(self, token_hash: str) -> None:
        self._s.execute(delete(UserSessionModel).where(UserSessionModel.token_hash == token_hash))

    def delete_for_user(self, user_id: int, *, except_hash: str | None = None) -> None:
        stmt = delete(UserSessionModel).where(UserSessionModel.user_id == user_id)
        if except_hash:
            stmt = stmt.where(UserSessionModel.token_hash != except_hash)
        self._s.execute(stmt)


def _jsonable(details: dict[str, Any]) -> dict[str, Any]:
    return {k: str(v) if isinstance(v, Decimal | datetime | date) else v for k, v in details.items()}


class SqlAuditLogRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def add(
        self, *, actor_user_id: int | None, action: str, entity: str, entity_id: str | None, details: dict[str, Any]
    ) -> None:
        self._s.add(
            AuditLogModel(
                actor_user_id=actor_user_id,
                action=action,
                entity=entity,
                entity_id=entity_id,
                details=_jsonable(details),
            )
        )
