"""Pantalla de acceso a la DEMO (sólo con DEMO_MODE=true).

Reemplaza la autenticación HTTP Basic (ventana nativa del navegador) por una página propia con un código de
acceso. Todo el sitio (página pública, panel, API y fotos) queda detrás de ella; el login del panel, las
cookies de sesión y el CSRF de la aplicación siguen funcionando igual por detrás.

Seguridad:
- Comparación del código en tiempo constante y límite de intentos por IP (rate limiter de la aplicación).
- Cookie `rn_demo` firmada con HMAC (TOKEN_PEPPER + huella del código): HttpOnly, Secure, SameSite=Lax, 7 días.
  Cambiar DEMO_ACCESS_CODE invalida todos los accesos anteriores.
- El formulario rechaza envíos desde otro origen y sólo redirige a rutas internas (sin open redirect).
- noindex en todas las respuestas y robots.txt que bloquea todo.
"""

from __future__ import annotations

import hashlib
import hmac
import html
import time
from collections.abc import Awaitable, Callable
from urllib.parse import quote, urlparse

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse

from app.infrastructure.config import AppConfig
from app.presentation.deps import ContainerDep, client_ip

GATE_PATH = "/acceso-demo"
COOKIE = "rn_demo"
MAX_AGE = 7 * 24 * 3600
OPEN_PATHS = frozenset({GATE_PATH, "/api/health", "/robots.txt", "/favicon.svg"})
ROBOTS_HEADER = "noindex, nofollow, noarchive"
GATE_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"


def _signature(config: AppConfig, expires: int) -> str:
    code_fingerprint = hashlib.sha256((config.demo_access_code or "").encode()).hexdigest()
    msg = f"demo-gate:{expires}:{code_fingerprint}".encode()
    return hmac.new(config.token_pepper.encode(), msg, hashlib.sha256).hexdigest()


def issue_token(config: AppConfig, now: float | None = None) -> str:
    expires = int(now if now is not None else time.time()) + MAX_AGE
    return f"{expires}.{_signature(config, expires)}"


def token_is_valid(config: AppConfig, token: str | None, now: float | None = None) -> bool:
    if not token or "." not in token:
        return False
    raw_exp, sig = token.split(".", 1)
    if not raw_exp.isdigit() or int(raw_exp) < (now if now is not None else time.time()):
        return False
    return hmac.compare_digest(sig, _signature(config, int(raw_exp)))


def safe_next(target: str | None) -> str:
    """Sólo rutas internas: evita redirecciones abiertas (//otro.com, /\\otro.com, https://...)."""
    if not target or not target.startswith("/") or target.startswith(("//", "/\\")) or urlparse(target).netloc:
        return "/"
    return target


def _page(*, next_path: str, error: str | None = None, status: int = 200) -> HTMLResponse:
    err = f'<p class="err" role="alert">{html.escape(error)}</p>' if error else ""
    body = f"""<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Acceso a la demo · REINITIUM</title>
<style>
  :root {{ --carbon:#121212; --graphite:#1d1d1d; --ice:#f5f5f0; --energy:#ff6900; --muted:#a3a39b; }}
  * {{ box-sizing:border-box; }}
  body {{ margin:0; min-height:100vh; display:grid; place-items:center; padding:24px 16px;
         background:var(--carbon); color:var(--ice);
         font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif; }}
  main {{ width:100%; max-width:400px; background:var(--graphite); border-top:4px solid var(--energy);
         padding:36px 28px 32px; }}
  .brand {{ font-weight:900; letter-spacing:.22em; font-size:1.05rem; text-transform:uppercase; }}
  .brand span {{ color:var(--energy); }}
  .eyebrow {{ margin:28px 0 6px; color:var(--energy); font-size:.72rem; font-weight:700;
             letter-spacing:.2em; text-transform:uppercase; }}
  h1 {{ margin:0 0 10px; font-size:1.9rem; line-height:1.05; font-weight:900; text-transform:uppercase; }}
  p {{ margin:0; color:var(--muted); line-height:1.5; font-size:.95rem; }}
  form {{ margin-top:26px; display:grid; gap:12px; }}
  label {{ font-size:.85rem; font-weight:600; }}
  input {{ width:100%; padding:14px; font-size:1.05rem; border:1px solid #3a3a3a; border-radius:2px;
          background:var(--carbon); color:var(--ice); letter-spacing:.06em; }}
  input:focus {{ outline:2px solid var(--energy); outline-offset:1px; border-color:transparent; }}
  button {{ margin-top:6px; padding:14px; border:0; border-radius:2px; background:var(--energy); color:var(--carbon);
           font-weight:800; font-size:.95rem; letter-spacing:.14em; text-transform:uppercase; cursor:pointer; }}
  button:hover {{ background:#ff8533; }}
  .err {{ margin-top:18px; padding:10px 12px; background:rgba(255,105,0,.12); border-left:3px solid var(--energy);
         color:var(--ice); font-size:.9rem; }}
  .foot {{ margin-top:22px; font-size:.78rem; }}
</style>
</head>
<body>
<main>
  <div class="brand">REINITIUM<span>.</span></div>
  <p class="eyebrow">Demo privada</p>
  <h1>Acceso a la demostración</h1>
  <p>Ingresá el código de acceso que te compartimos para probar el sistema de turnos.</p>
  {err}
  <form method="post" action="{GATE_PATH}">
    <input type="hidden" name="next" value="{html.escape(next_path)}">
    <label for="code">Código de acceso</label>
    <input id="code" name="code" type="password" autocomplete="current-password" required autofocus
           autocapitalize="none" spellcheck="false">
    <button type="submit">Ingresar</button>
  </form>
  <p class="foot">Entorno de demostración con datos ficticios.</p>
</main>
</body>
</html>"""
    # same-origin (no "no-referrer"): así el navegador informa el origen real al enviar el formulario.
    headers = {"Content-Security-Policy": GATE_CSP, "Cache-Control": "no-store", "Referrer-Policy": "same-origin"}
    return HTMLResponse(body, status_code=status, headers=headers)


def _same_origin(request: Request) -> bool:
    """Rechaza envíos desde otros sitios. Sec-Fetch-Site (navegadores actuales) tiene prioridad; si no está, se
    compara Origin con Host. `Origin: null` sin Sec-Fetch-Site (iframes aislados, etc.) se rechaza."""
    site = request.headers.get("sec-fetch-site")
    if site is not None:
        return site in ("same-origin", "none")
    origin = request.headers.get("origin")
    if origin is None:
        return True  # clientes sin navegador: no hay riesgo de CSRF en un formulario sin sesión
    return urlparse(origin).netloc == request.headers.get("host")


router = APIRouter(include_in_schema=False)


@router.get(GATE_PATH)
def gate_form(request: Request, c: ContainerDep) -> Response:
    next_path = safe_next(request.query_params.get("next"))
    if token_is_valid(c.config, request.cookies.get(COOKIE)):
        return RedirectResponse(next_path, status_code=303)
    return _page(next_path=next_path)


@router.post(GATE_PATH)
async def gate_submit(request: Request, c: ContainerDep) -> Response:
    if not _same_origin(request):
        return PlainTextResponse("Origen no permitido.", status_code=403)
    form = await request.form()
    next_path = safe_next(str(form.get("next") or "/"))
    allowed, retry = c.rate_limiter.hit(f"demo-gate:{client_ip(request, c)}", 10, 15 * 60)
    if not allowed:
        minutes = max(1, retry // 60)
        return _page(next_path=next_path, error=f"Demasiados intentos. Probá de nuevo en {minutes} min.", status=429)
    code = str(form.get("code") or "").strip()
    if not hmac.compare_digest(code.encode(), (c.config.demo_access_code or "").encode()):
        return _page(next_path=next_path, error="El código no es correcto.", status=401)
    response = RedirectResponse(next_path, status_code=303)
    response.set_cookie(
        COOKIE,
        issue_token(c.config),
        max_age=MAX_AGE,
        httponly=True,
        secure=c.config.cookie_secure,
        samesite="lax",
        path="/",
        domain=c.config.cookie_domain,
    )
    return response


@router.get("/robots.txt")
def robots() -> PlainTextResponse:
    return PlainTextResponse("User-agent: *\nDisallow: /\n")


def install_demo_gate(app: FastAPI, config: AppConfig) -> None:
    """Registra la pantalla de acceso y el middleware que protege todo el sitio."""
    app.include_router(router)

    @app.middleware("http")
    async def demo_gate(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        path = request.url.path
        if path in OPEN_PATHS or token_is_valid(config, request.cookies.get(COOKIE)):
            response = await call_next(request)
        elif path.startswith(("/api/", "/media/")):
            response = JSONResponse({"error": {"message": "Ingresá el código de acceso a la demo."}}, status_code=401)
        else:
            target = path + (f"?{request.url.query}" if request.url.query else "")
            response = RedirectResponse(f"{GATE_PATH}?next={quote(target, safe='')}", status_code=303)
        response.headers["X-Robots-Tag"] = ROBOTS_HEADER
        return response
