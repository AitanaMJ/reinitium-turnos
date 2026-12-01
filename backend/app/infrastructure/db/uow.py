from __future__ import annotations

from types import TracebackType

from sqlalchemy.orm import Session, sessionmaker

from app.domain.repositories import (
    AppointmentRepository,
    AuditLogRepository,
    CategoryRepository,
    CustomerRepository,
    ManagementTokenRepository,
    PaymentRepository,
    ResourceRepository,
    ScheduleRepository,
    ServiceRepository,
    SessionRepository,
    SettingsRepository,
    UserRepository,
)
from app.infrastructure.db.repositories.appointments import (
    SqlAppointmentRepository,
    SqlCustomerRepository,
    SqlManagementTokenRepository,
)
from app.infrastructure.db.repositories.catalog import (
    SqlCategoryRepository,
    SqlResourceRepository,
    SqlServiceRepository,
)
from app.infrastructure.db.repositories.operations import (
    SqlAuditLogRepository,
    SqlPaymentRepository,
    SqlScheduleRepository,
    SqlSessionRepository,
    SqlSettingsRepository,
    SqlUserRepository,
)


class SqlAlchemyUnitOfWork:
    """Una transacción por caso de uso. Sin `commit()` explícito, todo se revierte al salir."""

    session: Session
    services: ServiceRepository
    categories: CategoryRepository
    resources: ResourceRepository
    customers: CustomerRepository
    appointments: AppointmentRepository
    tokens: ManagementTokenRepository
    schedule: ScheduleRepository
    payments: PaymentRepository
    settings: SettingsRepository
    users: UserRepository
    sessions: SessionRepository
    audit: AuditLogRepository

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def __enter__(self) -> SqlAlchemyUnitOfWork:
        self.session = self._session_factory()
        s = self.session
        self.services = SqlServiceRepository(s)
        self.categories = SqlCategoryRepository(s)
        self.resources = SqlResourceRepository(s)
        self.customers = SqlCustomerRepository(s)
        self.appointments = SqlAppointmentRepository(s)
        self.tokens = SqlManagementTokenRepository(s)
        self.schedule = SqlScheduleRepository(s)
        self.payments = SqlPaymentRepository(s)
        self.settings = SqlSettingsRepository(s)
        self.users = SqlUserRepository(s)
        self.sessions = SqlSessionRepository(s)
        self.audit = SqlAuditLogRepository(s)
        return self

    def __exit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, tb: TracebackType | None
    ) -> None:
        try:
            self.session.rollback()
        finally:
            self.session.close()

    def commit(self) -> None:
        self.session.commit()

    def rollback(self) -> None:
        self.session.rollback()


class SqlAlchemyUnitOfWorkFactory:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def __call__(self) -> SqlAlchemyUnitOfWork:
        return SqlAlchemyUnitOfWork(self._session_factory)
