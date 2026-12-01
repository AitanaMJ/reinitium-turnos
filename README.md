# REINITIUM — Sistema de reservas y gestión de turnos

Sitio público + reservas online + panel administrativo para **REINITIUM — Recuperación Deportiva y Masajes**
(San Martín 56, 1.º piso, of. 3, Tafí Viejo, Tucumán). Desarrollado por GAP Programming.

| Capa | Tecnología |
|---|---|
| Frontend | React 19 + TypeScript estricto, Vite 6, Tailwind CSS 4, React Router 7, TanStack Query 5, React Hook Form + Zod, GSAP 3 + ScrollTrigger, Lucide |
| Backend | Python 3.13, FastAPI, SQLAlchemy 2, Alembic, Pydantic 2, Argon2id |
| Base de datos | PostgreSQL 16+ (probado en 18) con `btree_gist` y restricción `EXCLUDE USING gist` |
| Pruebas | Pytest (unitarias + integración contra PostgreSQL real, incluida concurrencia), Vitest, Playwright |
| Infraestructura | Docker Compose, Nginx (HTTPS, cabeceras de seguridad, rate limiting), Certbot |

Versiones exactas: [docs/VERSIONS.md](docs/VERSIONS.md) · Arquitectura: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) ·
API: [docs/API.md](docs/API.md) · Despliegue, backups y checklist: [docs/DEPLOY.md](docs/DEPLOY.md)

---

## 1. Estructura

```
REINITIUM-Turnos/
├── backend/
│   ├── app/
│   │   ├── domain/          # Entidades, reglas, motor de disponibilidad, contratos (sin FastAPI/SQLAlchemy)
│   │   ├── application/     # Casos de uso, puertos (UnitOfWork, Clock, Hasher…), exportaciones
│   │   ├── infrastructure/  # ORM, repositorios, UoW, consultas, seguridad, imágenes, WhatsApp, seed
│   │   ├── presentation/    # Routers, schemas HTTP, dependencias (auth/CSRF/roles), errores
│   │   ├── container.py     # Composition root (inyección de dependencias)
│   │   ├── cli.py           # init-catalog · seed-dev · create-admin
│   │   └── main.py
│   ├── alembic/             # Migraciones versionadas
│   └── tests/{unit,integration}
├── frontend/
│   ├── src/
│   │   ├── features/        # booking, services, authentication, dashboard, appointments,
│   │   │                    # customers, availability, settings, payments, landing
│   │   └── shared/          # api (http), ui, layout, hooks, lib, config (assets), types
│   ├── public/brand, public/images   # logo, OG, fotos reemplazables
│   ├── e2e/                 # Playwright
│   └── nginx/templates      # configuración de producción
├── docs/                    # Arquitectura, API (+ openapi.json), despliegue, versiones
├── scripts/                 # backup.sh / restore.sh
├── docker-compose.yml       # producción
└── docker-compose.dev.yml   # PostgreSQL para desarrollo
```

## 2. Puesta en marcha local (desarrollo)

Requisitos: Python 3.12+, Node 22+, PostgreSQL 16+ (local o `docker compose -f docker-compose.dev.yml up -d`).

```bash
# 1) Base de datos (una vez). Con PostgreSQL local:
#    CREATE ROLE reinitium LOGIN PASSWORD '<contraseña-local>' CREATEDB;
#    CREATE DATABASE reinitium OWNER reinitium;  CREATE DATABASE reinitium_test OWNER reinitium;

# 2) Backend
cd backend
python -m venv .venv
.venv\Scripts\activate            # Windows  (Linux/macOS: source .venv/bin/activate)
pip install -r requirements-dev.txt
copy .env.example .env            # ajustar DATABASE_URL y TOKEN_PEPPER
alembic upgrade head
python -m app.cli seed-dev        # catálogo + precios/duraciones/horarios FICTICIOS de prueba
python -m app.cli create-admin    # pide email, nombre y contraseña (oculta)
uvicorn app.main:app_factory --factory --reload --port 8000

# 3) Frontend (otra terminal)
cd frontend
npm install
npm run dev                       # http://localhost:5173 (proxy /api → :8000)
```

Si los puertos 8000/5173 están ocupados:
`VITE_PORT=5180 VITE_BACKEND_URL=http://127.0.0.1:8010 npm run dev` y levantar uvicorn con `--port 8010`
(ajustar `PUBLIC_BASE_URL` del backend al puerto del frontend).

| URL | Qué es |
|---|---|
| http://localhost:5173/ | Sitio público |
| http://localhost:5173/reservar | Reserva online |
| http://localhost:5173/admin | Panel administrativo (login en `/admin/login`) |
| http://localhost:8000/api/docs | Documentación OpenAPI interactiva (si `DOCS_ENABLED=true`) |

## 3. Datos iniciales: producción vs. desarrollo

- `python -m app.cli init-catalog` — **apto para producción**. Crea los 9 servicios reales (Masajes, Crioterapia,
  Sauna húmedo, Electroestimulación, Ventosas eléctricas, Elongación, Masaje con pistola, Botas de compresión,
  Terapia de contraste) **sin precio ni duración** y un profesional inicial. Los servicios incompletos **no se
  pueden reservar** hasta que el administrador cargue duración y precio. No crea horarios.
- `python -m app.cli seed-dev` — **sólo desarrollo**: completa precios, duraciones, recursos y horarios ficticios.
  Se niega a ejecutarse con `APP_ENV=production`.

## 4. Primer administrador

```bash
python -m app.cli create-admin                    # interactivo; la contraseña no se muestra
# En Docker (no interactivo), definir temporalmente ADMIN_EMAIL / ADMIN_NAME / ADMIN_PASSWORD en .env:
docker compose run --rm backend python -m app.cli create-admin
# …y luego borrar esas variables del .env.
```
Contraseña: mínimo 10 caracteres combinando letras con números o símbolos. Roles: `admin` (todo) y
`staff` (agenda, turnos, clientes, cobros; sin configuración ni servicios): `--role staff`.

## 5. Pruebas

```bash
# Backend (requiere PostgreSQL; la base de pruebas se recrea desde cero con las migraciones)
cd backend
rem Opcional: por defecto se usa DATABASE_URL de backend/.env con la base reinitium_test
set TEST_DATABASE_URL=postgresql+psycopg://reinitium:<contraseña-local>@127.0.0.1:5433/reinitium_test
pytest                       # unitarias + integración + concurrencia
ruff check app tests && mypy app
alembic check                # modelos y migraciones sincronizados

# Frontend
cd frontend
npm run typecheck && npm run lint && npm test && npm run build

# End-to-end: Playwright levanta SU PROPIO backend (8011) y Vite (5181) sobre la base aislada
# reinitium_e2e, recreada en cada corrida. No toca la base ni los servidores de desarrollo.
npx playwright install chromium
npm run e2e                  # escritorio 1440 px y móvil 390 px + pruebas visuales en 320/390/768/1366/1440
```

### Aislamiento de las bases de pruebas

- `pytest` usa `reinitium_test` y Playwright usa `reinitium_e2e`. Ambas se vacían en cada corrida.
- Protección: cualquier operación destructiva de pruebas (pytest, `python -m app.cli reset-e2e-db`, backend con
  `APP_ENV=test`) se **rechaza** si el nombre de la base no termina en `_test` o `_e2e`.
- El administrador de Playwright se crea en cada corrida con una contraseña aleatoria que no se guarda en disco.

### Registros de prueba en la base de desarrollo

Versiones anteriores de las pruebas E2E corrían contra la base de desarrollo y dejaron clientes
"Admin E2E" y "Prueba Automatizada" (eliminados el 30/11/2026, con backup previo en `backups/`). Si vuelven a
aparecer, para revisarlos y eliminarlos:

```bash
cd backend
.venv\Scripts\python -m app.cli test-data                    # sólo lectura: lista clientes, turnos y cobros
.venv\Scripts\python -m app.cli test-data --purge --confirm  # elimina SÓLO esos registros (queda en auditoría)
```

Hacer un backup antes (`pg_dump -Fc -d reinitium > antes-de-limpiar.dump`). Sólo se borran clientes cuyo nombre
y apellido coinciden exactamente con los marcadores de prueba, junto con sus turnos y cobros. Si la selección
cambia entre la revisión y el borrado, no se elimina nada.

Para restaurar un backup: `pg_restore --clean --if-exists -d reinitium backups/<archivo>.dump`.

### Horarios exactos e intervalo online

- En **Nuevo turno** y **Reprogramar** la hora de inicio se escribe libremente (24 h, cualquier minuto: 17:05, 17:23…).
  La grilla debajo son *Horarios sugeridos* que completan el campo. Un indicador muestra si ese horario está libre; el
  servidor vuelve a validarlo al guardar.
- **Horario excepcional** sólo sirve para salir del horario de atención, usar un descanso o pasar sobre un bloqueo:
  igual se valida que no se superponga con otro turno.
- **Horarios de atención → Configuración de reservas online**: intervalo entre horarios ofrecidos en la página de
  reservas (5, 10, 15, 20, 30 o 60 min; por defecto el que ya estaba configurado). No cambia la duración de los
  servicios.

### Sesiones ya realizadas

En **Nuevo turno → Sesión ya realizada** el panel permite elegir fechas hasta hoy y horarios que ya terminaron.
El turno se guarda como *Completado* (con una nota en el historial y un registro de auditoría) y, si se marca, con
su cobro en la misma operación. Se aplican las mismas validaciones de horario y superposición que para un turno
nuevo. El sitio público no permite fechas pasadas.

### Gestión avanzada de profesionales y recursos

Por defecto el panel es simple: no muestra profesionales, equipos ni salas. El backend sigue asignando
automáticamente un recurso compatible a cada turno (las tablas, la capacidad cargada y la restricción
`EXCLUDE USING gist` no cambian). Para volver a mostrar la gestión avanzada: `ADVANCED_RESOURCES=true` en el
`.env` del backend y reiniciarlo.

## 6. Reemplazo de logo y fotografías

- Logo: subirlo desde **Panel → Configuración → Logo**, o copiar `frontend/public/brand/logo.svg`.
- Fotos del sitio: copiar a `frontend/public/images/` con los nombres de
  [frontend/public/images/README.md](frontend/public/images/README.md). Mientras falten, se ven placeholders
  rotulados "Foto pendiente" (no se usan imágenes inventadas del local ni de personas).
- Imagen de cada servicio: **Panel → Servicios → Editar → Subir imagen** (se valida y convierte a WebP sin metadatos).

## 7. Producción

Ver [docs/DEPLOY.md](docs/DEPLOY.md): Docker Compose, HTTPS con Let's Encrypt, backups/restauración y checklist
previa a la salida a producción. No se realizó ningún deploy ni contratación de servicios.
