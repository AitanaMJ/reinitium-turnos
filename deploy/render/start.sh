#!/bin/sh
# Arranque de la demo en Render: migraciones, datos ficticios (idempotente) y API + frontend en un solo proceso.
# En el plan gratuito no hay "pre-deploy command", por eso las migraciones corren aquí antes de iniciar.
set -eu

# Render informa la URL pública del servicio; se usa para los enlaces de gestión de turnos y para CORS.
: "${PUBLIC_BASE_URL:=${RENDER_EXTERNAL_URL:-}}"
: "${CORS_ORIGINS:=$PUBLIC_BASE_URL}"
export PUBLIC_BASE_URL CORS_ORIGINS

alembic upgrade head
python -m app.cli seed-demo

# Un solo worker: el rate limiter vive en memoria. Sólo el proxy de Render llega al contenedor.
exec uvicorn app.main:app_factory --factory --host "${HOST:-0.0.0.0}" --port "${PORT:-10000}" \
  --proxy-headers --forwarded-allow-ips='*' --no-access-log
