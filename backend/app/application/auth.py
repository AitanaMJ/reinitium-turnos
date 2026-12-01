"""Autenticación de administradores con sesiones opacas almacenadas del lado servidor."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta

from app.application.ports import Clock, PasswordHasher, SecretTokenService, UnitOfWorkFactory
from app.domain.errors import AccountLockedError, AuthenticationError, ConflictError, ValidationError
from app.domain.users import Role, User, validate_password_strength

SESSION_TTL = timedelta(hours=12)
_GENERIC_ERROR = "Email o contraseña incorrectos."


@dataclass(frozen=True, slots=True)
class LoginResult:
    user: User
    session_token: str


class AuthService:
    def __init__(
        self, uow_factory: UnitOfWorkFactory, clock: Clock, hasher: PasswordHasher, tokens: SecretTokenService
    ) -> None:
        self._uow_factory = uow_factory
        self._clock = clock
        self._hasher = hasher
        self._tokens = tokens
        # Hash ficticio para igualar tiempos cuando el email no existe (evita enumeración de usuarios).
        self._dummy_hash = hasher.hash("dummy-password-for-timing")

    def login(self, email: str, password: str) -> LoginResult:
        now = self._clock.now()
        with self._uow_factory() as uow:
            user = uow.users.get_by_email(email.strip().lower())
            if user is None or not user.active:
                self._hasher.verify(self._dummy_hash, password)
                raise AuthenticationError(_GENERIC_ERROR)
            if user.is_locked(now):
                raise AccountLockedError("Demasiados intentos fallidos. Probá de nuevo en unos minutos.")
            if not self._hasher.verify(user.password_hash, password):
                user.register_failed_login(now)
                uow.users.update(user)
                uow.audit.add(
                    actor_user_id=user.id, action="auth.login_failed", entity="user", entity_id=str(user.id), details={}
                )
                uow.commit()
                raise AuthenticationError(_GENERIC_ERROR)
            if self._hasher.needs_rehash(user.password_hash):
                user.password_hash = self._hasher.hash(password)
            user.register_successful_login(now)
            uow.users.update(user)
            token = self._tokens.generate()
            assert user.id is not None
            uow.sessions.add(user.id, self._tokens.digest(token), now + SESSION_TTL)
            uow.audit.add(actor_user_id=user.id, action="auth.login", entity="user", entity_id=str(user.id), details={})
            uow.commit()
            return LoginResult(user, token)

    def current_user(self, session_token: str | None) -> User | None:
        if not session_token:
            return None
        with self._uow_factory() as uow:
            user_id = uow.sessions.find_user_id(self._tokens.digest(session_token), self._clock.now())
            if user_id is None:
                return None
            user = uow.users.get(user_id)
            return user if user and user.active else None

    def logout(self, session_token: str) -> None:
        with self._uow_factory() as uow:
            uow.sessions.delete(self._tokens.digest(session_token))
            uow.commit()

    def change_password(self, user_id: int, current: str, new: str, session_token: str) -> None:
        validate_password_strength(new)
        with self._uow_factory() as uow:
            user = uow.users.get(user_id)
            if user is None or not self._hasher.verify(user.password_hash, current):
                raise AuthenticationError("La contraseña actual no es correcta.")
            if current == new:
                raise ValidationError("La nueva contraseña debe ser distinta de la actual.")
            user.password_hash = self._hasher.hash(new)
            uow.users.update(user)
            # Se cierran las demás sesiones abiertas.
            uow.sessions.delete_for_user(user_id, except_hash=self._tokens.digest(session_token))
            uow.audit.add(
                actor_user_id=user_id, action="auth.password_changed", entity="user", entity_id=str(user_id), details={}
            )
            uow.commit()

    def create_user(self, email: str, full_name: str, password: str, role: Role) -> User:
        """Usado por la CLI de alta del primer administrador."""
        validate_password_strength(password)
        email = email.strip().lower()
        if "@" not in email:
            raise ValidationError("Email inválido.")
        with self._uow_factory() as uow:
            if uow.users.get_by_email(email) is not None:
                raise ConflictError("Ya existe un usuario con ese email.")
            user = uow.users.add(User(None, email, full_name.strip() or email, role, self._hasher.hash(password)))
            uow.audit.add(
                actor_user_id=None,
                action="user.create",
                entity="user",
                entity_id=str(user.id),
                details={"role": role.value},
            )
            uow.commit()
            return user
