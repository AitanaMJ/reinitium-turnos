"""Configuración por variables de entorno (12-factor)."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class AppConfig(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["development", "test", "production"] = "development"
    # Sin credenciales por defecto: se define en backend/.env (local) o en el entorno del hosting.
    database_url: str = "postgresql+psycopg://reinitium@localhost:5432/reinitium"
    # Secreto usado como "pepper" HMAC para las huellas de tokens de sesión y de gestión.
    token_pepper: str = Field(default="dev-only-pepper-change-me", min_length=16)
    public_base_url: str = "http://localhost:5173"
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173"]
    cookie_secure: bool = False
    cookie_domain: str | None = None
    media_dir: Path = BACKEND_DIR / "media"
    media_url: str = "/media"
    max_upload_mb: int = 5
    log_level: str = "INFO"
    trust_proxy_headers: bool = False
    # Cabeceras (separadas por coma, en orden de preferencia) con la IP real del cliente cuando
    # trust_proxy_headers=true. Nginx propio: X-Real-IP. Render: True-Client-IP / X-Forwarded-For.
    client_ip_header: str = "x-real-ip"
    rate_limit_enabled: bool = True
    docs_enabled: bool = True
    # Gestión avanzada de profesionales/recursos en el panel. Desactivada: el panel queda simple y el
    # backend sigue asignando recursos compatibles automáticamente (las tablas y restricciones no cambian).
    advanced_resources: bool = False
    # Imágenes subidas: "local" (disco, MEDIA_DIR) o "database" (PostgreSQL; para hostings con disco efímero).
    media_storage: Literal["local", "database"] = "local"
    # Build del frontend a servir desde la misma API (un solo dominio sin Nginx). Vacío = no se sirve.
    frontend_dist: Path | None = None
    # Modo demostración: pantalla de acceso con código, noindex y carga de datos ficticios (seed-demo).
    demo_mode: bool = False
    demo_access_code: str | None = None

    @field_validator("database_url", mode="after")
    @classmethod
    def _psycopg_driver(cls, v: str) -> str:
        # Los proveedores entregan postgres:// o postgresql://; SQLAlchemy necesita el driver explícito.
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix) :]
        return v

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split(cls, v: object) -> object:
        if isinstance(v, str) and not v.startswith("["):
            return [o.strip() for o in v.split(",") if o.strip()]
        return v

    @model_validator(mode="after")
    def _production_guards(self) -> AppConfig:
        if self.app_env == "test":
            from app.infrastructure.db.safety import assert_disposable_database

            assert_disposable_database(self.database_url)
        if self.app_env == "production":
            if "dev-only" in self.token_pepper or len(self.token_pepper) < 32:
                raise ValueError("TOKEN_PEPPER debe ser un secreto aleatorio de 32+ caracteres en producción.")
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE debe ser true en producción.")
            if any(o == "*" for o in self.cors_origins):
                raise ValueError("CORS_ORIGINS no puede ser '*' en producción.")
        if self.demo_mode and len(self.demo_access_code or "") < 8:
            raise ValueError("DEMO_ACCESS_CODE (8+ caracteres) es obligatorio cuando DEMO_MODE=true.")
        return self

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


@lru_cache
def get_config() -> AppConfig:
    return AppConfig()
