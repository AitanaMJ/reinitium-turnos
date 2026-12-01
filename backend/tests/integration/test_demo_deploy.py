"""Despliegue de demostración en un solo servicio: pantalla de acceso, frontend servido por la API, imágenes en
PostgreSQL y carga de datos ficticios."""

from __future__ import annotations

import io
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import func, select, text

from app import cli
from app.container import Container
from app.domain.users import Role
from app.infrastructure.config import AppConfig
from app.infrastructure.db.models import AppointmentModel, CustomerModel, PaymentModel, UserModel
from app.infrastructure.demo import seed_demo
from app.main import create_app
from app.presentation import demo_gate
from tests.integration.conftest import PASSWORD, TABLES, FakeClock

CODE = "codigo-demo-2030"
BASE = "https://demo.test"


@pytest.fixture
def dist(tmp_path: Path) -> Path:
    d = tmp_path / "dist"
    (d / "assets").mkdir(parents=True)
    (d / "index.html").write_text("<!doctype html><div id=root></div>", encoding="utf-8")
    (d / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    (d / "README.md").write_text("interno", encoding="utf-8")
    (d / "robots.txt").write_text("User-agent: *\nAllow: /\n", encoding="utf-8")
    return d


@pytest.fixture
def demo(migrated_db: str, clock: FakeClock, dist: Path, tmp_path: Path) -> Iterator[Container]:
    config = AppConfig(
        app_env="test",
        database_url=migrated_db,
        token_pepper="test-pepper-0123456789abcdef",
        media_dir=tmp_path / "media",
        public_base_url=BASE,
        cors_origins=[BASE],
        cookie_secure=True,
        demo_mode=True,
        demo_access_code=CODE,
        frontend_dist=dist,
        media_storage="database",
        docs_enabled=False,
    )
    c = Container(config, clock=clock)
    with c.engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))
    yield c
    c.dispose()


@pytest.fixture
def web(demo: Container) -> Iterator[TestClient]:
    with TestClient(create_app(demo.config, demo), base_url=BASE, follow_redirects=False) as tc:
        yield tc


def _enter(web: TestClient, next_path: str = "/") -> None:
    res = web.post("/acceso-demo", data={"code": CODE, "next": next_path})
    assert res.status_code == 303, res.text


def test_everything_is_behind_the_access_screen(web: TestClient) -> None:
    home = web.get("/admin/turnos?x=1")
    assert home.status_code == 303
    assert home.headers["location"] == "/acceso-demo?next=%2Fadmin%2Fturnos%3Fx%3D1"
    assert "noindex" in home.headers["x-robots-tag"]
    api = web.get("/api/public/services")
    assert api.status_code == 401
    assert "código de acceso" in api.json()["error"]["message"]
    assert web.get("/media/uploads/x.webp").status_code == 401
    assert web.get("/api/health").status_code == 200  # health check del hosting
    assert web.get("/robots.txt").text == "User-agent: *\nDisallow: /\n"

    page = web.get("/acceso-demo?next=/reservar")
    assert page.status_code == 200
    assert 'name="code"' in page.text and 'value="/reservar"' in page.text
    assert "default-src 'none'" in page.headers["content-security-policy"]
    assert '<meta name="robots" content="noindex' in page.text


def test_browser_form_post_with_null_origin_is_accepted(web: TestClient) -> None:
    # Chrome envía Origin: null en formularios si la página tenía Referrer-Policy: no-referrer.
    page = web.get("/acceso-demo")
    assert page.headers["referrer-policy"] == "same-origin"
    res = web.post("/acceso-demo", data={"code": CODE}, headers={"Origin": "null", "Sec-Fetch-Site": "same-origin"})
    assert res.status_code == 303


def test_wrong_code_then_correct_code_sets_secure_cookie(web: TestClient) -> None:
    bad = web.post("/acceso-demo", data={"code": "otra-cosa", "next": "/admin"})
    assert bad.status_code == 401
    assert "no es correcto" in bad.text
    assert "rn_demo" not in bad.headers.get("set-cookie", "")

    ok = web.post("/acceso-demo", data={"code": CODE, "next": "/admin"})
    assert ok.status_code == 303 and ok.headers["location"] == "/admin"
    cookie = ok.headers["set-cookie"].lower()
    assert all(flag in cookie for flag in ("rn_demo=", "httponly", "secure", "samesite=lax", "path=/"))
    assert web.get("/admin").status_code == 200
    # Ya autorizado, la pantalla de acceso redirige directamente.
    assert web.get("/acceso-demo?next=/reservar").headers["location"] == "/reservar"


@pytest.mark.parametrize("target", ["//evil.example/x", "https://evil.example", "/\\evil.example", "admin"])
def test_no_open_redirect(web: TestClient, target: str) -> None:
    res = web.post("/acceso-demo", data={"code": CODE, "next": target})
    assert res.headers["location"] == "/"


def test_foreign_origin_and_brute_force_are_rejected(web: TestClient) -> None:
    foreign = web.post("/acceso-demo", data={"code": CODE}, headers={"Origin": "https://evil.example"})
    assert foreign.status_code == 403
    cross = web.post("/acceso-demo", data={"code": CODE}, headers={"Sec-Fetch-Site": "cross-site", "Origin": BASE})
    assert cross.status_code == 403
    sandboxed = web.post("/acceso-demo", data={"code": CODE}, headers={"Origin": "null"})
    assert sandboxed.status_code == 403
    for _ in range(9):  # el envío anterior no contó: se rechazó antes de leer el código
        assert web.post("/acceso-demo", data={"code": "x"}).status_code == 401
    assert web.post("/acceso-demo", data={"code": "x"}).status_code == 401
    locked = web.post("/acceso-demo", data={"code": CODE})
    assert locked.status_code == 429
    assert "Demasiados intentos" in locked.text


def test_token_is_signed_expires_and_depends_on_the_code(demo: Container) -> None:
    cfg = demo.config
    token = demo_gate.issue_token(cfg, now=1_000)
    assert demo_gate.token_is_valid(cfg, token, now=2_000)
    assert not demo_gate.token_is_valid(cfg, token, now=1_000 + demo_gate.MAX_AGE + 1)
    expires, sig = token.split(".")
    assert not demo_gate.token_is_valid(cfg, f"{int(expires) + 999}.{sig}", now=2_000)  # no se puede extender
    rotated = cfg.model_copy(update={"demo_access_code": "codigo-nuevo-2030"})
    assert not demo_gate.token_is_valid(rotated, token, now=2_000)  # cambiar el código invalida accesos


def test_frontend_is_served_without_exposing_internal_files(web: TestClient) -> None:
    _enter(web)
    index = web.get("/turno/abc123")
    assert index.status_code == 200 and "id=root" in index.text
    assert "frame-ancestors 'none'" in index.headers["content-security-policy"]
    assert index.headers["strict-transport-security"].startswith("max-age=")
    asset = web.get("/assets/app.js")
    assert asset.status_code == 200 and "immutable" in asset.headers["cache-control"]
    for hidden in ("/README.md", "/.env", "/.git/config", "/../backend/.env", "/images/foto.jpg", "/api/no-existe"):
        assert web.get(hidden).status_code == 404, hidden
    for docs in ("/api/docs", "/api/redoc", "/api/openapi.json"):
        assert web.get(docs).status_code == 404, docs
    assert web.get("/robots.txt").text.endswith("Disallow: /\n")  # el de la demo, no el del build


def test_admin_session_csrf_customers_and_payments_work_behind_the_gate(web: TestClient, demo: Container) -> None:
    seed_demo(demo, admin_email="demo@example.com", admin_name="Demo", admin_password=PASSWORD)
    _enter(web)
    login = web.post("/api/auth/login", json={"email": "demo@example.com", "password": PASSWORD})
    assert login.status_code == 200
    csrf = {"X-CSRF-Token": login.json()["csrf_token"]}

    customers = web.get("/api/admin/customers").json()["items"]
    target = customers[0]
    body = {"first_name": "Ana", "last_name": "Demo", "phone": target["phone"], "admin_notes": "Prefiere la tarde"}
    assert web.put(f"/api/admin/customers/{target['id']}", json=body).status_code == 403  # sin CSRF
    edited = web.put(f"/api/admin/customers/{target['id']}", json=body, headers=csrf)
    assert edited.status_code == 200, edited.text

    appointment = web.get("/api/admin/appointments").json()["items"][0]
    payment = {"amount": "12000.00", "method": "transfer", "status": "paid"}
    url = f"/api/admin/appointments/{appointment['id']}/payments"
    assert web.post(url, json=payment).status_code == 403  # sin CSRF
    created = web.post(url, json=payment, headers=csrf)
    assert created.status_code == 201, created.text
    assert web.post("/api/admin/no-existe", json={}, headers=csrf).status_code == 404  # no 405 por el SPA


def test_images_are_stored_in_postgres_and_survive_a_restart(web: TestClient, demo: Container) -> None:
    _enter(web)
    demo.auth.create_user("demo@example.com", "Demo", PASSWORD, Role.ADMIN)
    csrf = web.post("/api/auth/login", json={"email": "demo@example.com", "password": PASSWORD}).json()["csrf_token"]
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), "orange").save(buf, "PNG")
    up = web.post(
        "/api/admin/uploads/image",
        files={"file": ("foto.png", buf.getvalue(), "image/png")},
        headers={"X-CSRF-Token": csrf},
    )
    assert up.status_code == 201, up.text
    url = up.json()["url"]
    assert url.startswith("/media/uploads/service-") and url.endswith(".webp")
    # Otra instancia de la app (como tras un reinicio de Render, sin disco): la imagen sigue disponible.
    with TestClient(create_app(demo.config, demo), base_url=BASE) as fresh:
        fresh.cookies.update(web.cookies)
        img = fresh.get(url)
        assert img.status_code == 200 and img.headers["content-type"] == "image/webp"
        assert img.content[:4] == b"RIFF"
        assert fresh.get("/media/uploads/..%2Fsecrets.webp").status_code == 404
        assert fresh.get("/media/uploads/no-existe.webp").status_code == 404


def test_seed_demo_is_idempotent_and_uses_fictitious_data(demo: Container) -> None:
    first = seed_demo(demo, admin_email="demo@example.com", admin_name="Demo", admin_password=PASSWORD)
    assert first.admin_created and first.appointments_created == 7, first.skipped
    second = seed_demo(demo, admin_email="demo@example.com", admin_name="Demo", admin_password=PASSWORD)
    assert not second.admin_created and second.appointments_created == 0
    with demo.session_factory() as s:
        assert s.scalar(select(func.count()).select_from(UserModel)) == 1
        assert s.scalar(select(func.count()).select_from(AppointmentModel)) == 7
        assert s.scalar(select(func.count()).select_from(PaymentModel)) == 1
        phones = list(s.scalars(select(CustomerModel.phone)))
    assert all("555" in p for p in phones)  # rango ficticio


def test_seed_demo_refuses_without_demo_mode(monkeypatch: pytest.MonkeyPatch, container: Container) -> None:
    monkeypatch.setattr(cli, "get_config", lambda: container.config)  # demo_mode=False
    assert cli.main(["seed-demo"]) == 2
