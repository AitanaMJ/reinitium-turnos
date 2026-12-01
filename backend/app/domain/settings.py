"""Configuración editable del negocio."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum

from app.domain.availability import BookingRules


class ConfirmationMode(StrEnum):
    AUTOMATIC = "automatic"
    MANUAL = "manual"


DEFAULT_FAQS: list[dict[str, str]] = [
    {
        "question": "¿Cómo reservo un turno?",
        "answer": "Elegí el tratamiento, seleccioná fecha y horario disponibles, completá tus datos y confirmá. "
        "No necesitás crear una cuenta.",
    },
    {
        "question": "¿Cómo cancelo o reprogramo?",
        "answer": "Al reservar recibís un enlace personal para gestionar tu turno. Desde ahí podés cancelarlo o "
        "elegir otro horario. También podés escribirnos por WhatsApp.",
    },
    {
        "question": "¿Qué medios de pago aceptan?",
        "answer": "[Completar desde el panel: medios de pago aceptados.]",
    },
    {
        "question": "¿Cuánto dura cada sesión?",
        "answer": "Cada tratamiento tiene su propia duración, que ves al elegirlo en el formulario de reserva.",
    },
    {
        "question": "¿Dónde están?",
        "answer": "En San Martín 56, primer piso, oficina 3, Tafí Viejo, Tucumán.",
    },
    {
        "question": "¿Cómo me preparo para la sesión?",
        "answer": "[Completar desde el panel: recomendaciones previas (ropa, horario de llegada, etc.).]",
    },
]

DEFAULT_WHATSAPP_TEMPLATES: dict[str, str] = {
    "customer_booking": "¡Hola, REINITIUM! Reservé un turno para {servicio} el día {fecha} a las {hora}. "
    "Mi código de reserva es {codigo}.",
    "confirmation": "¡Hola, {nombre}! Te confirmamos tu turno de {servicio} el {fecha} a las {hora}. "
    "Código: {codigo}. Te esperamos en REINITIUM.",
    "reminder": "¡Hola, {nombre}! Te recordamos tu turno de {servicio} mañana {fecha} a las {hora}. "
    "Si no podés venir, avisanos. Código: {codigo}.",
    "reschedule": "¡Hola, {nombre}! Tu turno de {servicio} quedó reprogramado para el {fecha} a las {hora}. "
    "Código: {codigo}.",
    "cancellation": "¡Hola, {nombre}! Tu turno de {servicio} del {fecha} a las {hora} fue cancelado. "
    "Si querés, podés reservar otro horario desde nuestra web.",
}


@dataclass(slots=True)
class BusinessSettings:
    business_name: str = "REINITIUM"
    tagline: str = "Recuperación Deportiva y Masajes"
    address: str = "San Martín 56, primer piso, oficina 3"
    city: str = "Tafí Viejo, Tucumán, Argentina"
    whatsapp_phone: str = "+5493815224292"
    instagram_url: str = "https://www.instagram.com/reinitium.recuperacion.masajes/"
    maps_url: str = (
        "https://www.google.com/maps/search/?api=1&query=San+Mart%C3%ADn+56%2C+Taf%C3%AD+Viejo%2C+Tucum%C3%A1n"
    )
    email: str | None = None
    logo_url: str | None = None
    timezone: str = "America/Argentina/Tucuman"
    confirmation_mode: ConfirmationMode = ConfirmationMode.MANUAL
    slot_interval_minutes: int = 30
    min_notice_minutes: int = 120
    max_days_ahead: int = 60
    cancellation_min_hours: int = 12
    booking_policy: str = (
        "Al reservar te comprometés a asistir puntualmente. Si no podés venir, cancelá o reprogramá con "
        "anticipación desde tu enlace personal o por WhatsApp."
    )
    cancellation_policy: str = (
        "Podés cancelar o reprogramar sin costo hasta 12 horas antes del turno. Pasado ese plazo, comunicate por "
        "WhatsApp."
    )
    payment_methods: list[str] = field(default_factory=lambda: ["cash", "transfer", "other"])
    faqs: list[dict[str, str]] = field(default_factory=lambda: [dict(f) for f in DEFAULT_FAQS])
    whatsapp_templates: dict[str, str] = field(default_factory=lambda: dict(DEFAULT_WHATSAPP_TEMPLATES))

    @property
    def booking_rules(self) -> BookingRules:
        return BookingRules(
            slot_interval_minutes=self.slot_interval_minutes,
            min_notice_minutes=self.min_notice_minutes,
            max_days_ahead=self.max_days_ahead,
        )
