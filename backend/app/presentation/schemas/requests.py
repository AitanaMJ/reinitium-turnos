from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.domain.appointments import AppointmentStatus
from app.domain.catalog import ResourceKind
from app.domain.payments import PaymentMethod, PaymentStatus
from app.presentation.schemas.common import AwareDatetime, LongText, ShortText


class CustomerIn(BaseModel):
    first_name: ShortText = Field(min_length=1)
    last_name: ShortText = Field(min_length=1)
    phone: str = Field(min_length=6, max_length=30)
    email: EmailStr | None = None

    @field_validator("email", mode="before")
    @classmethod
    def _empty_email(cls, v: Any) -> Any:
        return None if v in ("", None) else v


class BookingIn(BaseModel):
    service_id: int = Field(gt=0)
    starts_at: AwareDatetime
    customer: CustomerIn
    notes: LongText | None = Field(default=None, max_length=500)
    accepted_policies: bool
    # Honeypot anti-spam: los humanos no lo ven; si viene con contenido, se rechaza.
    website: str | None = Field(default=None, max_length=200)


class CancelIn(BaseModel):
    reason: LongText | None = Field(default=None, max_length=500)


class RescheduleIn(BaseModel):
    starts_at: AwareDatetime
    allow_outside_hours: bool = False


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=10, max_length=200)


class ManualAppointmentIn(BaseModel):
    service_id: int = Field(gt=0)
    starts_at: AwareDatetime
    customer_id: int | None = None
    customer: CustomerIn | None = None
    notes: LongText | None = None
    internal_notes: LongText | None = None
    status: AppointmentStatus = AppointmentStatus.CONFIRMED
    allow_outside_hours: bool = False
    payment: PaymentIn | None = None


class StatusIn(BaseModel):
    status: AppointmentStatus
    note: LongText | None = Field(default=None, max_length=500)


class NotesIn(BaseModel):
    internal_notes: LongText | None = None


class CustomerUpdateIn(CustomerIn):
    admin_notes: LongText | None = None


class ServiceIn(BaseModel):
    name: ShortText = Field(min_length=1, max_length=100)
    description: LongText = ""
    category_id: int | None = None
    duration_minutes: int | None = Field(default=None, ge=5, le=480)
    price: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    buffer_minutes: int = Field(default=0, ge=0, le=120)
    image_url: str | None = Field(default=None, max_length=500)
    active: bool = True
    online_booking: bool = False
    display_order: int = Field(default=0, ge=0, le=10_000)
    # Opcionales: el panel simplificado no los envía y el backend conserva/asigna automáticamente.
    requires_professional: bool | None = None
    resource_ids: list[int] | None = Field(default=None, max_length=50)

    @field_validator("image_url")
    @classmethod
    def _safe_url(cls, v: str | None) -> str | None:
        if v and not (v.startswith("/") or v.startswith("https://")):
            raise ValueError("La imagen debe ser una ruta local o una URL https.")
        return v or None


class ActiveIn(BaseModel):
    active: bool


class CategoryIn(BaseModel):
    name: ShortText = Field(min_length=1, max_length=80)
    display_order: int = Field(default=0, ge=0, le=10_000)


class ResourceIn(BaseModel):
    name: ShortText = Field(min_length=1, max_length=100)
    kind: ResourceKind
    active: bool = True
    notes: LongText | None = None


class HoursWindowIn(BaseModel):
    weekday: int = Field(ge=0, le=6)
    opens_at: time
    closes_at: time


class HoursIn(BaseModel):
    windows: list[HoursWindowIn] = Field(max_length=50)


class ExceptionIn(BaseModel):
    day: date
    closed: bool
    opens_at: time | None = None
    closes_at: time | None = None
    reason: ShortText | None = None


class BlockIn(BaseModel):
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    resource_id: int | None = None
    reason: ShortText | None = None


class PaymentIn(BaseModel):
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    method: PaymentMethod
    status: PaymentStatus = PaymentStatus.PAID
    paid_at: datetime | None = None
    reference: ShortText | None = None


class FaqIn(BaseModel):
    question: ShortText = Field(min_length=1, max_length=200)
    answer: LongText = Field(min_length=1)


class SettingsIn(BaseModel):
    """Todos los campos son opcionales: sólo se actualiza lo enviado."""

    business_name: ShortText | None = None
    tagline: ShortText | None = None
    address: ShortText | None = None
    city: ShortText | None = None
    whatsapp_phone: str | None = Field(default=None, max_length=30)
    instagram_url: str | None = Field(default=None, max_length=300)
    maps_url: str | None = Field(default=None, max_length=500)
    email: EmailStr | None = None
    logo_url: str | None = Field(default=None, max_length=500)
    confirmation_mode: str | None = Field(default=None, pattern="^(automatic|manual)$")
    slot_interval_minutes: int | None = None
    min_notice_minutes: int | None = None
    max_days_ahead: int | None = None
    cancellation_min_hours: int | None = None
    booking_policy: LongText | None = None
    cancellation_policy: LongText | None = None
    payment_methods: list[PaymentMethod] | None = None
    faqs: list[FaqIn] | None = Field(default=None, max_length=30)
    whatsapp_templates: dict[str, LongText] | None = None

    def changes(self) -> dict[str, Any]:
        data = self.model_dump(exclude_unset=True)
        if "payment_methods" in data and data["payment_methods"] is not None:
            data["payment_methods"] = [m.value if hasattr(m, "value") else m for m in data["payment_methods"]]
        return {k: v for k, v in data.items() if v is not None or k in ("email", "logo_url")}
