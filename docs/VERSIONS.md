# Versiones utilizadas

Todas las versiones están fijadas (sin rangos) en `backend/requirements*.txt` y `frontend/package.json` /
`package-lock.json`. Verificadas juntas: build, typecheck, lint y suites de pruebas ejecutadas el 28/11/2026.

## Backend (Python 3.13.15 local; imagen Docker `python:3.13-slim`)

| Paquete | Versión | Uso |
|---|---|---|
| fastapi | 0.115.12 | API REST + OpenAPI |
| uvicorn[standard] | 0.34.2 | Servidor ASGI |
| sqlalchemy | 2.0.41 | ORM / consultas |
| psycopg[binary] | 3.2.9 | Driver PostgreSQL |
| alembic | 1.16.1 | Migraciones |
| pydantic / pydantic-settings | 2.11.5 / 2.9.1 | Validación y configuración |
| email-validator | 2.2.0 | Validación de emails |
| argon2-cffi | 23.1.0 | Hash Argon2id |
| pillow | 11.2.1 | Validación/normalización de imágenes |
| python-multipart | 0.0.20 | Subida de archivos |
| tzdata | 2025.2 | Zonas horarias en Windows |
| pytest / httpx | 8.3.5 / 0.28.1 | Pruebas |
| ruff / mypy | 0.11.12 / 1.15.0 | Lint / tipos |

## Base de datos

PostgreSQL 16 o superior (desarrollo probado sobre PostgreSQL 18; Docker usa `postgres:17-alpine`).
Extensión requerida: `btree_gist` (la crea la migración inicial).

## Frontend (Node 22.18, npm 10.9)

| Paquete | Versión |
|---|---|
| react / react-dom | 19.1.0 |
| react-router | 7.6.2 |
| @tanstack/react-query | 5.80.2 |
| react-hook-form / @hookform/resolvers / zod | 7.57.0 / 5.0.1 / 3.25.51 |
| gsap | 3.13.0 |
| react-day-picker (grilla accesible del DatePicker, con estilos propios; trae date-fns 4.1.0) | 9.7.0 |
| lucide-react | 0.511.0 |
| tailwindcss / @tailwindcss/vite | 4.1.8 |
| vite / @vitejs/plugin-react | 6.3.5 / 4.5.1 |
| typescript | 5.8.3 |
| eslint / typescript-eslint | 9.28.0 / 8.33.1 |
| vitest / @testing-library/react / jsdom | 3.2.1 / 16.3.0 / 26.1.0 |
| @playwright/test | 1.52.0 (Chromium 136) |
| @fontsource/barlow-condensed / @fontsource-variable/manrope | 5.2.5 (fuentes autoalojadas) |

## Infraestructura

`nginx:1.27-alpine`, `postgres:17-alpine`, `certbot/certbot:v3.0.1`, `node:22-alpine` (build).
