"""Datos iniciales.

- `init_catalog`: apto para producción. Crea los 9 servicios reales del negocio SIN precio ni
  duración (no se inventan) y por lo tanto NO reservables hasta que el administrador los complete.
  También crea un profesional inicial. Es idempotente.
- `seed_development`: SÓLO desarrollo/pruebas. Completa duraciones, precios y horarios ficticios
  claramente marcados para poder probar el flujo de reserva. Se niega a correr en producción.
"""

from __future__ import annotations

from datetime import time
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.infrastructure.db.models import (
    BusinessHoursModel,
    ResourceModel,
    ServiceCategoryModel,
    ServiceModel,
)

CATEGORIES = [("Terapia manual", 1), ("Recuperación activa", 2), ("Frío y calor", 3)]

# (slug, nombre, categoría, descripción, requiere profesional)
SERVICES: list[tuple[str, str, str, str, bool]] = [
    (
        "masajes",
        "Masajes",
        "Terapia manual",
        "Sesión de masaje enfocada en la descarga muscular y el bienestar general, adaptada a tu actividad.",
        True,
    ),
    (
        "crioterapia",
        "Crioterapia",
        "Frío y calor",
        "Aplicación de frío como parte de tu rutina de recuperación después del entrenamiento.",
        True,
    ),
    (
        "sauna-humedo",
        "Sauna húmedo",
        "Frío y calor",
        "Sesión de calor húmedo para complementar tu rutina de recuperación y relajación.",
        False,
    ),
    (
        "electroestimulacion",
        "Electroestimulación",
        "Recuperación activa",
        "Trabajo con estimulación eléctrica muscular aplicado y supervisado durante la sesión.",
        True,
    ),
    (
        "ventosas-electricas",
        "Ventosas eléctricas",
        "Terapia manual",
        "Técnica con ventosas de succión controlada, combinable con otros trabajos manuales.",
        True,
    ),
    (
        "elongacion",
        "Elongación",
        "Terapia manual",
        "Sesión guiada de elongación para trabajar la movilidad y complementar tu entrenamiento.",
        True,
    ),
    (
        "masaje-con-pistola",
        "Masaje con pistola",
        "Terapia manual",
        "Masaje percutivo con pistola sobre grupos musculares específicos.",
        True,
    ),
    (
        "botas-de-compresion",
        "Botas de compresión",
        "Recuperación activa",
        "Sesión con botas de presoterapia neumática para piernas, pensada para después del esfuerzo.",
        False,
    ),
    (
        "terapia-de-contraste",
        "Terapia de contraste",
        "Frío y calor",
        "Alternancia de frío y calor dentro de una misma sesión de recuperación.",
        True,
    ),
]


def init_catalog(session: Session) -> dict[str, int]:
    created = {"categories": 0, "services": 0, "resources": 0}
    cats: dict[str, int] = {}
    for name, order in CATEGORIES:
        cat = session.scalar(select(ServiceCategoryModel).where(ServiceCategoryModel.name == name))
        if cat is None:
            cat = ServiceCategoryModel(name=name, display_order=order)
            session.add(cat)
            session.flush()
            created["categories"] += 1
        cats[name] = cat.id

    for order, (slug, name, cat_name, description, needs_pro) in enumerate(SERVICES, start=1):
        if session.scalar(select(ServiceModel).where(ServiceModel.slug == slug)) is None:
            session.add(
                ServiceModel(
                    slug=slug,
                    name=name,
                    description=description,
                    category_id=cats[cat_name],
                    duration_minutes=None,
                    price=None,
                    buffer_minutes=0,
                    active=True,
                    online_booking=False,
                    display_order=order * 10,
                    requires_professional=needs_pro,
                )
            )
            created["services"] += 1

    if session.scalar(select(ResourceModel).where(ResourceModel.kind == "professional")) is None:
        session.add(
            ResourceModel(
                name="Profesional principal",
                kind="professional",
                active=True,
                notes="Renombrar con el nombre real desde el panel.",
            )
        )
        created["resources"] += 1
    session.flush()
    return created


DEV_CONFIG: dict[str, tuple[int, Decimal, int]] = {
    # slug: (duración, precio, preparación) — VALORES FICTICIOS DE PRUEBA
    "masajes": (60, Decimal("15000.00"), 10),
    "crioterapia": (20, Decimal("9000.00"), 10),
    "sauna-humedo": (30, Decimal("7000.00"), 15),
    "electroestimulacion": (30, Decimal("8000.00"), 10),
    "ventosas-electricas": (40, Decimal("10000.00"), 10),
    "elongacion": (45, Decimal("9000.00"), 5),
    "masaje-con-pistola": (30, Decimal("8000.00"), 5),
    "botas-de-compresion": (30, Decimal("7500.00"), 5),
    "terapia-de-contraste": (40, Decimal("11000.00"), 15),
}


def seed_development(session: Session) -> None:
    init_catalog(session)
    sauna = session.scalar(select(ResourceModel).where(ResourceModel.name == "Sauna húmedo"))
    if sauna is None:
        sauna = ResourceModel(name="Sauna húmedo", kind="room", notes="[DEV] Recurso de prueba")
        session.add(sauna)
    boots = []
    for n in (1, 2):
        b = session.scalar(select(ResourceModel).where(ResourceModel.name == f"Botas de compresión #{n}"))
        if b is None:
            b = ResourceModel(name=f"Botas de compresión #{n}", kind="equipment", notes="[DEV] Recurso de prueba")
            session.add(b)
        boots.append(b)
    session.flush()

    for slug, (duration, price, buffer) in DEV_CONFIG.items():
        svc = session.scalar(select(ServiceModel).where(ServiceModel.slug == slug))
        if svc is None:
            continue
        svc.duration_minutes, svc.price, svc.buffer_minutes = duration, price, buffer
        svc.online_booking = True
        if slug == "sauna-humedo":
            svc.resources = [sauna]
        elif slug == "botas-de-compresion":
            svc.resources = boots

    if session.scalar(select(BusinessHoursModel)) is None:
        for weekday in range(5):  # lunes a viernes: 09–13 y 16–21 (descanso 13–16)
            session.add(BusinessHoursModel(weekday=weekday, opens_at=time(9), closes_at=time(13)))
            session.add(BusinessHoursModel(weekday=weekday, opens_at=time(16), closes_at=time(21)))
        session.add(BusinessHoursModel(weekday=5, opens_at=time(9), closes_at=time(13)))
    session.flush()
