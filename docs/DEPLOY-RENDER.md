# Demo en Render (plan gratuito)

Demostración pública para que el cliente pruebe el sistema desde cualquier dispositivo. **No es producción**: la
producción sigue documentada en [DEPLOY.md](DEPLOY.md) (VPS + Docker Compose + Nginx).

## Arquitectura

```
Navegador ──HTTPS──► reinitium-demo.onrender.com  (servicio web gratuito, Docker: Dockerfile.render)
                      │  FastAPI: pantalla de acceso a la demo → API (/api) + imágenes (/media) + frontend (build)
                      └──red privada──► reinitium-demo-db  (PostgreSQL gratuito, base reinitium_demo, sin acceso público)
```

- **Un solo dominio** para la página pública, el panel y la API: cookies de sesión `Secure`/`HttpOnly`, CSRF
  double-submit y CORS limitado a la propia URL, igual que en producción.
- **Pantalla de acceso propia** (`/acceso-demo`, `DEMO_MODE=true`): código de acceso, cookie firmada por 7 días,
  límite de intentos por IP. Reemplaza la ventana nativa de autenticación del navegador.
- **noindex**: cabecera `X-Robots-Tag` en todas las respuestas, `robots.txt` que bloquea todo y nada es visible sin
  el código.
- **Imágenes**: el disco de Render es efímero (se borra en cada reinicio o deploy), por eso `MEDIA_STORAGE=database`
  guarda las imágenes subidas en PostgreSQL (tabla `media_files`, ya validadas y re-codificadas a WebP).
- **Migraciones y datos**: `deploy/render/start.sh` ejecuta `alembic upgrade head` y `python -m app.cli seed-demo`
  (idempotente; sólo con `DEMO_MODE=true`) antes de iniciar. `btree_gist` y la restricción `EXCLUDE USING gist` son
  compatibles: Render la soporta desde PostgreSQL 13 y es una extensión *trusted* (la crea el dueño de la base).
- **Datos**: catálogo con precios y duraciones ficticios, personas inventadas (teléfonos 381 555 01xx) y un
  administrador temporal. Nunca se cargan datos reales ni backups.

## Variables de entorno (render.yaml)

| Variable | Valor | Origen |
|---|---|---|
| `DATABASE_URL` | conexión interna a `reinitium-demo-db` | automático |
| `TOKEN_PEPPER` | secreto aleatorio | generado por Render |
| `DEMO_ACCESS_CODE` | código de acceso a la demo (8+ caracteres) | **se carga a mano** |
| `DEMO_ADMIN_PASSWORD` | contraseña del administrador temporal (10+) | **se carga a mano** |
| `PUBLIC_BASE_URL`, `CORS_ORIGINS` | la URL del servicio | `RENDER_EXTERNAL_URL` (automático) |
| resto | `APP_ENV=production`, `COOKIE_SECURE=true`, `DOCS_ENABLED=false`, `DEMO_MODE=true`… | fijos |

## Crear la demo

1. Render → **New → Blueprint** → elegir el repositorio privado → rama `main` → Render lee `render.yaml`.
2. Completar `DEMO_ACCESS_CODE` y `DEMO_ADMIN_PASSWORD` cuando los pida → **Apply**. Ambos servicios son `free`.
3. Esperar el primer deploy (build de Docker, varios minutos). La URL aparece en el servicio `reinitium-demo`.

## Actualizar

- Con `autoDeploy: true`, cada `git push` a `main` vuelve a construir y desplegar (las migraciones corren solas).
- Cambiar el código de acceso: Render → `reinitium-demo` → Environment → `DEMO_ACCESS_CODE` → Save (redeploy
  automático). Invalida todos los accesos anteriores.
- La contraseña del administrador se usa sólo al crearlo; después se cambia desde el panel o recreando la base.

## Eliminar

Render → `reinitium-demo` → Settings → **Delete Web Service**, y `reinitium-demo-db` → Settings → **Delete Database**
(borra los datos de la demo). Opcional: borrar el Blueprint y el repositorio de GitHub.

## Límites del plan gratuito

- El servicio web se suspende tras 15 min sin tráfico; la primera visita luego tarda ~1 min en responder.
- 750 horas de instancia gratuitas por mes y por workspace.
- PostgreSQL gratuito: 1 GB y **vence a los 30 días** de creado (14 días de gracia para pasar a un plan pago; luego
  se borra). Para seguir gratis: crear una base nueva y volver a desplegar (los datos ficticios se recargan solos).
- Sin backups automáticos en el plan gratuito. Un solo worker (el rate limiter vive en memoria).
