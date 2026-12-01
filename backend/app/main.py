"""Punto de entrada FastAPI."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.container import Container
from app.infrastructure.config import AppConfig, get_config
from app.infrastructure.storage.images import DatabaseImageStorage
from app.presentation.demo_gate import install_demo_gate
from app.presentation.errors import register_error_handlers
from app.presentation.routers import admin_appointments, admin_config, auth, public
from app.presentation.web import install_database_media, install_frontend

API_DESCRIPTION = """
API del sistema de turnos de **REINITIUM — Recuperación Deportiva y Masajes**.

* `/api/public/*`: catálogo, disponibilidad, reservas y gestión del turno con enlace seguro (sin login).
* `/api/auth/*`: sesión de administradores (cookie HttpOnly + token CSRF double-submit).
* `/api/admin/*`: panel administrativo. Requiere sesión; las operaciones de escritura requieren la cabecera
  `X-CSRF-Token` con el valor de la cookie `rn_csrf`.

Todas las fechas se intercambian en ISO 8601 con zona horaria. Los importes son decimales serializados como texto.
"""


def configure_logging(level: str) -> None:
    logging.basicConfig(level=level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    # El access log de uvicorn incluye la ruta, que en /manage/ contiene el token: lo silenciamos.
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)


def create_app(config: AppConfig | None = None, container: Container | None = None) -> FastAPI:
    config = config or get_config()
    configure_logging(config.log_level)
    container = container or Container(config)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        container.dispose()

    app = FastAPI(
        title="REINITIUM Turnos API",
        version="1.0.0",
        description=API_DESCRIPTION,
        lifespan=lifespan,
        docs_url="/api/docs" if config.docs_enabled else None,
        redoc_url="/api/redoc" if config.docs_enabled else None,
        openapi_url="/api/openapi.json" if config.docs_enabled else None,
    )
    app.state.container = container

    # Primero (middleware más interno): CORS y cabeceras de seguridad también envuelven sus respuestas.
    if config.demo_mode:
        install_demo_gate(app, config)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type", "X-CSRF-Token"],
        max_age=600,
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):  # type: ignore[no-untyped-def]
        response: Response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    register_error_handlers(app)
    app.include_router(public.router)
    app.include_router(auth.router)
    app.include_router(admin_appointments.router)
    app.include_router(admin_config.router)

    @app.get("/api/health", tags=["Sistema"], summary="Estado del servicio y la base de datos")
    def health() -> dict[str, str]:
        with container.engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"status": "ok"}

    if isinstance(container.images, DatabaseImageStorage):
        install_database_media(app, container.images, config.media_url)
    else:
        config.media_dir.mkdir(parents=True, exist_ok=True)
        app.mount(config.media_url, StaticFiles(directory=config.media_dir), name="media")
    install_frontend(app, config)  # al final: la ruta comodín del SPA no debe tapar /api ni /media
    return app


def app_factory() -> FastAPI:
    return create_app()
