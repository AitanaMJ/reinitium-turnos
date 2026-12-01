"""Dependencias HTTP: contenedor, autenticación por cookie, CSRF, roles y rate limiting."""

from __future__ import annotations

import hmac
from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response

from app.container import Container
from app.domain.errors import PermissionDeniedError
from app.domain.users import Role, User

SESSION_COOKIE = "rn_session"
CSRF_COOKIE = "rn_csrf"
CSRF_HEADER = "X-CSRF-Token"
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def get_container(request: Request) -> Container:
    return request.app.state.container  # type: ignore[no-any-return]


ContainerDep = Annotated[Container, Depends(get_container)]


def client_ip(request: Request, container: Container) -> str:
    if container.config.trust_proxy_headers:
        for name in container.config.client_ip_header.split(","):
            real = request.headers.get(name.strip())
            if real:
                return real.split(",")[0].strip()  # X-Forwarded-For: el primero es el cliente
    return request.client.host if request.client else "unknown"


def rate_limit(name: str, limit: int, window_seconds: int) -> Callable[..., None]:
    def dependency(request: Request, container: ContainerDep) -> None:
        if not container.config.rate_limit_enabled:
            return
        allowed, retry = container.rate_limiter.hit(f"{name}:{client_ip(request, container)}", limit, window_seconds)
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail="Demasiadas solicitudes. Esperá un momento y volvé a intentar.",
                headers={"Retry-After": str(retry)},
            )

    return dependency


def set_session_cookies(response: Response, container: Container, session_token: str, csrf_token: str) -> None:
    cfg = container.config
    response.set_cookie(
        SESSION_COOKIE,
        session_token,
        httponly=True,
        secure=cfg.cookie_secure,
        samesite="lax",
        path="/api",
        max_age=12 * 3600,
        domain=cfg.cookie_domain,
    )
    # Double-submit: el frontend lee esta cookie y la reenvía en la cabecera X-CSRF-Token.
    response.set_cookie(
        CSRF_COOKIE,
        csrf_token,
        httponly=False,
        secure=cfg.cookie_secure,
        samesite="strict",
        path="/",
        max_age=12 * 3600,
        domain=cfg.cookie_domain,
    )


def clear_session_cookies(response: Response, container: Container) -> None:
    response.delete_cookie(SESSION_COOKIE, path="/api", domain=container.config.cookie_domain)
    response.delete_cookie(CSRF_COOKIE, path="/", domain=container.config.cookie_domain)


def verify_csrf(request: Request) -> None:
    if request.method in _SAFE_METHODS:
        return
    cookie = request.cookies.get(CSRF_COOKIE, "")
    header = request.headers.get(CSRF_HEADER, "")
    if not cookie or not header or not hmac.compare_digest(cookie, header):
        raise HTTPException(status_code=403, detail="Sesión inválida. Recargá la página e iniciá sesión nuevamente.")


def current_user(request: Request, container: ContainerDep) -> User:
    user = container.auth.current_user(request.cookies.get(SESSION_COOKIE))
    if user is None:
        raise HTTPException(status_code=401, detail="Iniciá sesión para continuar.")
    verify_csrf(request)
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_role(*roles: Role) -> Callable[..., User]:
    def dependency(user: CurrentUser) -> User:
        if not user.has_role(*roles):
            raise PermissionDeniedError("No tenés permisos para realizar esta acción.")
        return user

    return dependency


StaffUser = Annotated[User, Depends(require_role(Role.STAFF))]
AdminUser = Annotated[User, Depends(require_role(Role.ADMIN))]
