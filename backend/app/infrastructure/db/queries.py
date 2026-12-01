"""Implementación SQL del lado de lectura del panel (ver app.application.queries)."""

from __future__ import annotations

import re
import unicodedata
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, Select, and_, case, func, or_, select
from sqlalchemy.orm import Session, sessionmaker

from app.application.ports import Clock
from app.application.queries import (
    AppointmentFilters,
    AppointmentQuickFilter,
    AppointmentSort,
    CustomerFilters,
    CustomerQuickFilter,
    CustomerSort,
    Page,
    PaymentFilters,
)
from app.infrastructure.db.models import (
    AllocationModel,
    AppointmentModel,
    AuditLogModel,
    CustomerModel,
    ManagementTokenModel,
    PaymentModel,
    ResourceModel,
    StatusHistoryModel,
    UserModel,
)
from app.infrastructure.db.repositories.operations import SqlSettingsRepository

_ACTIVE = ("pending", "confirmed", "in_progress", "completed")


def _money(v: Decimal | None) -> str | None:
    return None if v is None else f"{v:.2f}"


def _like(q: str) -> str:
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


# Búsqueda insensible a mayúsculas y tildes sin depender de la extensión `unaccent`:
# el texto buscado se normaliza en Python y la columna con translate() en PostgreSQL.
_ACCENTED = "áàäâãéèëêíìïîóòöôõúùüûñç"
_PLAIN = "aaaaaeeeeiiiiooooouuuunc"


def fold_text(text: str) -> str:
    """Minúsculas y sin diacríticos (equivalente en Python de `_fold`)."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def _fold(expr: Any) -> ColumnElement[str]:
    return func.translate(func.lower(expr), _ACCENTED, _PLAIN)


def _name_matches(q: str) -> list[ColumnElement[bool]]:
    pattern = _like(fold_text(q.strip()))
    first, last = CustomerModel.first_name, CustomerModel.last_name
    return [
        _fold(func.concat(first, " ", last)).like(pattern),
        _fold(func.concat(last, " ", first)).like(pattern),
    ]


class SqlAdminQueries:
    def __init__(self, session_factory: sessionmaker[Session], clock: Clock) -> None:
        self._sf = session_factory
        self._clock = clock

    # ------------------------------------------------------------------ helpers
    def _tz(self, s: Session) -> ZoneInfo:
        return ZoneInfo(SqlSettingsRepository(s).load().timezone)

    @staticmethod
    def _day_start(d: date, tz: ZoneInfo) -> datetime:
        return datetime.combine(d, time.min, tzinfo=tz)

    def _today(self, tz: ZoneInfo) -> tuple[datetime, datetime]:
        """[inicio, fin) del día actual en la zona del negocio."""
        start = self._day_start(self._clock.now().astimezone(tz).date(), tz)
        return start, start + timedelta(days=1)

    def _resources_by_appointment(self, s: Session, ids: list[int]) -> dict[int, list[tuple[int, str, str]]]:
        if not ids:
            return {}
        rows = s.execute(
            select(AllocationModel.appointment_id, ResourceModel.id, ResourceModel.name, ResourceModel.kind)
            .join(ResourceModel, ResourceModel.id == AllocationModel.resource_id)
            .where(AllocationModel.appointment_id.in_(ids))
            .order_by(AllocationModel.active.desc(), AllocationModel.id.desc())
        )
        out: dict[int, list[tuple[int, str, str]]] = {}
        for aid, rid, name, kind in rows:
            lst = out.setdefault(aid, [])
            if all(r[0] != rid for r in lst):
                lst.append((rid, name, kind))
        return out

    def _paid_totals(self, s: Session, ids: list[int]) -> dict[int, Decimal]:
        if not ids:
            return {}
        rows = s.execute(
            select(PaymentModel.appointment_id, func.sum(PaymentModel.amount))
            .where(PaymentModel.appointment_id.in_(ids), PaymentModel.status == "paid")
            .group_by(PaymentModel.appointment_id)
        )
        return {aid: total for aid, total in rows}

    def _appointment_row(
        self, m: AppointmentModel, c: CustomerModel, resources: list[tuple[int, str, str]], paid: Decimal | None
    ) -> dict[str, Any]:
        return {
            "id": m.id,
            "code": m.code,
            "starts_at": m.starts_at,
            "ends_at": m.ends_at,
            "status": m.status,
            "source": m.source,
            "service_id": m.service_id,
            "service_name": m.service_name_snapshot,
            "duration_minutes": m.duration_minutes_snapshot,
            "buffer_minutes": m.buffer_minutes,
            "price": _money(m.price_snapshot),
            "customer_id": c.id,
            "customer_name": f"{c.first_name} {c.last_name}",
            "customer_phone": c.phone,
            "customer_email": c.email,
            "customer_notes": m.customer_notes,
            "internal_notes": m.internal_notes,
            "resources": [r[1] for r in resources],
            "resource_ids": [r[0] for r in resources],
            "paid_total": _money(paid or Decimal("0")),
            "created_at": m.created_at,
        }

    # ------------------------------------------------------------- appointments
    def _appointment_stmt(self, f: AppointmentFilters, tz: ZoneInfo) -> Select[Any]:
        stmt = select(AppointmentModel, CustomerModel).join(
            CustomerModel, CustomerModel.id == AppointmentModel.customer_id
        )
        if f.date_from:
            stmt = stmt.where(AppointmentModel.starts_at >= self._day_start(f.date_from, tz))
        if f.date_to:
            stmt = stmt.where(AppointmentModel.starts_at < self._day_start(f.date_to + timedelta(days=1), tz))
        if f.service_id:
            stmt = stmt.where(AppointmentModel.service_id == f.service_id)
        if f.status:
            stmt = stmt.where(AppointmentModel.status == f.status.value)
        if f.customer_id:
            stmt = stmt.where(AppointmentModel.customer_id == f.customer_id)
        if f.resource_id:
            stmt = stmt.where(
                AppointmentModel.id.in_(
                    select(AllocationModel.appointment_id).where(AllocationModel.resource_id == f.resource_id)
                )
            )
        if f.quick is not None:
            A = AppointmentModel
            start, end = self._today(tz)
            if f.quick is AppointmentQuickFilter.CREATED_TODAY:
                stmt = stmt.where(A.created_at >= start, A.created_at < end)
            elif f.quick is AppointmentQuickFilter.TODAY:
                stmt = stmt.where(A.starts_at >= start, A.starts_at < end)
            elif f.quick is AppointmentQuickFilter.UPCOMING:
                stmt = stmt.where(A.starts_at >= self._clock.now(), A.status.in_(("pending", "confirmed")))
            elif f.quick is AppointmentQuickFilter.PENDING:
                stmt = stmt.where(A.status == "pending")
        if f.q and f.q.strip():
            q = f.q.strip()
            digits = re.sub(r"\D", "", q)
            conds = [AppointmentModel.code.ilike(_like(q.upper())), *_name_matches(q)]
            if len(digits) >= 3:
                conds.append(CustomerModel.phone.like(_like(digits)))
            stmt = stmt.where(or_(*conds))
        return stmt

    @staticmethod
    def _appointment_order(sort: AppointmentSort) -> tuple[Any, ...]:
        A = AppointmentModel
        # Criterio secundario estable (id) para que la paginación no repita ni saltee filas.
        return {
            AppointmentSort.CREATED_DESC: (A.created_at.desc(), A.id.desc()),
            AppointmentSort.CREATED_ASC: (A.created_at.asc(), A.id.asc()),
            AppointmentSort.STARTS_ASC: (A.starts_at.asc(), A.id.asc()),
            AppointmentSort.STARTS_DESC: (A.starts_at.desc(), A.id.desc()),
        }[sort]

    def appointments(self, filters: AppointmentFilters) -> Page:
        page_size = max(1, min(filters.page_size, 500))
        page = max(1, filters.page)
        with self._sf() as s:
            tz = self._tz(s)
            base = self._appointment_stmt(filters, tz)
            total = s.scalar(select(func.count()).select_from(base.subquery())) or 0
            rows = s.execute(
                base.order_by(*self._appointment_order(filters.sort)).limit(page_size).offset((page - 1) * page_size)
            ).all()
            ids = [m.id for m, _ in rows]
            res = self._resources_by_appointment(s, ids)
            paid = self._paid_totals(s, ids)
            items = [self._appointment_row(m, c, res.get(m.id, []), paid.get(m.id)) for m, c in rows]
            return Page(items, int(total), page, page_size)

    def appointment_detail(self, appointment_id: int) -> dict[str, Any] | None:
        with self._sf() as s:
            row = s.execute(
                select(AppointmentModel, CustomerModel)
                .join(CustomerModel, CustomerModel.id == AppointmentModel.customer_id)
                .where(AppointmentModel.id == appointment_id)
            ).first()
            if row is None:
                return None
            m, c = row
            res = self._resources_by_appointment(s, [m.id])
            paid = self._paid_totals(s, [m.id])
            data = self._appointment_row(m, c, res.get(m.id, []), paid.get(m.id))
            history = s.execute(
                select(StatusHistoryModel, UserModel.full_name)
                .outerjoin(UserModel, UserModel.id == StatusHistoryModel.changed_by)
                .where(StatusHistoryModel.appointment_id == m.id)
                .order_by(StatusHistoryModel.changed_at, StatusHistoryModel.id)
            ).all()
            data["history"] = [
                {
                    "from_status": h.from_status,
                    "to_status": h.to_status,
                    "source": h.source,
                    "note": h.note,
                    "changed_at": h.changed_at,
                    "changed_by": name,
                }
                for h, name in history
            ]
            payments = s.scalars(
                select(PaymentModel).where(PaymentModel.appointment_id == m.id).order_by(PaymentModel.created_at)
            ).all()
            data["payments"] = [
                {
                    "id": p.id,
                    "amount": _money(p.amount),
                    "method": p.method,
                    "status": p.status,
                    "paid_at": p.paid_at,
                    "reference": p.reference,
                    "created_at": p.created_at,
                }
                for p in payments
            ]
            data["cancelled_at"] = m.cancelled_at
            data["cancellation_reason"] = m.cancellation_reason
            data["has_active_link"] = bool(
                s.scalar(
                    select(func.count(ManagementTokenModel.id)).where(
                        ManagementTokenModel.appointment_id == m.id,
                        ManagementTokenModel.revoked_at.is_(None),
                        ManagementTokenModel.expires_at > func.now(),
                    )
                )
            )
            return data

    # ----------------------------------------------------------------- customers
    def _customer_stats(self) -> Any:
        A = AppointmentModel
        return (
            select(
                A.customer_id.label("cid"),
                func.count().filter(A.status == "completed").label("completed"),
                func.count().label("total"),
                func.max(A.starts_at).filter(A.status == "completed").label("last"),
                func.max(A.created_at).label("last_booking"),
            )
            .group_by(A.customer_id)
            .subquery()
        )

    @staticmethod
    def _customer_row(
        c: CustomerModel, completed: int | None, total: int | None, last: Any, last_booking: Any
    ) -> dict[str, Any]:
        return {
            "id": c.id,
            "first_name": c.first_name,
            "last_name": c.last_name,
            "phone": c.phone,
            "email": c.email,
            "admin_notes": c.admin_notes,
            "completed_sessions": completed or 0,
            "total_appointments": total or 0,
            "last_visit": last,
            "last_booking_at": last_booking,
            "created_at": c.created_at,
        }

    def customers(self, filters: CustomerFilters) -> Page:
        page_size = max(1, min(filters.page_size, 500))
        page = max(1, filters.page)
        stats = self._customer_stats()
        C = CustomerModel
        stmt = select(C, stats.c.completed, stats.c.total, stats.c.last, stats.c.last_booking).outerjoin(
            stats, stats.c.cid == C.id
        )
        q = (filters.q or "").strip()
        if q:
            digits = re.sub(r"\D", "", q)
            conds = [*_name_matches(q), C.email.ilike(_like(q))]
            if len(digits) >= 3:
                conds.append(C.phone.like(_like(digits)))
            stmt = stmt.where(or_(*conds))
        order: tuple[Any, ...] = {
            CustomerSort.CREATED_DESC: (C.created_at.desc(), C.id.desc()),
            CustomerSort.CREATED_ASC: (C.created_at.asc(), C.id.asc()),
            CustomerSort.LAST_BOOKING: (stats.c.last_booking.desc().nulls_last(), C.id.desc()),
            CustomerSort.NAME_ASC: (_fold(C.last_name).asc(), _fold(C.first_name).asc(), C.id.asc()),
            CustomerSort.NAME_DESC: (_fold(C.last_name).desc(), _fold(C.first_name).desc(), C.id.desc()),
        }[filters.sort]
        with self._sf() as s:
            if filters.quick is not None:
                start, end = self._today(self._tz(s))
                if filters.quick is CustomerQuickFilter.REGISTERED_TODAY:
                    stmt = stmt.where(C.created_at >= start, C.created_at < end)
                elif filters.quick is CustomerQuickFilter.BOOKED_TODAY:
                    stmt = stmt.where(
                        C.id.in_(
                            select(AppointmentModel.customer_id).where(
                                AppointmentModel.created_at >= start, AppointmentModel.created_at < end
                            )
                        )
                    )
            total = s.scalar(select(func.count()).select_from(stmt.subquery())) or 0
            rows = s.execute(stmt.order_by(*order).limit(page_size).offset((page - 1) * page_size)).all()
            items = [self._customer_row(*row) for row in rows]
            return Page(items, int(total), page, page_size)

    def customer_detail(self, customer_id: int) -> dict[str, Any] | None:
        """Ficha del cliente. El historial de turnos se pide paginado a `appointments(customer_id=…)`."""
        stats = self._customer_stats()
        with self._sf() as s:
            row = s.execute(
                select(CustomerModel, stats.c.completed, stats.c.total, stats.c.last, stats.c.last_booking)
                .outerjoin(stats, stats.c.cid == CustomerModel.id)
                .where(CustomerModel.id == customer_id)
            ).first()
            return None if row is None else self._customer_row(*row)

    # ------------------------------------------------------------------ payments
    def payments(self, filters: PaymentFilters) -> Page:
        page_size = max(1, min(filters.page_size, 500))
        page = max(1, filters.page)
        with self._sf() as s:
            tz = self._tz(s)
            ref_date = func.coalesce(PaymentModel.paid_at, PaymentModel.created_at)
            stmt = (
                select(PaymentModel, AppointmentModel, CustomerModel)
                .join(AppointmentModel, AppointmentModel.id == PaymentModel.appointment_id)
                .join(CustomerModel, CustomerModel.id == AppointmentModel.customer_id)
            )
            if filters.date_from:
                stmt = stmt.where(ref_date >= self._day_start(filters.date_from, tz))
            if filters.date_to:
                stmt = stmt.where(ref_date < self._day_start(filters.date_to + timedelta(days=1), tz))
            if filters.method:
                stmt = stmt.where(PaymentModel.method == filters.method.value)
            if filters.status:
                stmt = stmt.where(PaymentModel.status == filters.status.value)
            if filters.q and filters.q.strip():
                q = filters.q.strip()
                stmt = stmt.where(
                    or_(
                        AppointmentModel.code.ilike(_like(q.upper())),
                        func.concat(CustomerModel.first_name, " ", CustomerModel.last_name).ilike(_like(q)),
                        PaymentModel.reference.ilike(_like(q)),
                    )
                )
            total = s.scalar(select(func.count()).select_from(stmt.subquery())) or 0
            filtered = stmt.with_only_columns(PaymentModel.status, PaymentModel.amount).subquery()
            sums = s.execute(
                select(
                    func.coalesce(func.sum(case((filtered.c.status == "paid", filtered.c.amount))), 0),
                    func.coalesce(func.sum(case((filtered.c.status == "pending", filtered.c.amount))), 0),
                )
            ).one()
            rows = s.execute(stmt.order_by(ref_date.desc()).limit(page_size).offset((page - 1) * page_size)).all()
            items = [
                {
                    "id": p.id,
                    "appointment_id": a.id,
                    "appointment_code": a.code,
                    "service_name": a.service_name_snapshot,
                    "customer_name": f"{c.first_name} {c.last_name}",
                    "amount": _money(p.amount),
                    "method": p.method,
                    "status": p.status,
                    "paid_at": p.paid_at,
                    "reference": p.reference,
                    "created_at": p.created_at,
                    "appointment_starts_at": a.starts_at,
                }
                for p, a, c in rows
            ]
            totals = {"paid": _money(Decimal(sums[0])), "pending": _money(Decimal(sums[1]))}
            return Page(items, int(total), page, page_size, totals)

    # ----------------------------------------------------------------- dashboard
    def dashboard(self, period_days: int) -> dict[str, Any]:
        period_days = max(7, min(period_days, 365))
        with self._sf() as s:
            tz = self._tz(s)
            now = self._clock.now().astimezone(tz)
            today_start = self._day_start(now.date(), tz)
            tomorrow = today_start + timedelta(days=1)
            period_start = today_start - timedelta(days=period_days - 1)
            A = AppointmentModel

            def count(*conds: Any) -> int:
                return int(s.scalar(select(func.count(A.id)).where(and_(*conds))) or 0)

            today = count(A.starts_at >= today_start, A.starts_at < tomorrow, A.status.in_(_ACTIVE))
            pending = count(A.status == "pending", A.starts_at >= now)
            confirmed = count(A.status == "confirmed", A.starts_at >= now)
            in_period = (A.starts_at >= period_start, A.starts_at < tomorrow)
            created_in_period = (A.created_at >= period_start, A.created_at < tomorrow)
            completed = count(A.status == "completed", *in_period)
            cancelled = count(A.status == "cancelled", *in_period)
            no_show = count(A.status == "no_show", *in_period)
            customers = int(s.scalar(select(func.count(CustomerModel.id))) or 0)

            top = s.execute(
                select(A.service_name_snapshot, func.count(A.id).label("n"))
                .where(A.status != "cancelled", *created_in_period)
                .group_by(A.service_name_snapshot)
                .order_by(func.count(A.id).desc())
                .limit(6)
            ).all()

            # Gráfico y ranking: reservas REGISTRADAS en el período (fecha de creación), incluidas las futuras.
            local_day = func.date(func.timezone(str(tz), A.created_at))
            per_day_rows = s.execute(
                select(local_day.label("d"), func.count(A.id)).where(*created_in_period).group_by("d")
            ).all()
            per_day_map = {d: n for d, n in per_day_rows}
            series = [
                {
                    "date": (period_start + timedelta(days=i)).date().isoformat(),
                    "count": int(per_day_map.get((period_start + timedelta(days=i)).date(), 0)),
                }
                for i in range(period_days)
            ]

            paid_ref = func.coalesce(PaymentModel.paid_at, PaymentModel.created_at)
            paid = (
                s.scalar(
                    select(func.coalesce(func.sum(PaymentModel.amount), 0)).where(
                        PaymentModel.status == "paid", paid_ref >= period_start, paid_ref < tomorrow
                    )
                )
                or 0
            )
            pending_amount = (
                s.scalar(
                    select(func.coalesce(func.sum(PaymentModel.amount), 0)).where(PaymentModel.status == "pending")
                )
                or 0
            )

            upcoming_rows = s.execute(
                select(A, CustomerModel)
                .join(CustomerModel, CustomerModel.id == A.customer_id)
                .where(A.starts_at >= now, A.status.in_(("pending", "confirmed")))
                .order_by(A.starts_at)
                .limit(8)
            ).all()
            ids = [m.id for m, _ in upcoming_rows]
            res = self._resources_by_appointment(s, ids)
            upcoming = [self._appointment_row(m, c, res.get(m.id, []), None) for m, c in upcoming_rows]

            return {
                "period_days": period_days,
                "today": today,
                "pending": pending,
                "confirmed_upcoming": confirmed,
                "completed": completed,
                "cancelled": cancelled,
                "no_show": no_show,
                "customers": customers,
                "top_services": [{"name": n, "count": c} for n, c in top],
                "series": series,
                "revenue_paid": _money(Decimal(paid)),
                "revenue_pending": _money(Decimal(pending_amount)),
                "upcoming": upcoming,
            }

    # --------------------------------------------------------------------- audit
    def audit_logs(self, page: int, page_size: int) -> Page:
        page_size = max(1, min(page_size, 200))
        page = max(1, page)
        with self._sf() as s:
            total = s.scalar(select(func.count(AuditLogModel.id))) or 0
            rows = s.execute(
                select(AuditLogModel, UserModel.full_name)
                .outerjoin(UserModel, UserModel.id == AuditLogModel.actor_user_id)
                .order_by(AuditLogModel.created_at.desc())
                .limit(page_size)
                .offset((page - 1) * page_size)
            ).all()
            items = [
                {
                    "id": a.id,
                    "action": a.action,
                    "entity": a.entity,
                    "entity_id": a.entity_id,
                    "details": a.details,
                    "actor": name,
                    "created_at": a.created_at,
                }
                for a, name in rows
            ]
            return Page(items, int(total), page, page_size)
