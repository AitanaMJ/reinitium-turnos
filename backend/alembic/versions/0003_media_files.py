"""Tabla media_files: imágenes en PostgreSQL para hostings con disco efímero (MEDIA_STORAGE=database).

Sólo agrega una tabla; no modifica datos existentes. Reversible con `alembic downgrade -1`.

Revision ID: 0003_media_files
Revises: 0002_listing_indexes
Create Date: 2026-11-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_media_files"
down_revision: str | None = "0002_listing_indexes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "media_files",
        sa.Column("name", sa.String(80), primary_key=True),
        sa.Column("content_type", sa.String(40), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("media_files")
