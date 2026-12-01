"""Casos de uso del catálogo: servicios, categorías y recursos."""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass, replace
from decimal import Decimal

from app.application.ports import UnitOfWorkFactory
from app.domain.catalog import Resource, ResourceKind, Service
from app.domain.errors import ConflictError, NotFoundError, ValidationError
from app.domain.repositories import ServiceCategory


def slugify(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")
    return slug or "servicio"


@dataclass(frozen=True, slots=True)
class ServiceInput:
    name: str
    description: str
    category_id: int | None
    duration_minutes: int | None
    price: Decimal | None
    buffer_minutes: int
    image_url: str | None
    active: bool
    online_booking: bool
    display_order: int
    # None = no se informa (panel simplificado): al crear se usan las reglas por defecto
    # (profesional asignado automáticamente, sin equipos extra) y al editar se conservan los actuales.
    requires_professional: bool | None = None
    resource_ids: list[int] | None = None


def _validate(data: ServiceInput) -> None:
    if not data.name.strip():
        raise ValidationError("El nombre es obligatorio.")
    if data.duration_minutes is not None and not 5 <= data.duration_minutes <= 480:
        raise ValidationError("La duración debe estar entre 5 y 480 minutos.")
    if data.price is not None and data.price < 0:
        raise ValidationError("El precio no puede ser negativo.")
    if not 0 <= data.buffer_minutes <= 120:
        raise ValidationError("El tiempo de preparación debe estar entre 0 y 120 minutos.")


class CatalogService:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    # --- Servicios -------------------------------------------------------
    def list_public(self) -> list[Service]:
        with self._uow_factory() as uow:
            return [s for s in uow.services.list() if s.active]

    def list_all(self) -> list[Service]:
        with self._uow_factory() as uow:
            return uow.services.list(include_inactive=True)

    def page(self, page: int, page_size: int) -> tuple[Sequence[Service], int]:
        """Listado paginado para el panel (incluye inactivos), resuelto con LIMIT/OFFSET en la base."""
        page, page_size = max(1, page), max(1, min(page_size, 100))
        with self._uow_factory() as uow:
            return uow.services.page(offset=(page - 1) * page_size, limit=page_size)

    def get(self, service_id: int) -> Service:
        with self._uow_factory() as uow:
            service = uow.services.get(service_id)
            if service is None:
                raise NotFoundError("El servicio no existe.")
            return service

    def _check_refs(self, uow, data: ServiceInput) -> None:  # type: ignore[no-untyped-def]
        if data.category_id is not None and uow.categories.get(data.category_id) is None:
            raise ValidationError("La categoría no existe.")
        for rid in data.resource_ids or []:
            res = uow.resources.get(rid)
            if res is None:
                raise ValidationError("Uno de los recursos indicados no existe.")
            if res.kind is ResourceKind.PROFESSIONAL:
                raise ValidationError("Los profesionales se asignan automáticamente; elegí sólo equipos o salas.")

    def create(self, data: ServiceInput, actor_user_id: int) -> Service:
        _validate(data)
        with self._uow_factory() as uow:
            self._check_refs(uow, data)
            base = slugify(data.name)
            slug, n = base, 2
            while uow.services.get_by_slug(slug) is not None:
                slug, n = f"{base}-{n}", n + 1
            service = uow.services.add(
                Service(
                    id=None,
                    slug=slug,
                    name=data.name.strip(),
                    description=data.description.strip(),
                    category_id=data.category_id,
                    duration_minutes=data.duration_minutes,
                    price=data.price,
                    buffer_minutes=data.buffer_minutes,
                    image_url=data.image_url,
                    active=data.active,
                    online_booking=data.online_booking,
                    display_order=data.display_order,
                    requires_professional=True if data.requires_professional is None else data.requires_professional,
                    resource_ids=list(dict.fromkeys(data.resource_ids or [])),
                )
            )
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="service.create",
                entity="service",
                entity_id=str(service.id),
                details={"name": service.name},
            )
            uow.commit()
            return service

    def update(self, service_id: int, data: ServiceInput, actor_user_id: int) -> Service:
        _validate(data)
        with self._uow_factory() as uow:
            current = uow.services.get(service_id)
            if current is None:
                raise NotFoundError("El servicio no existe.")
            self._check_refs(uow, data)
            updated = replace(
                current,
                name=data.name.strip(),
                description=data.description.strip(),
                category_id=data.category_id,
                duration_minutes=data.duration_minutes,
                price=data.price,
                buffer_minutes=data.buffer_minutes,
                image_url=data.image_url,
                active=data.active,
                online_booking=data.online_booking,
                display_order=data.display_order,
                requires_professional=(
                    current.requires_professional if data.requires_professional is None else data.requires_professional
                ),
                resource_ids=(
                    list(current.resource_ids) if data.resource_ids is None else list(dict.fromkeys(data.resource_ids))
                ),
            )
            uow.services.update(updated)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="service.update",
                entity="service",
                entity_id=str(service_id),
                details={"name": updated.name, "active": updated.active},
            )
            uow.commit()
            return updated

    def set_active(self, service_id: int, active: bool, actor_user_id: int) -> Service:
        """Desactivar no borra: el historial de turnos conserva su referencia y sus snapshots."""
        with self._uow_factory() as uow:
            service = uow.services.get(service_id)
            if service is None:
                raise NotFoundError("El servicio no existe.")
            service.active = active
            uow.services.update(service)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="service.activate" if active else "service.deactivate",
                entity="service",
                entity_id=str(service_id),
                details={},
            )
            uow.commit()
            return service

    # --- Categorías ------------------------------------------------------
    def categories(self) -> list[ServiceCategory]:
        with self._uow_factory() as uow:
            return uow.categories.list()

    def save_category(self, category_id: int | None, name: str, order: int, actor_user_id: int) -> ServiceCategory:
        if not name.strip():
            raise ValidationError("El nombre de la categoría es obligatorio.")
        with self._uow_factory() as uow:
            if category_id is None:
                cat = uow.categories.add(ServiceCategory(None, name.strip(), order))
            else:
                if uow.categories.get(category_id) is None:
                    raise NotFoundError("La categoría no existe.")
                cat = uow.categories.update(ServiceCategory(category_id, name.strip(), order))
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="category.save",
                entity="service_category",
                entity_id=str(cat.id),
                details={"name": cat.name},
            )
            uow.commit()
            return cat

    def delete_category(self, category_id: int, actor_user_id: int) -> None:
        with self._uow_factory() as uow:
            if any(s.category_id == category_id for s in uow.services.list(include_inactive=True)):
                raise ConflictError("La categoría tiene servicios asociados. Reasignalos antes de eliminarla.")
            uow.categories.delete(category_id)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="category.delete",
                entity="service_category",
                entity_id=str(category_id),
                details={},
            )
            uow.commit()

    # --- Recursos y profesionales -----------------------------------------
    def resources(self) -> list[Resource]:
        with self._uow_factory() as uow:
            return uow.resources.list()

    def save_resource(
        self,
        resource_id: int | None,
        name: str,
        kind: ResourceKind,
        active: bool,
        notes: str | None,
        actor_user_id: int,
    ) -> Resource:
        if not name.strip():
            raise ValidationError("El nombre es obligatorio.")
        with self._uow_factory() as uow:
            if resource_id is None:
                res = uow.resources.add(Resource(None, name.strip(), kind, active, notes))
            else:
                current = uow.resources.get(resource_id)
                if current is None:
                    raise NotFoundError("El recurso no existe.")
                res = uow.resources.update(Resource(resource_id, name.strip(), kind, active, notes))
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="resource.save",
                entity="resource",
                entity_id=str(res.id),
                details={"name": res.name, "kind": res.kind.value, "active": active},
            )
            uow.commit()
            return res
