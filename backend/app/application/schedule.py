"""Configuración de horarios, excepciones y bloqueos."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime, time

from app.application.ports import UnitOfWorkFactory
from app.domain.errors import NotFoundError, ValidationError
from app.domain.scheduling import BlockedSlot, BusinessHours, ScheduleException, windows_overlap
from app.domain.time import LocalTimeWindow, TimeRange


class ScheduleService:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    def business_hours(self) -> list[BusinessHours]:
        with self._uow_factory() as uow:
            return uow.schedule.business_hours()

    def replace_business_hours(
        self, hours: Sequence[tuple[int, time, time]], actor_user_id: int
    ) -> list[BusinessHours]:
        by_day: dict[int, list[tuple[time, time]]] = {}
        for weekday, opens, closes in hours:
            if not 0 <= weekday <= 6:
                raise ValidationError("Día de la semana inválido.")
            LocalTimeWindow(opens, closes)  # valida apertura < cierre
            by_day.setdefault(weekday, []).append((opens, closes))
        for windows in by_day.values():
            if windows_overlap(windows):
                raise ValidationError("Hay franjas superpuestas en un mismo día.")
        rows = [BusinessHours(None, d, o, c) for d, o, c in hours]
        with self._uow_factory() as uow:
            uow.schedule.replace_business_hours(rows)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="schedule.hours",
                entity="business_hours",
                entity_id=None,
                details={"windows": len(rows)},
            )
            uow.commit()
            return uow.schedule.business_hours()

    def exceptions(self, start: date, end: date) -> list[ScheduleException]:
        with self._uow_factory() as uow:
            return uow.schedule.exceptions_between(start, end)

    def exceptions_page(self, start: date, page: int, page_size: int) -> tuple[list[ScheduleException], int]:
        """Feriados y días especiales desde `start`, ordenados por fecha y paginados en la base."""
        page, page_size = max(1, page), max(1, min(page_size, 100))
        with self._uow_factory() as uow:
            return uow.schedule.exceptions_page(start=start, offset=(page - 1) * page_size, limit=page_size)

    def add_exception(self, exc: ScheduleException, actor_user_id: int) -> ScheduleException:
        if not exc.closed:
            if not (exc.opens_at and exc.closes_at):
                raise ValidationError("Indicá el horario especial o marcá el día como cerrado.")
            LocalTimeWindow(exc.opens_at, exc.closes_at)
        with self._uow_factory() as uow:
            saved = uow.schedule.add_exception(exc)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="schedule.exception.add",
                entity="schedule_exception",
                entity_id=str(saved.id),
                details={"day": exc.day.isoformat(), "closed": exc.closed},
            )
            uow.commit()
            return saved

    def delete_exception(self, exception_id: int, actor_user_id: int) -> None:
        with self._uow_factory() as uow:
            if not uow.schedule.delete_exception(exception_id):
                raise NotFoundError("La excepción no existe.")
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="schedule.exception.delete",
                entity="schedule_exception",
                entity_id=str(exception_id),
                details={},
            )
            uow.commit()

    def blocks(self, start: datetime, end: datetime) -> list[BlockedSlot]:
        with self._uow_factory() as uow:
            return uow.schedule.blocks_between(TimeRange(start, end))

    def add_block(self, block: BlockedSlot, actor_user_id: int) -> BlockedSlot:
        TimeRange(block.starts_at, block.ends_at)
        with self._uow_factory() as uow:
            if block.resource_id is not None and uow.resources.get(block.resource_id) is None:
                raise ValidationError("El recurso no existe.")
            block.created_by = actor_user_id
            saved = uow.schedule.add_block(block)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="schedule.block.add",
                entity="blocked_slot",
                entity_id=str(saved.id),
                details={"start": block.starts_at.isoformat(), "end": block.ends_at.isoformat()},
            )
            uow.commit()
            return saved

    def delete_block(self, block_id: int, actor_user_id: int) -> None:
        with self._uow_factory() as uow:
            if not uow.schedule.delete_block(block_id):
                raise NotFoundError("El bloqueo no existe.")
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="schedule.block.delete",
                entity="blocked_slot",
                entity_id=str(block_id),
                details={},
            )
            uow.commit()
