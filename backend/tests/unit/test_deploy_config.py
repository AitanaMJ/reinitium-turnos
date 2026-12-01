"""Configuración para hostings administrados (Render)."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from pydantic import ValidationError
from starlette.requests import Request

from app.infrastructure.config import AppConfig
from app.presentation.deps import client_ip

PEPPER = "x" * 40


@pytest.mark.parametrize(
    "raw",
    ["postgres://u:p@host:5432/db", "postgresql://u:p@host:5432/db", "postgresql+psycopg://u:p@host:5432/db"],
)
def test_database_url_gets_psycopg_driver(raw: str) -> None:
    assert AppConfig(database_url=raw).database_url == "postgresql+psycopg://u:p@host:5432/db"


def test_demo_mode_requires_access_code() -> None:
    with pytest.raises(ValidationError, match="DEMO_ACCESS_CODE"):
        AppConfig(demo_mode=True, demo_access_code="corto")
    assert AppConfig(demo_mode=True, demo_access_code="un-codigo-largo").demo_mode


def _request(headers: dict[str, str]) -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "headers": raw, "client": ("10.0.0.1", 1234)})


def test_client_ip_from_configured_proxy_headers() -> None:
    cfg = AppConfig(trust_proxy_headers=True, client_ip_header="true-client-ip,x-forwarded-for")
    c = SimpleNamespace(config=cfg)
    assert client_ip(_request({"True-Client-IP": "1.1.1.1", "X-Forwarded-For": "2.2.2.2"}), c) == "1.1.1.1"  # type: ignore[arg-type]
    assert client_ip(_request({"X-Forwarded-For": "2.2.2.2, 10.0.0.9"}), c) == "2.2.2.2"  # type: ignore[arg-type]
    assert client_ip(_request({}), c) == "10.0.0.1"  # type: ignore[arg-type]
    untrusted = SimpleNamespace(config=AppConfig())
    assert client_ip(_request({"X-Real-IP": "3.3.3.3"}), untrusted) == "10.0.0.1"  # type: ignore[arg-type]
