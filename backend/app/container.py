"""Composition root: único lugar donde se instancian implementaciones concretas.

Los casos de uso reciben abstracciones (puertos); aquí se decide qué implementación usar.
Para tests se puede construir un Container con otra configuración (p. ej. otra base).
"""

from __future__ import annotations

from app.application.auth import AuthService
from app.application.availability import AvailabilityQuery
from app.application.booking import (
    ChangeAppointmentStatus,
    CreateManualAppointment,
    CreateOnlineBooking,
    ManagementLinks,
    RescheduleAppointment,
    UpdateInternalNotes,
)
from app.application.catalog import CatalogService
from app.application.customers import CustomerService
from app.application.exports import CsvExporter
from app.application.payments import PaymentService
from app.application.ports import Clock
from app.application.schedule import ScheduleService
from app.application.settings_service import SettingsService
from app.infrastructure.config import AppConfig
from app.infrastructure.db.queries import SqlAdminQueries
from app.infrastructure.db.session import build_engine, build_session_factory
from app.infrastructure.db.uow import SqlAlchemyUnitOfWorkFactory
from app.infrastructure.notifications.whatsapp import ManualWhatsAppMessenger
from app.infrastructure.security.crypto import Argon2PasswordHasher, HmacTokenService, SystemClock
from app.infrastructure.security.rate_limit import SlidingWindowRateLimiter
from app.infrastructure.storage.images import DatabaseImageStorage, LocalImageStorage


class Container:
    def __init__(self, config: AppConfig, *, clock: Clock | None = None) -> None:
        self.config = config
        self.engine = build_engine(config.database_url)
        self.session_factory = build_session_factory(self.engine)
        self.uow_factory = SqlAlchemyUnitOfWorkFactory(self.session_factory)

        self.clock: Clock = clock or SystemClock()
        self.hasher = Argon2PasswordHasher()
        self.tokens = HmacTokenService(config.token_pepper)
        self.rate_limiter = SlidingWindowRateLimiter()
        max_bytes = config.max_upload_mb * 1024 * 1024
        self.images: LocalImageStorage | DatabaseImageStorage = (
            DatabaseImageStorage(self.session_factory, config.media_url, max_bytes)
            if config.media_storage == "database"
            else LocalImageStorage(config.media_dir, config.media_url, max_bytes)
        )
        self.messenger = ManualWhatsAppMessenger()
        self.queries = SqlAdminQueries(self.session_factory, self.clock)

        uow, clk, tok = self.uow_factory, self.clock, self.tokens
        self.availability = AvailabilityQuery(uow, clk)
        self.create_online_booking = CreateOnlineBooking(uow, clk, tok)
        self.create_manual_appointment = CreateManualAppointment(uow, clk, tok)
        self.reschedule = RescheduleAppointment(uow, clk)
        self.change_status = ChangeAppointmentStatus(uow, clk)
        self.update_notes = UpdateInternalNotes(uow)
        self.links = ManagementLinks(uow, clk, tok)
        self.catalog = CatalogService(uow)
        self.schedule = ScheduleService(uow)
        self.customers = CustomerService(uow)
        self.payments = PaymentService(uow, clk)
        self.settings = SettingsService(uow)
        self.auth = AuthService(uow, clk, self.hasher, tok)
        self.exporter = CsvExporter(self.queries)

    def dispose(self) -> None:
        self.engine.dispose()
