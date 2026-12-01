"""Adaptadores de mensajería saliente (puerto `CustomerMessenger`).

`ManualWhatsAppMessenger` es la implementación activa: NO envía nada. El sistema genera
enlaces wa.me que el administrador abre manualmente. Esto es intencional: no se integra la
API de WhatsApp Business sin credenciales reales y autorización del cliente.

Para integrar la API oficial en el futuro:
1. Crear `CloudApiWhatsAppMessenger(phone_number_id, access_token)` que implemente `send()`
   llamando a https://graph.facebook.com/<versión>/<phone_number_id>/messages con plantillas
   aprobadas por Meta.
2. Registrarla en `app.container` según variables de entorno.
Los casos de uso no cambian (Open/Closed + Dependency Inversion).
"""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)


class ManualWhatsAppMessenger:
    def send(self, phone_e164: str, message: str) -> bool:
        logger.debug("Envío automático deshabilitado: se usan enlaces wa.me manuales.")
        return False
