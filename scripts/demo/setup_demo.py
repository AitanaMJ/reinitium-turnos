"""Prepara la base de DEMOSTRACIÓN (independiente, con datos ficticios) y sus credenciales temporales.

Se ejecuta con el Python del backend (lo llama start-demo.ps1):

    backend/.venv/Scripts/python scripts/demo/setup_demo.py [--reset]

- Los secretos se generan una sola vez y se guardan FUERA del repositorio, en
  %LOCALAPPDATA%/REINITIUM-demo/secrets.json (o en DEMO_STATE_DIR).
- Sólo opera sobre bases cuyo nombre termina en `_demo`: nunca toca `reinitium` ni las de pruebas.
- `--reset` borra y recrea únicamente la base de demostración.
"""

from __future__ import annotations

import argparse
import json
import os
import secrets
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
STATE = Path(os.environ.get("DEMO_STATE_DIR") or Path(os.environ["LOCALAPPDATA"]) / "REINITIUM-demo")
SECRETS = STATE / "secrets.json"
DB_NAME = "reinitium_demo"
ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # sin caracteres ambiguos (fácil de tipear en el celular)


def _local_url(database: str, *, driver: bool = True) -> str:
    """Conexión de backend/.env (no versionado) apuntando a otra base del mismo servidor local."""
    sys.path.insert(0, str(BACKEND))
    from sqlalchemy.engine import make_url

    from app.infrastructure.config import AppConfig

    url = make_url(AppConfig().database_url).set(database=database)
    if not driver:
        url = url.set(drivername="postgresql")
    return url.render_as_string(hide_password=False)


def _readable_password() -> str:
    return "-".join("".join(secrets.choice(ALPHABET) for _ in range(4)) for _ in range(4))


def load_or_create_secrets() -> dict[str, str]:
    STATE.mkdir(parents=True, exist_ok=True)
    if SECRETS.exists():
        return json.loads(SECRETS.read_text(encoding="utf-8"))  # type: ignore[no-any-return]
    data = {
        "database_url": _local_url(DB_NAME),
        "token_pepper": secrets.token_urlsafe(48),
        "gate_user": "demo",
        "gate_password": _readable_password(),
        "admin_email": "demo@example.com",
        "admin_name": "Cliente Demo",
        "admin_password": _readable_password(),
    }
    SECRETS.write_text(json.dumps(data, indent=2), encoding="utf-8")
    return data


def ensure_database(reset: bool) -> None:
    import psycopg
    from psycopg import sql

    assert DB_NAME.endswith("_demo")
    with psycopg.connect(_local_url("postgres", driver=False), autocommit=True) as conn:
        exists = conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", (DB_NAME,)).fetchone()
        if exists and reset:
            conn.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(DB_NAME)))
            exists = None
        if not exists:
            conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(DB_NAME)))
            print(f"Base {DB_NAME} creada.")


def migrate(url: str) -> None:
    env = {**os.environ, "ALEMBIC_DATABASE_URL": url}
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BACKEND, env=env, check=True)  # noqa: S603 (argumentos fijos)


def seed(data: dict[str, str]) -> None:
    """Misma carga que `python -m app.cli seed-demo` (Render): catálogo, admin temporal y turnos ficticios."""
    sys.path.insert(0, str(BACKEND))
    from app.container import Container
    from app.infrastructure.config import get_config
    from app.infrastructure.demo import seed_demo

    config = get_config()
    assert config.database_url.endswith(f"/{DB_NAME}"), config.database_url
    container = Container(config)
    try:
        result = seed_demo(
            container,
            admin_email=data["admin_email"],
            admin_name=data["admin_name"],
            admin_password=data["admin_password"],
        )
    finally:
        container.dispose()
    estado = "creado" if result.admin_created else "existente"
    print(f"Admin {estado}; turnos ficticios nuevos: {result.appointments_created}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset", action="store_true", help="Borra y recrea SÓLO la base de demostración")
    args = parser.parse_args()
    data = load_or_create_secrets()
    os.environ.update(
        {
            "APP_ENV": "production",
            "DATABASE_URL": data["database_url"],
            "TOKEN_PEPPER": data["token_pepper"],
            "COOKIE_SECURE": "true",
            "DOCS_ENABLED": "false",
        }
    )
    ensure_database(args.reset)
    migrate(data["database_url"])
    seed(data)
    print(f"Demo lista. Secretos en: {SECRETS}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
