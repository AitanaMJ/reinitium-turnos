from __future__ import annotations

import secrets
from typing import Any

from fastapi import APIRouter, Depends, Request, Response

from app.domain.errors import AuthenticationError
from app.domain.users import User
from app.presentation.deps import (
    CSRF_COOKIE,
    SESSION_COOKIE,
    ContainerDep,
    CurrentUser,
    clear_session_cookies,
    client_ip,
    rate_limit,
    set_session_cookies,
)
from app.presentation.schemas.requests import ChangePasswordIn, LoginIn

router = APIRouter(prefix="/api/auth", tags=["Autenticación"])


def _user_out(user: User) -> dict[str, Any]:
    return {"id": user.id, "email": user.email, "full_name": user.full_name, "role": user.role.value}


def _features(c: ContainerDep) -> dict[str, bool]:
    """Funciones opcionales del panel (feature flags internos, configurados por entorno)."""
    return {"advanced_resources": c.config.advanced_resources}


@router.post("/login", dependencies=[Depends(rate_limit("login-ip", 10, 300))], summary="Iniciar sesión")
def login(body: LoginIn, request: Request, response: Response, c: ContainerDep) -> dict[str, Any]:
    # Límite adicional por cuenta+IP (además del bloqueo de cuenta tras 5 fallos).
    key = f"login-account:{body.email.strip().lower()}:{client_ip(request, c)}"
    if c.config.rate_limit_enabled:
        allowed, _ = c.rate_limiter.hit(key, 8, 900)
        if not allowed:
            raise AuthenticationError("Demasiados intentos. Esperá unos minutos.")
    result = c.auth.login(body.email, body.password)
    csrf = secrets.token_urlsafe(32)
    set_session_cookies(response, c, result.session_token, csrf)
    return {"user": _user_out(result.user), "csrf_token": csrf, "features": _features(c)}


@router.post("/logout", status_code=204, summary="Cerrar sesión")
def logout(request: Request, response: Response, c: ContainerDep) -> Response:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        c.auth.logout(token)
    clear_session_cookies(response, c)
    response.status_code = 204
    return response


@router.get("/me", summary="Usuario actual")
def me(user: CurrentUser, request: Request, response: Response, c: ContainerDep) -> dict[str, Any]:
    csrf = request.cookies.get(CSRF_COOKIE)
    if not csrf:
        csrf = secrets.token_urlsafe(32)
        response.set_cookie(
            CSRF_COOKIE,
            csrf,
            httponly=False,
            secure=c.config.cookie_secure,
            samesite="strict",
            path="/",
            max_age=12 * 3600,
            domain=c.config.cookie_domain,
        )
    return {"user": _user_out(user), "csrf_token": csrf, "features": _features(c)}


@router.post(
    "/change-password",
    status_code=204,
    dependencies=[Depends(rate_limit("pwd", 10, 900))],
    summary="Cambiar contraseña",
)
def change_password(body: ChangePasswordIn, user: CurrentUser, request: Request, c: ContainerDep) -> Response:
    assert user.id is not None
    c.auth.change_password(user.id, body.current_password, body.new_password, request.cookies.get(SESSION_COOKIE, ""))
    return Response(status_code=204)
