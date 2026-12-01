#!/usr/bin/env sh
# Restaura un backup. ¡Reemplaza los datos actuales! Uso: ./scripts/restore.sh backups/reinitium-AAAAMMDD-HHMMSS.dump
set -eu
FILE="$1"
. ./.env
printf "Esto reemplazará la base %s. Escribí RESTAURAR para continuar: " "$POSTGRES_DB"
read -r CONFIRM
[ "$CONFIRM" = "RESTAURAR" ] || { echo "Cancelado."; exit 1; }
docker compose stop backend
docker compose exec -T db pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner < "$FILE"
docker compose start backend
echo "Restauración completa."
