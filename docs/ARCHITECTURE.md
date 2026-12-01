# Arquitectura

Monolito modular con Clean Architecture. Un solo proceso FastAPI, una base PostgreSQL y un frontend SPA
servido por Nginx. Sin microservicios ni colas: el volumen de un centro de recuperación no los justifica.

```
Presentation (FastAPI routers, schemas, deps)  ──►  Application (casos de uso, puertos)  ──►  Domain
        ▲                                                   ▲
        └──────────── Infrastructure (SQLAlchemy, Argon2, Pillow, WhatsApp) implementa los puertos
                       app/container.py conecta todo (composition root)
```

## Capas del backend

| Capa | Contenido | Depende de |
|---|---|---|
| `domain/` | `Appointment` + máquina de estados, `Service`/`Resource`, `Customer` + normalización de teléfonos, `Payment`, `BusinessSettings`, `User` (bloqueo por intentos), **motor de disponibilidad** (`availability.py`, función pura), contratos de repositorio (`repositories.py`, `Protocol`) y excepciones | Sólo librería estándar |
| `application/` | Casos de uso (`CreateOnlineBooking`, `CreateManualAppointment`, `RescheduleAppointment`, `ChangeAppointmentStatus`, `ManagementLinks`, `AuthService`, `CatalogService`, `ScheduleService`, `PaymentService`, `SettingsService`, `CsvExporter`), puertos (`UnitOfWork`, `Clock`, `PasswordHasher`, `SecretTokenService`, `ImageStorage`, `CustomerMessenger`) y el contrato de lecturas `AdminQueries` | Domain |
| `infrastructure/` | Modelos ORM, repositorios SQL, `SqlAlchemyUnitOfWork`, consultas de lectura, Argon2id, tokens HMAC, rate limiter, almacenamiento de imágenes, adaptador WhatsApp manual, seed, configuración | Application, Domain, librerías |
| `presentation/` | Routers (`public`, `auth`, `admin_appointments`, `admin_config`), schemas Pydantic, dependencias de autenticación/CSRF/roles/rate limit, manejo centralizado de errores | Application (vía contenedor) |

### SOLID aplicado (con criterio)

- **SRP**: cada caso de uso tiene una responsabilidad; los routers sólo traducen HTTP ↔ comandos.
- **OCP**: nuevos canales de mensajería (WhatsApp Business API) se agregan implementando `CustomerMessenger`
  sin tocar casos de uso; nuevas reglas de disponibilidad se agregan al motor puro.
- **LSP**: cualquier implementación de los `Protocol` (p. ej. un `FakeClock` en pruebas) es intercambiable; las
  pruebas de integración usan un reloj simulado sin modificar código productivo.
- **ISP**: un contrato por repositorio (`ServiceRepository`, `AppointmentRepository`, …) en vez de un DAO gigante;
  las lecturas del panel están separadas (`AdminQueries`).
- **DIP**: los casos de uso reciben `UnitOfWorkFactory`, `Clock`, `SecretTokenService`, etc.; las implementaciones
  concretas se eligen sólo en `container.py`.

Decisión pragmática: los listados/métricas del panel (CQRS liviano) no reconstruyen entidades de dominio; se
resuelven con consultas SQL optimizadas que devuelven estructuras planas. Las escrituras siempre pasan por casos
de uso y Unit of Work.

## Disponibilidad y prevención de turnos superpuestos

1. **Cálculo (backend, función pura)** — `domain/availability.py::compute_slots` recibe: franjas del día (los
   descansos son huecos entre franjas), feriados/días especiales ya resueltos, bloqueos (globales o por recurso),
   ocupación existente, intervalo de grilla, anticipación mínima/máxima y la duración + preparación del servicio.
   Devuelve inicios válidos y los recursos que se asignarían.
2. **Recursos y capacidad** — Todo lo que se ocupa es un `resource` (`professional`, `equipment`, `room`).
   Un servicio puede requerir un profesional (se elige cualquiera libre) y/o uno de sus recursos candidatos
   (`service_resources`). Dos pares de botas = dos recursos ⇒ capacidad 2. Hoy hay un profesional; agregar más
   no requiere cambiar lógica.
3. **Garantía en base de datos** — cada turno inserta filas en `appointment_allocations(resource_id, period
   tstzrange, active)` con:
   ```sql
   EXCLUDE USING gist (resource_id WITH =, period WITH &&) WHERE (active)
   ```
   `period` incluye el tiempo de preparación. Si dos reservas concurrentes eligen el mismo recurso, PostgreSQL
   rechaza la segunda (SQLSTATE 23P01) dentro de un SAVEPOINT; el caso de uso prueba la siguiente combinación de
   recursos y, si no hay, responde 409 "Ese horario ya no está disponible". Cancelar marca `active = false`
   (se conserva el historial).
4. **Pruebas** — `tests/integration/test_concurrency.py` lanza 2 y 12 solicitudes simultáneas (con barrera de
   hilos) contra PostgreSQL real: siempre exactamente 1 éxito; con 2 unidades de un equipo, exactamente 2.

## Modelo de datos

`roles`, `users`, `user_sessions`, `customers` (teléfono E.164 único), `service_categories`, `services`,
`resources`, `service_resources`, `business_hours`, `schedule_exceptions`, `blocked_slots`, `appointments`
(snapshots de nombre, duración y precio), `appointment_allocations`, `appointment_status_history`,
`appointment_management_tokens`, `payments` (NUMERIC(12,2)), `business_settings` (clave/valor JSONB),
`audit_logs`. Ajuste respecto del pedido: **profesionales y recursos comparten la tabla `resources`** (campo
`kind`), lo que permite que la misma restricción de exclusión proteja a ambos sin duplicar lógica.

Fechas en `timestamptz` (UTC; la conexión fuerza `timezone=UTC`). La agenda se interpreta en
`America/Argentina/Tucuman` (configurable) y el frontend formatea con `Intl` en esa zona.

## Estados del turno

```
pending ──► confirmed ──► in_progress ──► completed
   │            │──► completed
   │            │──► no_show
   └──► cancelled ◄──┘
```
Transiciones inválidas → 409 `invalid_transition`. Toda transición queda en `appointment_status_history`
(quién, cuándo, origen, nota). Sólo `pending`/`confirmed` se reprograman.

## Seguridad

- Contraseñas Argon2id (m=64 MiB, t=3, p=2) con rehash automático; bloqueo de cuenta tras 5 fallos (15 min);
  mensajes genéricos y hash ficticio contra enumeración de usuarios.
- Sesiones opacas del lado servidor (`user_sessions`, huella HMAC-SHA256 con `TOKEN_PEPPER`), cookie `rn_session`
  HttpOnly + SameSite=Lax + Secure en producción, 12 h. Cambiar contraseña cierra las demás sesiones.
- CSRF double-submit: cookie `rn_csrf` (SameSite=Strict) + cabecera `X-CSRF-Token` en toda escritura del panel.
- Roles `admin`/`staff` validados en backend.
- Enlaces de gestión sin login: token de 256 bits (`secrets.token_urlsafe(32)`), sólo se guarda su HMAC,
  expiran al día siguiente del turno y son revocables/regenerables desde el panel. No se registran en logs.
- Rate limiting en aplicación (login, reservas, gestión, lecturas públicas) + `limit_req` en Nginx; honeypot
  anti-spam en el formulario.
- SQL siempre parametrizado (SQLAlchemy); React escapa la salida (sin `dangerouslySetInnerHTML`); CSP estricta.
- Imágenes: tamaño máximo, decodificación real con Pillow, formatos JPG/PNG/WebP, límite de píxeles,
  re-codificación a WebP sin EXIF.
- CSV con neutralización de fórmulas (`=`, `+`, `-`, `@`).
- Errores centralizados: sin trazas al cliente; los logs sólo registran método y ruta (sin cuerpos ni tokens).
- Auditoría (`audit_logs`) de toda operación administrativa, exportaciones y logins.

## Frontend

Organizado por funcionalidades (`features/*`) con `api.ts` (TanStack Query), componentes y validaciones Zod
separados de la presentación. `shared/` contiene el cliente HTTP, UI base accesible, layouts y utilidades.
Rutas con `lazy()` (el sitio público no descarga el panel). GSAP se ejecuta dentro de `gsap.context` con limpieza
y se desactiva por completo con `prefers-reduced-motion`.

### Componentes compartidos de formulario (`shared/ui`)

| Componente | Uso |
|---|---|
| `DatePicker` | Campo DD/MM/AAAA editable + calendario (react-day-picker con estilos propios). Semana desde el lunes, español, mínimo/máximo, Hoy/Limpiar, teclado completo. Entrega `YYYY-MM-DD`. |
| `TimePicker` | Hora 24 h (`HH:mm`) escribible + sugerencias por intervalo. Combobox accesible, compatible con React Hook Form. |
| `AvailableTimeSlots` | Grilla de horarios libres calculados por el backend (panel y sitio público). |
| `SelectMenu` | Select propio accesible (combobox de sólo selección). |
| `FloatingPanel` | Base de los desplegables: Popover API (capa superior), se reubica y nunca queda recortado por modales o contenedores con scroll. |
| `Pagination`, `SegmentedControl` | Paginación de 10 registros y filtros rápidos. |
| `Dialog` | Modal anclado arriba, encabezado y acciones fijas, pantalla completa opcional en celulares. |

Los listados guardan filtros, orden y página en la URL (`useListParams`); las búsquedas usan
`useDebouncedValue` (350 ms). Filtrado, orden y paginación se resuelven en el servidor.

### Disponibilidad: una sola regla para horarios exactos y grilla

`domain.availability.check_start` valida un inicio exacto: anticipación y período habilitado, que la sesión completa
entre en una franja (descansos y feriados ya resueltos), bloqueos generales y capacidad real (sesión + preparación con
recursos libres). La usan los tres caminos, sin lógica duplicada:

| Camino | Grilla (`on_grid`) | Horario excepcional (`ignore_hours`) |
|---|---|---|
| Reserva y reprogramación online / horarios ofrecidos | sí: intervalo configurado | no |
| Alta y reprogramación desde el panel | no: cualquier minuto | opcional: omite franjas, bloqueos y anticipación; nunca la capacidad |
| Indicador del panel (`/availability/check`) | no | según el formulario |

La restricción `EXCLUDE USING gist` sigue siendo la garantía final ante solicitudes concurrentes. Nadie reprograma a
una fecha u hora pasada.

### Gestión de recursos simplificada (feature flag)

`ADVANCED_RESOURCES` (backend) se expone en `/api/auth/me` como `features.advanced_resources`. Con `false`
(valor por defecto) el panel oculta profesionales/recursos; los casos de uso no cambian: la asignación de un
recurso libre compatible es automática y la exclusión en PostgreSQL sigue impidiendo superposiciones. Al editar
un servicio sin enviar `requires_professional`/`resource_ids`, el backend conserva la configuración existente.
