"""Catálogo de servicios y recursos."""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from enum import StrEnum


class ResourceKind(StrEnum):
    PROFESSIONAL = "professional"
    EQUIPMENT = "equipment"
    ROOM = "room"


@dataclass(slots=True)
class Resource:
    """Algo que se ocupa durante un turno: un profesional, un equipo o una sala.

    La capacidad simultánea real se modela con una fila por unidad física
    (p. ej. dos pares de botas de compresión = dos recursos).
    """

    id: int | None
    name: str
    kind: ResourceKind
    active: bool = True
    notes: str | None = None


@dataclass(slots=True)
class Service:
    id: int | None
    slug: str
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
    requires_professional: bool = True
    # Recursos candidatos: el turno necesita UNO libre de esta lista (si la lista no está vacía).
    resource_ids: list[int] = field(default_factory=list)

    @property
    def missing_configuration(self) -> list[str]:
        missing: list[str] = []
        if not self.duration_minutes or self.duration_minutes <= 0:
            missing.append("duración")
        if self.price is None:
            missing.append("precio")
        return missing

    @property
    def is_bookable_online(self) -> bool:
        """Un servicio sólo se reserva online si está activo, habilitado y configurado por completo."""
        return self.active and self.online_booking and not self.missing_configuration

    @property
    def is_bookable_by_admin(self) -> bool:
        return self.active and bool(self.duration_minutes and self.duration_minutes > 0)
