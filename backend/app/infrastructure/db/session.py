from __future__ import annotations

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker


def build_engine(url: str, *, echo: bool = False) -> Engine:
    # La sesión trabaja en UTC: todas las fechas salen de la base con offset +00:00 de forma consistente.
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_size=10,
        max_overflow=10,
        echo=echo,
        future=True,
        connect_args={"options": "-c timezone=UTC"},
    )


def build_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)
