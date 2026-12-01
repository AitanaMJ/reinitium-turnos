"""Aislamiento de bases: ninguna prueba destructiva puede apuntar a la base de desarrollo o producción."""

import pytest
from pydantic import ValidationError

from app.infrastructure.config import AppConfig
from app.infrastructure.db.safety import UnsafeDatabaseError, assert_disposable_database, is_disposable_database

DEV = "postgresql+psycopg://reinitium:x@127.0.0.1:5433/reinitium"


@pytest.mark.parametrize(
    ("url", "ok"),
    [
        (DEV, False),
        ("postgresql+psycopg://u:p@h/reinitium_prod", False),
        ("postgresql+psycopg://u:p@h/test_reinitium", False),
        ("postgresql+psycopg://u:p@h/reinitium_test", True),
        ("postgresql+psycopg://u:p@h/reinitium_e2e", True),
    ],
)
def test_only_test_databases_are_disposable(url: str, ok: bool) -> None:
    assert is_disposable_database(url) is ok
    if ok:
        assert_disposable_database(url)
    else:
        with pytest.raises(UnsafeDatabaseError):
            assert_disposable_database(url)


def test_test_environment_refuses_main_database() -> None:
    with pytest.raises(ValidationError, match="no es de pruebas"):
        AppConfig(app_env="test", database_url=DEV, token_pepper="test-pepper-0123456789abcdef")
