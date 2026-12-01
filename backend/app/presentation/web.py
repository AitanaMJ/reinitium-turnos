"""Entrega web desde la propia API, para despliegues de un solo servicio (sin Nginx), p. ej. Render.

- `install_database_media`: sirve /media/uploads/<archivo> desde PostgreSQL (MEDIA_STORAGE=database).
- `install_frontend`: sirve el build del frontend (FRONTEND_DIST) con fallback de SPA y las mismas cabeceras de
  seguridad que la plantilla de Nginx. Nunca sirve archivos ocultos, mapas de código ni archivos .md.

Así la página pública, el panel y la API comparten dominio: las cookies de sesión y el CSRF funcionan sin CORS.
"""

from __future__ import annotations

import re
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.responses import FileResponse, JSONResponse

from app.infrastructure.config import AppConfig
from app.infrastructure.storage.images import DatabaseImageStorage

# Igual que frontend/nginx/templates (fuente de verdad del despliegue con Nginx).
CSP = (
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
    "script-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; "
    "base-uri 'self'; form-action 'self'"
)
PERMISSIONS = "camera=(), microphone=(), geolocation=()"
MEDIA_NAME = re.compile(r"^[A-Za-z0-9_-]{1,60}\.webp$")
HIDDEN_SUFFIXES = {".md", ".map"}


def _not_found() -> JSONResponse:
    return JSONResponse({"error": {"message": "No encontrado."}}, status_code=404)


def install_database_media(app: FastAPI, storage: DatabaseImageStorage, media_url: str) -> None:
    @app.get(f"{media_url.rstrip('/')}/uploads/{{name}}", include_in_schema=False)
    def media_file(name: str) -> Response:
        found = storage.read(name) if MEDIA_NAME.match(name) else None
        if found is None:
            return _not_found()
        content_type, data = found
        return Response(data, media_type=content_type, headers={"Cache-Control": "public, max-age=2592000, immutable"})


def install_frontend(app: FastAPI, config: AppConfig) -> None:
    dist = config.frontend_dist
    if dist is None:
        return
    root = dist.resolve()
    index = root / "index.html"
    if not index.is_file():
        raise RuntimeError(f"FRONTEND_DIST no contiene index.html: {root}")
    html_headers = {"Content-Security-Policy": CSP, "Permissions-Policy": PERMISSIONS, "Cache-Control": "no-cache"}
    if config.cookie_secure:
        html_headers["Strict-Transport-Security"] = "max-age=31536000"

    # Todos los métodos: una ruta inexistente responde 404 (como sin el SPA), no 405.
    @app.api_route(
        "/{full_path:path}", methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False
    )
    def frontend(full_path: str, request: Request) -> Response:
        path = request.url.path
        if request.method not in ("GET", "HEAD") or path.startswith(("/api/", "/media/")):
            return _not_found()
        rel = Path(full_path)
        if any(part.startswith(".") for part in rel.parts) or rel.suffix.lower() in HIDDEN_SUFFIXES:
            return _not_found()
        if full_path:
            candidate = (root / rel).resolve()
            if candidate.is_relative_to(root) and candidate.is_file():
                cache = "public, max-age=31536000, immutable" if full_path.startswith("assets/") else "no-cache"
                return FileResponse(candidate, headers={"Cache-Control": cache})
            if rel.suffix:  # archivo inexistente (p. ej. foto opcional sin cargar): 404 real, no el index
                return _not_found()
        # Rutas del SPA (/, /reservar, /admin/…, /turno/…).
        return FileResponse(index, headers=html_headers)
