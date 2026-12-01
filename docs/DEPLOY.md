# Despliegue, backups y checklist de producción

> No se realizó ningún deploy, push ni contratación de servicios. Esta guía describe cómo hacerlo cuando el
> cliente lo autorice. **Docker no estaba instalado en el entorno de desarrollo**, por lo que los archivos de
> Docker/Nginx se escribieron siguiendo prácticas estándar pero **no fueron construidos ni ejecutados**: validarlos
> en el servidor de destino antes de la salida a producción.

## 1. Servidor recomendado

VPS Linux (Ubuntu 24.04 LTS), 1 vCPU / 2 GB RAM / 25 GB SSD es suficiente. Docker Engine + plugin Compose.
DNS: registro A del dominio apuntando al servidor. Puertos 80 y 443 abiertos; 5432 **cerrado** al exterior.

## 2. Primera instalación

```bash
git clone <repositorio-privado> reinitium && cd reinitium
cp .env.example .env && nano .env          # completar TODOS los "CAMBIAR"
python3 -c "import secrets; print(secrets.token_urlsafe(48))"   # para TOKEN_PEPPER y POSTGRES_PASSWORD

# Certificado HTTPS inicial (Let's Encrypt, modo standalone, antes de levantar Nginx):
mkdir -p infra/certbot/conf infra/certbot/www
docker compose run --rm -p 80:80 certbot certonly --standalone \
  -d reinitium.com.ar --email <email-del-cliente> --agree-tos --no-eff-email

docker compose up -d --build                # db + backend (aplica migraciones) + web
docker compose run --rm backend python -m app.cli init-catalog
docker compose run --rm backend python -m app.cli create-admin   # usar ADMIN_* temporales o modo interactivo (-it)
```

Luego, desde el panel: configurar horarios, profesionales/recursos, duración y precio de cada servicio,
políticas, FAQs pendientes, medios de pago, logo y modo de confirmación.

Renovación de certificados (cron diario):
```bash
0 4 * * * cd /ruta/reinitium && docker compose run --rm certbot renew --webroot -w /var/www/certbot && docker compose exec web nginx -s reload
```

## 3. Actualizaciones

```bash
./scripts/backup.sh
git pull && docker compose up -d --build    # las migraciones se aplican al iniciar el backend
```
Revertir una migración: `docker compose run --rm backend alembic downgrade -1`.

## 4. Backups y restauración

- `./scripts/backup.sh [dir]` — `pg_dump` en formato custom + tar de imágenes subidas; retiene 30 días.
- Programar diario: `30 3 * * * cd /ruta/reinitium && ./scripts/backup.sh /ruta/backups >> backup.log 2>&1`
- **Copiar los backups fuera del servidor** (otro proveedor o almacenamiento del cliente).
- Restaurar: `./scripts/restore.sh backups/reinitium-AAAAMMDD-HHMMSS.dump` (pide confirmación escribiendo
  RESTAURAR; detiene el backend durante la operación). Imágenes: `tar xzf media-….tar.gz` dentro del volumen `media`.
- Probar una restauración en un entorno aparte al menos una vez antes de lanzar.

Sin Docker (PostgreSQL local): `pg_dump -Fc -d reinitium > reinitium.dump` y `pg_restore --clean --if-exists -d reinitium reinitium.dump`.

## 5. Escalado y límites conocidos

- El rate limiter de aplicación es en memoria: correr **un solo worker** de uvicorn (configurado así). Si se
  necesitan varias réplicas, reemplazarlo por Redis; Nginx ya aplica un límite global por IP.
- Imágenes en volumen local (`media`). Para varias réplicas, mover a almacenamiento de objetos implementando el
  puerto `ImageStorage`.

## 6. Checklist previa a producción

**Configuración y secretos**
- [ ] `.env` con `APP_ENV=production`, `COOKIE_SECURE=true`, `DOCS_ENABLED=false`, `TRUST_PROXY_HEADERS=true`.
- [ ] `TOKEN_PEPPER` y `POSTGRES_PASSWORD` aleatorios (32+ caracteres), guardados en un gestor de contraseñas.
      (Cambiar `TOKEN_PEPPER` invalida sesiones y enlaces de gestión existentes.)
- [ ] `PUBLIC_BASE_URL` y `CORS_ORIGINS` con el dominio definitivo (https).
- [ ] Variables `ADMIN_*` eliminadas del `.env` luego de crear el administrador.
- [ ] Dominio definitivo reemplazado en `frontend/index.html` (canonical/JSON-LD), `public/robots.txt` y `public/sitemap.xml`.

**Datos del negocio (los completa el cliente)**
- [ ] Duración y precio reales de cada servicio (sin ellos no se puede reservar online).
- [ ] Horarios de atención, descansos, feriados del año.
- [ ] Profesional(es) con nombre real y recursos/equipos con su cantidad real.
- [ ] Respuestas de FAQs marcadas entre corchetes (medios de pago, preparación previa).
- [ ] Políticas de reserva y cancelación revisadas por el cliente.
- [ ] Modo de confirmación elegido (manual por defecto).
- [ ] Logo original, fotografías reales (hero, experiencia, espacio) e imágenes de servicios.
- [ ] `og-image.png` y `apple-touch-icon.png` definitivos (los actuales son tipográficos provisorios).
- [ ] No se usó `seed-dev` en la base de producción.

**Infraestructura**
- [ ] HTTPS activo y renovación automática probada; HTTP redirige a HTTPS.
- [ ] Puerto 5432 no expuesto; firewall con sólo 22/80/443.
- [ ] Backup diario programado, copia externa y una restauración de prueba realizada.
- [ ] `docker compose ps` saludable; `GET /api/health` responde `ok`.

**Verificación funcional**
- [ ] Reserva de punta a punta desde un celular real, enlace de gestión, cancelación y reprogramación.
- [ ] Login del panel, confirmación de un turno, registro de cobro, exportación CSV.
- [ ] Enlaces de WhatsApp abren con el número y mensaje correctos.
