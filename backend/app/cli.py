"""Comandos de administración.

    python -m app.cli init-catalog      # servicios reales sin precio/duración (seguro en producción)
    python -m app.cli seed-dev          # datos de prueba (sólo desarrollo)
    python -m app.cli seed-demo         # demo pública con datos ficticios (sólo con DEMO_MODE=true)
    python -m app.cli create-admin      # alta segura del primer administrador
    python -m app.cli reset-e2e-db      # base aislada para Playwright (sólo bases *_test / *_e2e)
    python -m app.cli test-data         # informa registros creados por pruebas automatizadas (sólo lectura)
    python -m app.cli test-data --purge --confirm   # los elimina (requiere confirmación explícita)

`create-admin` pide la contraseña sin mostrarla (getpass). Para entornos no interactivos
(Docker) acepta ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME como variables de entorno, que deben
eliminarse después de usarse.
"""

from __future__ import annotations

import argparse
import getpass
import os
import sys
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session, sessionmaker

from app.application.auth import AuthService
from app.domain.errors import DomainError
from app.domain.users import Role
from app.infrastructure.config import get_config
from app.infrastructure.db.safety import UnsafeDatabaseError, database_name
from app.infrastructure.db.session import build_engine, build_session_factory
from app.infrastructure.db.uow import SqlAlchemyUnitOfWorkFactory
from app.infrastructure.maintenance import (
    TEST_CUSTOMER_MARKERS,
    purge_test_data,
    report_test_data,
    reset_disposable_database,
)
from app.infrastructure.security.crypto import Argon2PasswordHasher, HmacTokenService, SystemClock
from app.infrastructure.seed import init_catalog, seed_development


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("init-catalog")
    sub.add_parser("seed-dev")
    sub.add_parser("seed-demo")
    admin = sub.add_parser("create-admin")
    admin.add_argument("--email")
    admin.add_argument("--name")
    admin.add_argument("--role", choices=[r.value for r in Role], default=Role.ADMIN.value)
    sub.add_parser("reset-e2e-db")
    td = sub.add_parser("test-data")
    td.add_argument("--purge", action="store_true", help="Eliminar los registros informados")
    td.add_argument("--confirm", action="store_true", help="Confirmación obligatoria para --purge")
    args = parser.parse_args(argv)

    config = get_config()
    if args.command == "reset-e2e-db":
        return _reset_e2e(config.database_url)
    if args.command == "seed-demo":
        return _seed_demo()
    engine = build_engine(config.database_url)
    sf = build_session_factory(engine)
    try:
        if args.command == "init-catalog":
            with sf.begin() as s:
                print("Catálogo inicial:", init_catalog(s))
            return 0
        if args.command == "seed-dev":
            if config.is_production:
                print("seed-dev está deshabilitado en producción.", file=sys.stderr)
                return 2
            with sf.begin() as s:
                seed_development(s)
            print("Datos de desarrollo cargados (precios y duraciones FICTICIOS).")
            return 0
        if args.command == "create-admin":
            email = args.email or os.environ.get("ADMIN_EMAIL") or input("Email: ")
            name = args.name or os.environ.get("ADMIN_NAME") or input("Nombre completo: ")
            password = os.environ.get("ADMIN_PASSWORD")
            if not password:
                password = getpass.getpass("Contraseña (mín. 10 caracteres): ")
                if password != getpass.getpass("Repetí la contraseña: "):
                    print("Las contraseñas no coinciden.", file=sys.stderr)
                    return 1
            auth = AuthService(
                SqlAlchemyUnitOfWorkFactory(sf),
                SystemClock(),
                Argon2PasswordHasher(),
                HmacTokenService(config.token_pepper),
            )
            try:
                user = auth.create_user(email, name, password, Role(args.role))
            except DomainError as exc:
                print(f"Error: {exc.message}", file=sys.stderr)
                return 1
            print(f"Usuario creado: {user.email} ({user.role.value})")
            return 0
        if args.command == "test-data":
            return _test_data(sf, purge=args.purge, confirm=args.confirm)
    finally:
        engine.dispose()
    return 1


def _seed_demo() -> int:
    """Datos ficticios + administrador temporal (DEMO_ADMIN_EMAIL / DEMO_ADMIN_PASSWORD). Idempotente."""
    from app.container import Container
    from app.infrastructure.demo import seed_demo

    config = get_config()
    if not config.demo_mode:
        print("seed-demo sólo se ejecuta con DEMO_MODE=true (nunca sobre la base real).", file=sys.stderr)
        return 2
    email = os.environ.get("DEMO_ADMIN_EMAIL", "")
    password = os.environ.get("DEMO_ADMIN_PASSWORD", "")
    if not email or len(password) < 10:
        print("Faltan DEMO_ADMIN_EMAIL y DEMO_ADMIN_PASSWORD (10+ caracteres).", file=sys.stderr)
        return 2
    container = Container(config)
    try:
        result = seed_demo(
            container,
            admin_email=email,
            admin_name=os.environ.get("DEMO_ADMIN_NAME", "Cliente Demo"),
            admin_password=password,
        )
    except DomainError as exc:
        print(f"Error: {exc.message}", file=sys.stderr)
        return 1
    finally:
        container.dispose()
    print(
        f"Demo: administrador {'creado' if result.admin_created else 'existente'}; "
        f"turnos ficticios nuevos: {result.appointments_created}."
    )
    for reason in result.skipped:
        print(f"  (turno de ejemplo omitido: {reason})")
    return 0


def _reset_e2e(database_url: str) -> int:
    """Base exclusiva de Playwright: vacía, migrada, con datos ficticios y un admin de un solo uso."""
    try:
        reset_disposable_database(database_url)
    except UnsafeDatabaseError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    engine = build_engine(database_url)
    sf = build_session_factory(engine)
    try:
        with sf.begin() as s:
            seed_development(s)
        email, password = os.environ.get("ADMIN_EMAIL"), os.environ.get("ADMIN_PASSWORD")
        if email and password:
            config = get_config()
            AuthService(
                SqlAlchemyUnitOfWorkFactory(sf),
                SystemClock(),
                Argon2PasswordHasher(),
                HmacTokenService(config.token_pepper),
            ).create_user(email, os.environ.get("ADMIN_NAME", "Admin pruebas"), password, Role.ADMIN)
    finally:
        engine.dispose()
    print(f"Base de pruebas lista: {database_name(database_url)}")
    return 0


def _test_data(sf: sessionmaker[Session], *, purge: bool, confirm: bool) -> int:
    with SqlAlchemyUnitOfWorkFactory(sf)() as uow:
        tz = ZoneInfo(uow.settings.load().timezone)
    with sf() as s:
        report = report_test_data(s)
    if report.empty:
        print("No se encontraron registros generados por pruebas automatizadas.")
        return 0
    print(
        "Registros identificados como datos de prueba (marcadores: "
        + ", ".join(f"{a} {b}" for a, b in TEST_CUSTOMER_MARKERS)
        + "):"
    )
    for c in report.customers:
        print(
            f"  cliente #{c['id']}: {c['name']} · {c['phone']} · "
            f"alta {c['created_at'].astimezone(tz):%d/%m/%Y %H:%M} · "
            f"{c['appointments']} turno(s)"
        )
    print(
        f"Total: {len(report.customers)} cliente(s), {len(report.appointment_ids)} turno(s), "
        f"{len(report.payment_ids)} cobro(s)."
    )
    if not purge:
        print("Sólo lectura. Para eliminarlos: python -m app.cli test-data --purge --confirm")
        return 0
    if not confirm:
        print("Falta --confirm: no se eliminó nada.", file=sys.stderr)
        return 1
    with sf.begin() as s:
        purge_test_data(s, expected_customer_ids={int(c["id"]) for c in report.customers})
    print("Registros de prueba eliminados (queda constancia en la auditoría).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
