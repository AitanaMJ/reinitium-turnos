"""Clientes y normalización de teléfonos argentinos."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime

from app.domain.errors import ValidationError

_NON_DIGITS = re.compile(r"\D+")


def normalize_phone(raw: str) -> str:
    """Normaliza a formato E.164 para evitar clientes duplicados.

    Reglas para Argentina (móviles, que es lo que se usa con WhatsApp):
    - Acepta `+54 9 381 522-4292`, `0381 15 522 4292`, `381 5224292`, `5493815224292`.
    - Quita el prefijo internacional 54, el 9 móvil, el 0 de larga distancia y el 15 local.
    - El resultado es `+549` + 10 dígitos (código de área + número).
    Números de otros países deben ingresarse con `+` y se conservan tal cual (sólo dígitos).
    """
    if not raw or not raw.strip():
        raise ValidationError("Ingresá un teléfono.")
    stripped = raw.strip()
    digits = _NON_DIGITS.sub("", stripped)

    if stripped.startswith("+") and not digits.startswith("54"):
        if not 8 <= len(digits) <= 15:
            raise ValidationError("El teléfono internacional no parece válido.")
        return "+" + digits

    if digits.startswith("00"):
        digits = digits[2:]
    if digits.startswith("54"):
        digits = digits[2:]
    if digits.startswith("9") and len(digits) == 11:
        digits = digits[1:]
    if digits.startswith("0"):
        digits = digits[1:]

    if len(digits) == 12:
        # Código de área de 2 a 4 dígitos seguido de "15".
        for area_len in (2, 3, 4):
            if digits[area_len : area_len + 2] == "15":
                digits = digits[:area_len] + digits[area_len + 2 :]
                break

    if len(digits) != 10:
        raise ValidationError("Revisá el teléfono: incluí el código de área (por ejemplo 381 522 4292).")
    return "+549" + digits


def phone_for_whatsapp(e164: str) -> str:
    """wa.me espera sólo dígitos, sin '+'."""
    return _NON_DIGITS.sub("", e164)


@dataclass(slots=True)
class Customer:
    id: int | None
    first_name: str
    last_name: str
    phone: str  # E.164 normalizado
    email: str | None = None
    admin_notes: str | None = None
    created_at: datetime | None = None

    @property
    def full_name(self) -> str:
        return f"{self.first_name} {self.last_name}".strip()
