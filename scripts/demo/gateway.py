"""Puerta de acceso de la DEMO temporal (detrás de Cloudflare Tunnel).

    cloudflared (HTTPS público) ──► gateway 127.0.0.1:8090 ──► API demo 127.0.0.1:8020 ──► PostgreSQL reinitium_demo
                                         │
                                         └─ frontend compilado (sólo el build, nunca el código fuente)

- Exige autenticación HTTP Basic para TODO el sitio (página pública, panel, API y fotos), con comparación en
  tiempo constante y bloqueo temporal por IP ante intentos fallidos repetidos.
- Sirve únicamente los archivos del build del frontend; no expone el repositorio, .env ni la documentación de la
  API (/api/docs, /api/redoc y /api/openapi.json devuelven 404 aunque el backend ya las tiene deshabilitadas).
- Reenvía /api y /media al backend de demostración, quita la cabecera Authorization de la puerta y fija X-Real-IP
  con la IP real informada por Cloudflare (el backend la usa para su propio rate limiting).

Usa sólo dependencias que el backend ya tiene (Starlette, httpx, uvicorn).
"""

from __future__ import annotations

import base64
import hmac
import json
import os
import time
from collections import defaultdict, deque
from pathlib import Path

import httpx
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import FileResponse, PlainTextResponse, Response
from starlette.routing import Route

STATE = Path(os.environ.get("DEMO_STATE_DIR") or Path(os.environ["LOCALAPPDATA"]) / "REINITIUM-demo")
WEB = (STATE / "web").resolve()
BACKEND = os.environ.get("DEMO_BACKEND_URL", "http://127.0.0.1:8020")
_secrets = json.loads((STATE / "secrets.json").read_text(encoding="utf-8"))
_EXPECTED = f"{_secrets['gate_user']}:{_secrets['gate_password']}".encode()

BLOCKED_PATHS = ("/api/docs", "/api/redoc", "/api/openapi.json")
MAX_FAILURES, WINDOW = 10, 15 * 60
_failures: dict[str, deque[float]] = defaultdict(deque)

HOP = {
    "host",
    "authorization",
    "connection",
    "keep-alive",
    "proxy-authorization",
    "proxy-authenticate",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "content-length",
    "x-real-ip",
    "x-forwarded-for",
    "x-forwarded-host",
    "x-forwarded-proto",
    "forwarded",
}
RESPONSE_DROP = {"connection", "keep-alive", "transfer-encoding", "content-length", "content-encoding", "server"}
SECURITY_HEADERS = {
    "x-robots-tag": "noindex, nofollow",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "strict-transport-security": "max-age=3600",
}

client = httpx.AsyncClient(base_url=BACKEND, timeout=30.0, follow_redirects=False)


def _ip(request: Request) -> str:
    return request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "unknown")


def _authorized(request: Request) -> bool | None:
    """True si las credenciales son válidas, False si son inválidas, None si no se enviaron."""
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("basic "):
        return None
    try:
        given = base64.b64decode(header[6:].strip(), validate=True)
    except ValueError:
        return False
    return hmac.compare_digest(given, _EXPECTED)


def _challenge() -> Response:
    return PlainTextResponse(
        "Acceso restringido: demostración privada de REINITIUM.",
        status_code=401,
        headers={"WWW-Authenticate": 'Basic realm="REINITIUM demo", charset="UTF-8"'},
    )


def _with_security(response: Response) -> Response:
    for k, v in SECURITY_HEADERS.items():
        if k not in response.headers:
            response.headers[k] = v
    return response


async def _proxy(request: Request) -> Response:
    headers = [(k, v) for k, v in request.headers.items() if k.lower() not in HOP and not k.lower().startswith("cf-")]
    headers += [("x-real-ip", _ip(request)), ("x-forwarded-proto", "https")]
    upstream = await client.request(
        request.method,
        request.url.path,
        params=list(request.query_params.multi_items()),
        headers=headers,
        content=await request.body(),
    )
    response = Response(content=upstream.content, status_code=upstream.status_code)
    for k, v in upstream.headers.multi_items():
        if k.lower() not in RESPONSE_DROP:
            response.raw_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))
    return response


def _static(path: str) -> Response:
    rel = path.lstrip("/")
    if any(part.startswith(".") for part in Path(rel).parts):  # /.env, /.git/…: nunca existen aquí
        return PlainTextResponse("No encontrado.", status_code=404)
    if rel:
        candidate = (WEB / rel).resolve()
        if candidate.is_relative_to(WEB) and candidate.is_file() and candidate.suffix.lower() != ".md":
            cache = "public, max-age=31536000, immutable" if rel.startswith("assets/") else "no-cache"
            return FileResponse(candidate, headers={"cache-control": cache})
    if rel.startswith("assets/") or Path(rel).suffix:
        return PlainTextResponse("No encontrado.", status_code=404)
    # Rutas del SPA (/, /reservar, /admin/..., /gestionar/...): siempre index.html.
    return FileResponse(WEB / "index.html", headers={"cache-control": "no-store"})


async def entry(request: Request) -> Response:
    ip = _ip(request)
    now = time.monotonic()
    fails = _failures[ip]
    while fails and now - fails[0] > WINDOW:
        fails.popleft()
    if len(fails) >= MAX_FAILURES:
        return _with_security(PlainTextResponse("Demasiados intentos. Probá de nuevo más tarde.", status_code=429))

    ok = _authorized(request)
    if ok is not True:
        if ok is False:
            fails.append(now)
        return _with_security(_challenge())
    fails.clear()

    path = request.url.path
    if path.startswith(BLOCKED_PATHS):
        return _with_security(PlainTextResponse("No encontrado.", status_code=404))
    if path.startswith(("/api/", "/media/")):
        return _with_security(await _proxy(request))
    if request.method not in ("GET", "HEAD"):
        return _with_security(PlainTextResponse("Método no permitido.", status_code=405))
    return _with_security(_static(path))


METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
app = Starlette(routes=[Route("/{path:path}", entry, methods=METHODS)])
