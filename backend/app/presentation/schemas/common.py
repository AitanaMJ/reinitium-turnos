from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.domain.catalog import Service
from app.domain.repositories import ServiceCategory


def _clean(value: str) -> str:
    # Quita caracteres de control (excepto saltos de línea) para evitar contenido raro en CSV/WhatsApp.
    return "".join(ch for ch in value if ch in "\n\t" or ord(ch) >= 32).strip()


ShortText = Annotated[str, Field(max_length=120), AfterValidator(_clean)]
LongText = Annotated[str, Field(max_length=2000), AfterValidator(_clean)]


def _aware(value: datetime) -> datetime:
    if value.tzinfo is None:
        raise ValueError("El horario debe incluir zona horaria (ISO 8601 con offset).")
    return value


AwareDatetime = Annotated[datetime, AfterValidator(_aware)]


class ApiModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class PageOut(ApiModel):
    items: list[dict[str, Any]]
    total: int
    page: int
    page_size: int
    totals: dict[str, Any] | None = None


class CategoryOut(ApiModel):
    id: int
    name: str
    display_order: int

    @classmethod
    def of(cls, c: ServiceCategory) -> CategoryOut:
        return cls(id=c.id or 0, name=c.name, display_order=c.display_order)


class ServiceOut(ApiModel):
    id: int
    slug: str
    name: str
    description: str
    category_id: int | None
    category_name: str | None = None
    duration_minutes: int | None
    price: Decimal | None
    image_url: str | None
    display_order: int
    bookable: bool

    @classmethod
    def of(cls, s: Service, categories: dict[int, str]) -> ServiceOut:
        return cls(
            id=s.id or 0,
            slug=s.slug,
            name=s.name,
            description=s.description,
            category_id=s.category_id,
            category_name=categories.get(s.category_id) if s.category_id else None,
            duration_minutes=s.duration_minutes,
            price=s.price,
            image_url=s.image_url,
            display_order=s.display_order,
            bookable=s.is_bookable_online,
        )


class AdminServiceOut(ServiceOut):
    buffer_minutes: int
    active: bool
    online_booking: bool
    requires_professional: bool
    resource_ids: list[int]
    missing_configuration: list[str]

    @classmethod
    def of_admin(cls, s: Service, categories: dict[int, str]) -> AdminServiceOut:
        base = ServiceOut.of(s, categories).model_dump()
        return cls(
            **base,
            buffer_minutes=s.buffer_minutes,
            active=s.active,
            online_booking=s.online_booking,
            requires_professional=s.requires_professional,
            resource_ids=s.resource_ids,
            missing_configuration=s.missing_configuration,
        )


class SlotOut(ApiModel):
    starts_at: datetime
    ends_at: datetime
    label: str
