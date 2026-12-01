"""Manejo centralizado de errores: dominio → HTTP, sin filtrar detalles internos."""

from __future__ import annotations

import logging
import uuid

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.domain import errors as e

logger = logging.getLogger("reinitium.errors")

_STATUS: list[tuple[type[e.DomainError], int]] = [
    (e.NotFoundError, 404),
    (e.SlotUnavailableError, 409),
    (e.ConflictError, 409),
    (e.InvalidTransitionError, 409),
    (e.ServiceNotBookableError, 422),
    (e.ValidationError, 422),
    (e.AuthenticationError, 401),
    (e.AccountLockedError, 429),
    (e.PermissionDeniedError, 403),
    (e.TokenInvalidError, 404),
    (e.PolicyViolationError, 409),
]


def _body(code: str, message: str, details: object = None) -> dict[str, object]:
    return {"error": {"code": code, "message": message, "details": details}}


_FIELD_LABELS = {
    "first_name": "nombre",
    "last_name": "apellido",
    "phone": "teléfono",
    "email": "email",
    "starts_at": "horario",
    "service_id": "servicio",
    "password": "contraseña",
}


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(e.DomainError)
    async def domain_error(_: Request, exc: e.DomainError) -> JSONResponse:
        status = next((code for cls, code in _STATUS if isinstance(exc, cls)), 400)
        return JSONResponse(_body(exc.code, exc.message, exc.details or None), status_code=status)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields = []
        for err in exc.errors():
            loc = [str(p) for p in err.get("loc", []) if p not in ("body", "query", "path")]
            fields.append({"field": ".".join(loc), "message": err.get("msg", "Valor inválido")})
        first = fields[0]["field"].split(".")[-1] if fields else ""
        label = _FIELD_LABELS.get(first, first)
        message = f"Revisá el campo «{label}»." if label else "Revisá los datos enviados."
        return JSONResponse(_body("validation_error", message, fields), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        message = exc.detail if isinstance(exc.detail, str) else "Error"
        if exc.status_code == 404 and message == "Not Found":
            message = "Recurso no encontrado."
        return JSONResponse(
            _body(f"http_{exc.status_code}", message),
            status_code=exc.status_code,
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception) -> JSONResponse:
        incident = uuid.uuid4().hex[:12]
        # Sólo método/ruta: nunca cuerpo, query ni cabeceras (pueden contener datos personales o tokens).
        logger.exception("Error no controlado [%s] %s %s", incident, request.method, request.url.path)
        return JSONResponse(
            _body("internal_error", f"Ocurrió un error inesperado. Código de incidente: {incident}."),
            status_code=500,
        )
