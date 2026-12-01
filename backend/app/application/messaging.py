"""Enlaces de WhatsApp (wa.me) y archivo de calendario (ICS).

No se envían mensajes automáticamente: se generan enlaces que el cliente o el administrador
abren manualmente. Para una futura integración con WhatsApp Business API existe el puerto
`CustomerMessenger` (ver `app.infrastructure.notifications`).
"""

from __future__ import annotations

from datetime import UTC, datetime
from urllib.parse import quote
from zoneinfo import ZoneInfo

from app.domain.appointments import Appointment
from app.domain.customers import Customer, phone_for_whatsapp
from app.domain.errors import ValidationError
from app.domain.settings import BusinessSettings

TEMPLATE_KEYS = ("confirmation", "reminder", "reschedule", "cancellation")


def _values(appointment: Appointment, settings: BusinessSettings, customer: Customer | None) -> dict[str, str]:
    local = appointment.starts_at.astimezone(ZoneInfo(settings.timezone))
    return {
        "nombre": customer.first_name if customer else "",
        "servicio": appointment.service_name_snapshot,
        "fecha": local.strftime("%d/%m/%Y"),
        "hora": local.strftime("%H:%M"),
        "codigo": appointment.code,
    }


def wa_link(phone_e164: str, message: str) -> str:
    return f"https://wa.me/{phone_for_whatsapp(phone_e164)}?text={quote(message, safe='')}"


def customer_to_business_link(appointment: Appointment, settings: BusinessSettings) -> str:
    message = settings.whatsapp_templates["customer_booking"].format(**_values(appointment, settings, None))
    return wa_link(settings.whatsapp_phone, message)


def business_to_customer_link(
    template_key: str, appointment: Appointment, customer: Customer, settings: BusinessSettings
) -> str:
    if template_key not in TEMPLATE_KEYS:
        raise ValidationError("Plantilla de WhatsApp desconocida.")
    message = settings.whatsapp_templates[template_key].format(**_values(appointment, settings, customer))
    return wa_link(customer.phone, message)


def _ics_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _fmt(dt: datetime) -> str:
    return dt.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def build_ics(appointment: Appointment, settings: BusinessSettings, *, now: datetime, domain: str) -> str:
    location = f"{settings.address}, {settings.city}"
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//REINITIUM//Turnos//ES",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:{appointment.code}@{domain}",
        f"DTSTAMP:{_fmt(now)}",
        f"DTSTART:{_fmt(appointment.starts_at)}",
        f"DTEND:{_fmt(appointment.ends_at)}",
        f"SUMMARY:{_ics_escape(f'{appointment.service_name_snapshot} — {settings.business_name}')}",
        f"LOCATION:{_ics_escape(location)}",
        f"DESCRIPTION:{_ics_escape(f'Código de reserva: {appointment.code}')}",
        "STATUS:"
        + (
            "CANCELLED"
            if appointment.status.value == "cancelled"
            else "CONFIRMED"
            if appointment.status.value == "confirmed"
            else "TENTATIVE"
        ),
        "BEGIN:VALARM",
        "TRIGGER:-PT2H",
        "ACTION:DISPLAY",
        "DESCRIPTION:Recordatorio de turno",
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return "\r\n".join(lines) + "\r\n"
