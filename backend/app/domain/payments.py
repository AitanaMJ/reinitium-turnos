"""Registro administrativo de cobros (sin pasarelas externas)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from app.domain.errors import ValidationError


class PaymentMethod(StrEnum):
    CASH = "cash"
    TRANSFER = "transfer"
    OTHER = "other"


class PaymentStatus(StrEnum):
    PENDING = "pending"
    PAID = "paid"
    VOIDED = "voided"


PAYMENT_METHOD_LABELS = {
    PaymentMethod.CASH: "Efectivo",
    PaymentMethod.TRANSFER: "Transferencia",
    PaymentMethod.OTHER: "Otro",
}

PAYMENT_STATUS_LABELS = {
    PaymentStatus.PENDING: "Pendiente",
    PaymentStatus.PAID: "Cobrado",
    PaymentStatus.VOIDED: "Anulado",
}


def validate_amount(amount: Decimal) -> Decimal:
    if amount <= 0:
        raise ValidationError("El importe debe ser mayor a cero.")
    if amount.as_tuple().exponent < -2:  # type: ignore[operator]
        raise ValidationError("El importe admite como máximo dos decimales.")
    return amount.quantize(Decimal("0.01"))


@dataclass(slots=True)
class Payment:
    id: int | None
    appointment_id: int
    amount: Decimal
    method: PaymentMethod
    status: PaymentStatus
    paid_at: datetime | None
    reference: str | None
    created_by: int | None
    created_at: datetime | None = None

    def __post_init__(self) -> None:
        self.amount = validate_amount(self.amount)
        if self.status is PaymentStatus.PAID and self.paid_at is None:
            raise ValidationError("Indicá la fecha de cobro.")
