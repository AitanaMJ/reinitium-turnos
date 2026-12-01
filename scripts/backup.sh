#!/usr/bin/env sh
# Backup comprimido de PostgreSQL + imágenes subidas. Uso: ./scripts/backup.sh [directorio]
set -eu
DEST="${1:-./backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DEST"
. ./.env
docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner > "$DEST/reinitium-$STAMP.dump"
docker compose run --rm --no-deps -v "$(pwd)/$DEST:/backup" backend sh -c "tar czf /backup/media-$STAMP.tar.gz -C /app media" 
# Retención: 30 días
find "$DEST" -name 'reinitium-*.dump' -mtime +30 -delete
find "$DEST" -name 'media-*.tar.gz' -mtime +30 -delete
echo "Backup listo: $DEST/reinitium-$STAMP.dump"
