"""Configuración del negocio editable desde el panel."""

from __future__ import annotations

from dataclasses import fields, replace
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.application.ports import UnitOfWorkFactory
from app.domain.customers import normalize_phone
from app.domain.errors import ValidationError
from app.domain.payments import PaymentMethod
from app.domain.settings import DEFAULT_WHATSAPP_TEMPLATES, BusinessSettings, ConfirmationMode

_ALLOWED_PLACEHOLDERS = {"nombre", "servicio", "fecha", "hora", "codigo"}


def _validate(s: BusinessSettings) -> None:
    if not s.business_name.strip():
        raise ValidationError("El nombre comercial es obligatorio.")
    try:
        ZoneInfo(s.timezone)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValidationError("Zona horaria inválida.") from exc
    if s.slot_interval_minutes not in (5, 10, 15, 20, 30, 45, 60):
        raise ValidationError("El intervalo debe ser 5, 10, 15, 20, 30, 45 o 60 minutos.")
    if not 0 <= s.min_notice_minutes <= 7 * 24 * 60:
        raise ValidationError("La anticipación mínima debe estar entre 0 minutos y 7 días.")
    if not 1 <= s.max_days_ahead <= 365:
        raise ValidationError("La anticipación máxima debe estar entre 1 y 365 días.")
    if not 0 <= s.cancellation_min_hours <= 168:
        raise ValidationError("El plazo de cancelación debe estar entre 0 y 168 horas.")
    valid_methods = {m.value for m in PaymentMethod}
    if not s.payment_methods or any(m not in valid_methods for m in s.payment_methods):
        raise ValidationError("Seleccioná al menos un medio de pago válido.")
    for faq in s.faqs:
        if not faq.get("question", "").strip() or not faq.get("answer", "").strip():
            raise ValidationError("Cada pregunta frecuente necesita pregunta y respuesta.")
    for key, template in s.whatsapp_templates.items():
        if key not in DEFAULT_WHATSAPP_TEMPLATES:
            raise ValidationError(f"Plantilla desconocida: {key}.")
        try:
            template.format(**{p: "x" for p in _ALLOWED_PLACEHOLDERS})
        except (KeyError, IndexError, ValueError) as exc:
            raise ValidationError(
                "Las plantillas sólo admiten {nombre}, {servicio}, {fecha}, {hora} y {codigo}."
            ) from exc
    for url in (s.instagram_url, s.maps_url):
        if url and not url.startswith("https://"):
            raise ValidationError("Los enlaces deben comenzar con https://")


class SettingsService:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    def get(self) -> BusinessSettings:
        with self._uow_factory() as uow:
            return uow.settings.load()

    def update(self, changes: dict[str, Any], actor_user_id: int) -> BusinessSettings:
        allowed = {f.name for f in fields(BusinessSettings)}
        unknown = set(changes) - allowed
        if unknown:
            raise ValidationError(f"Campos desconocidos: {', '.join(sorted(unknown))}.")
        with self._uow_factory() as uow:
            current = uow.settings.load()
            if "confirmation_mode" in changes:
                changes["confirmation_mode"] = ConfirmationMode(changes["confirmation_mode"])
            if "whatsapp_phone" in changes:
                changes["whatsapp_phone"] = normalize_phone(changes["whatsapp_phone"])
            if "whatsapp_templates" in changes:
                changes["whatsapp_templates"] = {**current.whatsapp_templates, **changes["whatsapp_templates"]}
            updated = replace(current, **changes)
            _validate(updated)
            uow.settings.save(updated)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="settings.update",
                entity="business_settings",
                entity_id=None,
                details={"fields": sorted(changes)},
            )
            uow.commit()
            return updated
