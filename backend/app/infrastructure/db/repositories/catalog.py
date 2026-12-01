from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.domain.catalog import Resource, ResourceKind, Service
from app.domain.repositories import ServiceCategory
from app.infrastructure.db.models import ResourceModel, ServiceCategoryModel, ServiceModel


def _to_service(m: ServiceModel) -> Service:
    return Service(
        id=m.id,
        slug=m.slug,
        name=m.name,
        description=m.description,
        category_id=m.category_id,
        duration_minutes=m.duration_minutes,
        price=m.price,
        buffer_minutes=m.buffer_minutes,
        image_url=m.image_url,
        active=m.active,
        online_booking=m.online_booking,
        display_order=m.display_order,
        requires_professional=m.requires_professional,
        resource_ids=sorted(r.id for r in m.resources),
    )


def _to_resource(m: ResourceModel) -> Resource:
    return Resource(id=m.id, name=m.name, kind=ResourceKind(m.kind), active=m.active, notes=m.notes)


class SqlServiceRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def get(self, service_id: int) -> Service | None:
        m = self._s.get(ServiceModel, service_id)
        return _to_service(m) if m else None

    def get_by_slug(self, slug: str) -> Service | None:
        m = self._s.scalar(select(ServiceModel).where(ServiceModel.slug == slug))
        return _to_service(m) if m else None

    def list(self, *, include_inactive: bool = False) -> list[Service]:
        stmt = select(ServiceModel).order_by(ServiceModel.display_order, ServiceModel.name)
        if not include_inactive:
            stmt = stmt.where(ServiceModel.active.is_(True))
        return [_to_service(m) for m in self._s.scalars(stmt)]

    def page(self, *, offset: int, limit: int) -> tuple[Sequence[Service], int]:
        total = self._s.scalar(select(func.count(ServiceModel.id))) or 0
        stmt = (
            select(ServiceModel)
            .order_by(ServiceModel.display_order, ServiceModel.name, ServiceModel.id)
            .offset(offset)
            .limit(limit)
        )
        return [_to_service(m) for m in self._s.scalars(stmt)], int(total)

    def _apply(self, m: ServiceModel, s: Service) -> None:
        m.slug, m.name, m.description = s.slug, s.name, s.description
        m.category_id, m.duration_minutes, m.price = s.category_id, s.duration_minutes, s.price
        m.buffer_minutes, m.image_url, m.active = s.buffer_minutes, s.image_url, s.active
        m.online_booking, m.display_order = s.online_booking, s.display_order
        m.requires_professional = s.requires_professional
        m.resources = (
            list(self._s.scalars(select(ResourceModel).where(ResourceModel.id.in_(s.resource_ids))))
            if s.resource_ids
            else []
        )

    def add(self, service: Service) -> Service:
        m = ServiceModel()
        self._apply(m, service)
        self._s.add(m)
        self._s.flush()
        return _to_service(m)

    def update(self, service: Service) -> Service:
        m = self._s.get(ServiceModel, service.id)
        assert m is not None
        self._apply(m, service)
        self._s.flush()
        return _to_service(m)


class SqlCategoryRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def list(self) -> list[ServiceCategory]:
        rows = self._s.scalars(
            select(ServiceCategoryModel).order_by(ServiceCategoryModel.display_order, ServiceCategoryModel.name)
        )
        return [ServiceCategory(r.id, r.name, r.display_order) for r in rows]

    def get(self, category_id: int) -> ServiceCategory | None:
        r = self._s.get(ServiceCategoryModel, category_id)
        return ServiceCategory(r.id, r.name, r.display_order) if r else None

    def add(self, category: ServiceCategory) -> ServiceCategory:
        r = ServiceCategoryModel(name=category.name, display_order=category.display_order)
        self._s.add(r)
        self._s.flush()
        return ServiceCategory(r.id, r.name, r.display_order)

    def update(self, category: ServiceCategory) -> ServiceCategory:
        r = self._s.get(ServiceCategoryModel, category.id)
        assert r is not None
        r.name, r.display_order = category.name, category.display_order
        self._s.flush()
        return ServiceCategory(r.id, r.name, r.display_order)

    def delete(self, category_id: int) -> None:
        self._s.execute(delete(ServiceCategoryModel).where(ServiceCategoryModel.id == category_id))


class SqlResourceRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def list(self, *, active_only: bool = False) -> list[Resource]:
        stmt = select(ResourceModel).order_by(ResourceModel.kind, ResourceModel.name)
        if active_only:
            stmt = stmt.where(ResourceModel.active.is_(True))
        return [_to_resource(m) for m in self._s.scalars(stmt)]

    def get(self, resource_id: int) -> Resource | None:
        m = self._s.get(ResourceModel, resource_id)
        return _to_resource(m) if m else None

    def add(self, resource: Resource) -> Resource:
        m = ResourceModel(name=resource.name, kind=resource.kind.value, active=resource.active, notes=resource.notes)
        self._s.add(m)
        self._s.flush()
        return _to_resource(m)

    def update(self, resource: Resource) -> Resource:
        m = self._s.get(ResourceModel, resource.id)
        assert m is not None
        m.name, m.kind, m.active, m.notes = resource.name, resource.kind.value, resource.active, resource.notes
        self._s.flush()
        return _to_resource(m)
