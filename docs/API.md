# API REST

- Especificación completa OpenAPI 3: [`openapi.json`](openapi.json) (exportada desde la app) o interactiva en
  `/api/docs` y `/api/redoc` cuando `DOCS_ENABLED=true`.
- JSON en UTF-8. Fechas ISO 8601 **con zona horaria** (las respuestas usan UTC). Importes como texto decimal (`"15000.00"`).
- Errores: `{"error": {"code": "slot_unavailable", "message": "Ese horario ya no está disponible…", "details": null}}`

| Código HTTP | `error.code` típicos |
|---|---|
| 401 | `authentication_failed`, `http_401` (sin sesión) |
| 403 | `permission_denied`, `http_403` (CSRF inválido) |
| 404 | `not_found`, `token_invalid` |
| 409 | `slot_unavailable`, `invalid_transition`, `conflict`, `policy_violation` |
| 422 | `validation_error`, `service_not_bookable` |
| 429 | `account_locked`, `http_429` (rate limit, con `Retry-After`) |

## Público (sin login)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/public/settings` | Datos del negocio, horarios, FAQs, políticas, medios de pago |
| GET | `/api/public/services` | Servicios activos (`bookable` indica si se puede reservar online) |
| GET | `/api/public/availability/days?service_id&from&to` | Días con horarios libres (máx. 3 meses) |
| GET | `/api/public/availability/slots?service_id&date` | Horarios libres de un día |
| POST | `/api/public/bookings` | Crea la reserva. Devuelve código, estado, `manage_url` (secreto), enlace de WhatsApp |
| GET | `/api/public/manage/{token}` | Ver turno con el enlace de gestión |
| GET | `/api/public/manage/{token}/days` · `/slots` | Disponibilidad para reprogramar (excluye el propio turno) |
| POST | `/api/public/manage/{token}/cancel` | Cancelar (respeta el plazo de la política) |
| POST | `/api/public/manage/{token}/reschedule` | Reprogramar `{ "starts_at": "…" }` |
| GET | `/api/public/manage/{token}/calendar.ics` | Archivo de calendario |

Ejemplo de reserva:
```http
POST /api/public/bookings
{
  "service_id": 1,
  "starts_at": "2026-12-01T10:00:00-03:00",
  "customer": {"first_name": "Lucía", "last_name": "Pérez", "phone": "381 522 4292", "email": null},
  "notes": "Llego en bici",
  "accepted_policies": true
}
→ 201 {"code": "RN-7K4P2Q", "status": "pending", "requires_approval": true, "manage_url": "https://…/turno/<token>", …}
```

## Autenticación

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/login` | `{email, password}` → cookies `rn_session` (HttpOnly) y `rn_csrf` |
| POST | `/api/auth/logout` | Cierra la sesión |
| GET | `/api/auth/me` | Usuario actual |
| POST | `/api/auth/change-password` | `{current_password, new_password}` |

Las escrituras del panel requieren la cabecera `X-CSRF-Token` igual a la cookie `rn_csrf`.

## Panel (`/api/admin/*`, requiere sesión)

Rol **staff** o superior: dashboard, turnos (listar, filtrar, crear manual, estado, reprogramar, notas, enlaces),
disponibilidad para el panel, clientes (listar, ver, editar), cobros (listar, registrar, editar), bloqueos,
exportaciones CSV. Rol **admin**: además servicios, categorías, recursos, horarios, feriados, imágenes,
configuración y auditoría.

| Recurso | Rutas |
|---|---|
| Dashboard | `GET /dashboard?period_days=30` |
| Turnos | `GET/POST /appointments` (filtros `quick=created_today\|today\|upcoming\|pending`, `sort=created_desc\|created_asc\|starts_asc\|starts_desc`, `customer_id`, `page`, `page_size` = 10 por defecto; el alta acepta `status=pending|confirmed|completed` y un `payment` opcional que se guarda en el mismo commit; `completed` sólo si el turno ya terminó), `GET /appointments/{id}`, `POST /appointments/{id}/status`, `POST /appointments/{id}/reschedule`, `PUT /appointments/{id}/notes`, `POST/DELETE /appointments/{id}/link`, `GET /appointments/export.csv` |
| Disponibilidad | `GET /availability/slots?service_id&date&exclude_appointment_id` |
| Clientes | `GET /customers?q&quick=registered_today\|booked_today&sort=created_desc\|created_asc\|last_booking\|name_asc\|name_desc` (búsqueda sin tildes), `GET/PUT /customers/{id}`, `GET /customers/export.csv` |
| Cobros | `GET /payments`, `POST /appointments/{id}/payments`, `PUT /payments/{id}`, `GET /payments/export.csv` |
| Servicios | `GET/POST /services`, `GET /services/page` (paginado), `PUT /services/{id}`, `POST /services/{id}/active` |
| Categorías | `GET/POST /categories`, `PUT/DELETE /categories/{id}` |
| Recursos | `GET/POST /resources`, `PUT /resources/{id}` |
| Horarios | `GET/PUT /schedule/hours`, `GET/POST /schedule/exceptions`, `GET /schedule/exceptions/page?from&page` (paginado, 10 por defecto), `DELETE /schedule/exceptions/{id}`, `GET/POST /schedule/blocks`, `DELETE /schedule/blocks/{id}` |
| Imágenes | `POST /uploads/image?kind=service|logo` (multipart) |
| Configuración | `GET/PUT /settings` (actualización parcial) |
| Auditoría | `GET /audit-logs` |

Los filtros de las exportaciones CSV son los mismos que los del listado correspondiente; la exportación ignora la
paginación e incluye **todos** los registros que coinciden. Los listados paginados devuelven como máximo 10
registros por página salvo que se indique `page_size` (validado). Los límites del día ("hoy") se calculan en
`America/Argentina/Tucuman`.

`GET /api/auth/me` incluye `features.advanced_resources` (gestión avanzada de recursos en el panel).

`GET /api/admin/availability/check?service_id&starts_at[&exclude_appointment_id&include_past&allow_outside_hours]` valida un inicio EXACTO (cualquier minuto) y devuelve `{available, reason, message}`; `reason` ∈ `too_soon|too_far|outside_hours|blocked|no_capacity|invalid_service`. El panel crea y reprograma en cualquier minuto dentro del horario de atención; las reservas online sólo en los horarios del intervalo configurado (`slot_interval_minutes`: 5, 10, 15, 20, 30, 45 o 60).

`GET /api/admin/availability/slots` acepta `include_past=true` para cargar sesiones ya realizadas (sólo panel). El endpoint público ignora ese parámetro y nunca ofrece ni acepta horarios pasados.
