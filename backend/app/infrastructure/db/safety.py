"""Protección contra ejecutar operaciones destructivas sobre bases que no son de pruebas.

Las pruebas automatizadas (pytest y Playwright) vacían y recrean el esquema. Para que eso nunca
alcance la base de desarrollo ni la de producción, sólo se aceptan bases cuyo nombre termine en
`_test` o `_e2e`.
"""

from __future__ import annotations

from sqlalchemy.engine import make_url

DISPOSABLE_SUFFIXES = ("_test", "_e2e")


class UnsafeDatabaseError(ValueError):
    pass


def database_name(url: str) -> str:
    return make_url(url).database or ""


def is_disposable_database(url: str) -> bool:
    return database_name(url).endswith(DISPOSABLE_SUFFIXES)


def assert_disposable_database(url: str) -> None:
    name = database_name(url)
    if not is_disposable_database(url):
        raise UnsafeDatabaseError(
            f"Operación destructiva rechazada: la base '{name or '?'}' no es de pruebas. "
            f"Sólo se permiten bases cuyo nombre termine en {' o '.join(DISPOSABLE_SUFFIXES)}."
        )
