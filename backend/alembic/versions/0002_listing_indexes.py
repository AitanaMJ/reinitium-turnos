"""Índices para ordenar y filtrar listados por fecha de creación.

Sólo agrega índices (sin cambios de datos). Reversible con `alembic downgrade -1`.

Revision ID: 0002_listing_indexes
Revises: 0001_initial
Create Date: 2026-11-30
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002_listing_indexes"
down_revision: str | None = "0001_initial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index("ix_appointments_created_at", "appointments", ["created_at"])
    op.create_index("ix_customers_created_at", "customers", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_customers_created_at", table_name="customers")
    op.drop_index("ix_appointments_created_at", table_name="appointments")
