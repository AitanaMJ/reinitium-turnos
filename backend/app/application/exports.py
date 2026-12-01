"""Exportación CSV respetando los filtros aplicados en el panel."""

from __future__ import annotations

import csv
import io
from collections.abc import Callable, Iterator
from dataclasses import replace
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from app.application.queries import AdminQueries, AppointmentFilters, CustomerFilters, Page, PaymentFilters
from app.domain.appointments import STATUS_LABELS, AppointmentStatus
from app.domain.payments import PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, PaymentMethod, PaymentStatus

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
_BATCH = 500


def safe_cell(value: Any) -> str:
    """Neutraliza inyección de fórmulas al abrir el CSV en Excel/Sheets."""
    if value is None:
        return ""
    text = str(value)
    return "'" + text if text.startswith(_FORMULA_PREFIXES) else text


def _iterate(fetch: Callable[[int], Page]) -> Iterator[dict[str, Any]]:
    page = 1
    while True:
        result = fetch(page)
        yield from result.items
        if page * result.page_size >= result.total:
            break
        page += 1


def _csv(header: list[str], rows: Iterator[list[Any]]) -> str:
    buf = io.StringIO()
    buf.write("﻿")  # BOM para que Excel detecte UTF-8
    writer = csv.writer(buf, delimiter=";")
    writer.writerow(header)
    for row in rows:
        writer.writerow([safe_cell(v) for v in row])
    return buf.getvalue()


def _local(value: datetime | str | None, tz: ZoneInfo, fmt: str) -> str:
    if value is None:
        return ""
    dt = datetime.fromisoformat(value) if isinstance(value, str) else value
    return dt.astimezone(tz).strftime(fmt)


class CsvExporter:
    def __init__(self, queries: AdminQueries) -> None:
        self._queries = queries

    def appointments(self, filters: AppointmentFilters, tz: ZoneInfo) -> str:
        rows = _iterate(lambda p: self._queries.appointments(replace(filters, page=p, page_size=_BATCH)))
        return _csv(
            [
                "Código",
                "Fecha",
                "Hora",
                "Servicio",
                "Duración (min)",
                "Precio",
                "Estado",
                "Cliente",
                "Teléfono",
                "Email",
                "Profesional/Recursos",
                "Origen",
                "Observaciones del cliente",
                "Creado",
            ],
            (
                [
                    r["code"],
                    _local(r["starts_at"], tz, "%d/%m/%Y"),
                    _local(r["starts_at"], tz, "%H:%M"),
                    r["service_name"],
                    r["duration_minutes"],
                    r["price"] if r["price"] is not None else "",
                    STATUS_LABELS[AppointmentStatus(r["status"])],
                    r["customer_name"],
                    r["customer_phone"],
                    r["customer_email"] or "",
                    ", ".join(r["resources"]),
                    r["source"],
                    r["customer_notes"] or "",
                    _local(r["created_at"], tz, "%d/%m/%Y %H:%M"),
                ]
                for r in rows
            ),
        )

    def payments(self, filters: PaymentFilters, tz: ZoneInfo) -> str:
        rows = _iterate(lambda p: self._queries.payments(replace(filters, page=p, page_size=_BATCH)))
        return _csv(
            ["Fecha de cobro", "Importe", "Medio", "Estado", "Referencia", "Turno", "Servicio", "Cliente"],
            (
                [
                    _local(r["paid_at"], tz, "%d/%m/%Y %H:%M"),
                    r["amount"],
                    PAYMENT_METHOD_LABELS[PaymentMethod(r["method"])],
                    PAYMENT_STATUS_LABELS[PaymentStatus(r["status"])],
                    r["reference"] or "",
                    r["appointment_code"],
                    r["service_name"],
                    r["customer_name"],
                ]
                for r in rows
            ),
        )

    def customers(self, filters: CustomerFilters, tz: ZoneInfo) -> str:
        rows = _iterate(lambda p: self._queries.customers(replace(filters, page=p, page_size=_BATCH)))
        return _csv(
            [
                "Nombre",
                "Apellido",
                "Teléfono",
                "Email",
                "Sesiones realizadas",
                "Última visita",
                "Última reserva",
                "Alta",
            ],
            (
                [
                    r["first_name"],
                    r["last_name"],
                    r["phone"],
                    r["email"] or "",
                    r["completed_sessions"],
                    _local(r["last_visit"], tz, "%d/%m/%Y"),
                    _local(r["last_booking_at"], tz, "%d/%m/%Y %H:%M"),
                    _local(r["created_at"], tz, "%d/%m/%Y %H:%M"),
                ]
                for r in rows
            ),
        )
