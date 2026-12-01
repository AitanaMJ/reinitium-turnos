"""Registro de cobros."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from app.application.ports import Clock, UnitOfWork, UnitOfWorkFactory
from app.domain.errors import NotFoundError, ValidationError
from app.domain.payments import Payment, PaymentMethod, PaymentStatus


@dataclass(frozen=True, slots=True)
class PaymentInput:
    amount: Decimal
    method: PaymentMethod
    status: PaymentStatus
    paid_at: datetime | None
    reference: str | None


def record_payment(
    uow: UnitOfWork,
    clock: Clock,
    appointment_id: int,
    data: PaymentInput,
    actor_user_id: int,
    *,
    default_paid_at: datetime | None = None,
) -> Payment:
    """Registra un cobro dentro de la unidad de trabajo recibida (valida medio habilitado y audita).

    Lo usan el alta de cobros y el alta de turnos que ya incluyen su cobro, para que ambas vías
    apliquen exactamente las mismas reglas.
    """
    if data.method.value not in uow.settings.load().payment_methods:
        raise ValidationError("Ese medio de pago está deshabilitado en la configuración.")
    paid_at = data.paid_at or ((default_paid_at or clock.now()) if data.status is PaymentStatus.PAID else None)
    payment = uow.payments.add(
        Payment(
            None,
            appointment_id,
            data.amount,
            data.method,
            data.status,
            paid_at,
            (data.reference or "").strip() or None,
            actor_user_id,
        )
    )
    uow.audit.add(
        actor_user_id=actor_user_id,
        action="payment.create",
        entity="payment",
        entity_id=str(payment.id),
        details={"appointment_id": appointment_id, "amount": str(payment.amount), "status": payment.status.value},
    )
    return payment


class PaymentService:
    def __init__(self, uow_factory: UnitOfWorkFactory, clock: Clock) -> None:
        self._uow_factory = uow_factory
        self._clock = clock

    def _check_method(self, enabled: list[str], method: PaymentMethod) -> None:
        if method.value not in enabled:
            raise ValidationError("Ese medio de pago está deshabilitado en la configuración.")

    def register(self, appointment_id: int, data: PaymentInput, actor_user_id: int) -> Payment:
        with self._uow_factory() as uow:
            if uow.appointments.get(appointment_id) is None:
                raise NotFoundError("El turno no existe.")
            payment = record_payment(uow, self._clock, appointment_id, data, actor_user_id)
            uow.commit()
            return payment

    def update(self, payment_id: int, data: PaymentInput, actor_user_id: int) -> Payment:
        with self._uow_factory() as uow:
            current = uow.payments.get(payment_id)
            if current is None:
                raise NotFoundError("El cobro no existe.")
            if current.method is not data.method:
                self._check_method(uow.settings.load().payment_methods, data.method)
            paid_at = data.paid_at or (
                current.paid_at or self._clock.now() if data.status is PaymentStatus.PAID else None
            )
            updated = Payment(
                payment_id,
                current.appointment_id,
                data.amount,
                data.method,
                data.status,
                paid_at,
                (data.reference or "").strip() or None,
                current.created_by,
                current.created_at,
            )
            uow.payments.update(updated)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="payment.update",
                entity="payment",
                entity_id=str(payment_id),
                details={"amount": str(updated.amount), "status": updated.status.value},
            )
            uow.commit()
            return updated
