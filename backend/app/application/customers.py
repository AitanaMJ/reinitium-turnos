"""Gestión administrativa de clientes."""

from __future__ import annotations

from app.application.ports import UnitOfWorkFactory
from app.domain.customers import Customer, normalize_phone
from app.domain.errors import ConflictError, NotFoundError, ValidationError


class CustomerService:
    def __init__(self, uow_factory: UnitOfWorkFactory) -> None:
        self._uow_factory = uow_factory

    def update(
        self,
        customer_id: int,
        *,
        first_name: str,
        last_name: str,
        phone: str,
        email: str | None,
        admin_notes: str | None,
        actor_user_id: int,
    ) -> Customer:
        if not first_name.strip() or not last_name.strip():
            raise ValidationError("Completá nombre y apellido.")
        normalized = normalize_phone(phone)
        with self._uow_factory() as uow:
            customer = uow.customers.get(customer_id)
            if customer is None:
                raise NotFoundError("El cliente no existe.")
            other = uow.customers.get_by_phone(normalized)
            if other is not None and other.id != customer_id:
                raise ConflictError("Ya existe otro cliente con ese teléfono.")
            customer.first_name = first_name.strip()
            customer.last_name = last_name.strip()
            customer.phone = normalized
            customer.email = email.strip().lower() if email and email.strip() else None
            customer.admin_notes = (admin_notes or "").strip() or None
            uow.customers.update(customer)
            uow.audit.add(
                actor_user_id=actor_user_id,
                action="customer.update",
                entity="customer",
                entity_id=str(customer_id),
                details={},
            )
            uow.commit()
            return customer
