"""Excepciones de dominio.

Son independientes de HTTP: la capa de presentación las traduce a códigos de estado.
Los mensajes están pensados para mostrarse al usuario final (español rioplatense).
"""


class DomainError(Exception):
    code = "domain_error"

    def __init__(self, message: str, *, details: dict | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or {}


class NotFoundError(DomainError):
    code = "not_found"


class ValidationError(DomainError):
    code = "validation_error"


class ConflictError(DomainError):
    code = "conflict"


class SlotUnavailableError(ConflictError):
    code = "slot_unavailable"

    def __init__(self, message: str = "Ese horario ya no está disponible. Elegí otro, por favor.") -> None:
        super().__init__(message)


class InvalidTransitionError(DomainError):
    code = "invalid_transition"


class ServiceNotBookableError(DomainError):
    code = "service_not_bookable"


class AuthenticationError(DomainError):
    code = "authentication_failed"


class AccountLockedError(DomainError):
    code = "account_locked"


class PermissionDeniedError(DomainError):
    code = "permission_denied"


class TokenInvalidError(DomainError):
    code = "token_invalid"

    def __init__(self, message: str = "El enlace no es válido o ya expiró.") -> None:
        super().__init__(message)


class PolicyViolationError(DomainError):
    code = "policy_violation"
