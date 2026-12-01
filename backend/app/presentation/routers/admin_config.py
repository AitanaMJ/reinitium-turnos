"""Panel: servicios, categorías, recursos, horarios, bloqueos, imágenes y configuración."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, File, Query, Response, UploadFile

from app.application.catalog import ServiceInput
from app.application.queries import DEFAULT_PAGE_SIZE
from app.domain.scheduling import BlockedSlot, ScheduleException
from app.presentation.deps import AdminUser, ContainerDep, StaffUser
from app.presentation.schemas.common import AdminServiceOut, CategoryOut, PageOut
from app.presentation.schemas.requests import (
    ActiveIn,
    BlockIn,
    CategoryIn,
    ExceptionIn,
    HoursIn,
    ResourceIn,
    ServiceIn,
    SettingsIn,
)

router = APIRouter(prefix="/api/admin", tags=["Panel: configuración"])


def _cats(c: ContainerDep) -> dict[int, str]:
    return {cat.id: cat.name for cat in c.catalog.categories() if cat.id}


def _service_input(body: ServiceIn) -> ServiceInput:
    return ServiceInput(
        name=body.name,
        description=body.description,
        category_id=body.category_id,
        duration_minutes=body.duration_minutes,
        price=body.price,
        buffer_minutes=body.buffer_minutes,
        image_url=body.image_url,
        active=body.active,
        online_booking=body.online_booking,
        display_order=body.display_order,
        requires_professional=body.requires_professional,
        resource_ids=body.resource_ids,
    )


# --------------------------------------------------------------- servicios
@router.get("/services", response_model=list[AdminServiceOut], summary="Todos los servicios")
def list_services(_: StaffUser, c: ContainerDep) -> list[AdminServiceOut]:
    cats = _cats(c)
    return [AdminServiceOut.of_admin(s, cats) for s in c.catalog.list_all()]


@router.get("/services/page", response_model=PageOut, summary="Servicios paginados (listado del panel)")
def page_services(
    _: StaffUser,
    c: ContainerDep,
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=100),
) -> PageOut:
    cats = _cats(c)
    items, total = c.catalog.page(page, page_size)
    return PageOut(
        items=[AdminServiceOut.of_admin(s, cats).model_dump(mode="json") for s in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post("/services", response_model=AdminServiceOut, status_code=201, summary="Crear servicio")
def create_service(body: ServiceIn, user: AdminUser, c: ContainerDep) -> AdminServiceOut:
    assert user.id is not None
    return AdminServiceOut.of_admin(c.catalog.create(_service_input(body), user.id), _cats(c))


@router.put("/services/{service_id}", response_model=AdminServiceOut, summary="Editar servicio")
def update_service(service_id: int, body: ServiceIn, user: AdminUser, c: ContainerDep) -> AdminServiceOut:
    assert user.id is not None
    return AdminServiceOut.of_admin(c.catalog.update(service_id, _service_input(body), user.id), _cats(c))


@router.post("/services/{service_id}/active", response_model=AdminServiceOut, summary="Activar/desactivar")
def set_service_active(service_id: int, body: ActiveIn, user: AdminUser, c: ContainerDep) -> AdminServiceOut:
    assert user.id is not None
    return AdminServiceOut.of_admin(c.catalog.set_active(service_id, body.active, user.id), _cats(c))


# -------------------------------------------------------------- categorías
@router.get("/categories", response_model=list[CategoryOut])
def list_categories(_: StaffUser, c: ContainerDep) -> list[CategoryOut]:
    return [CategoryOut.of(x) for x in c.catalog.categories()]


@router.post("/categories", response_model=CategoryOut, status_code=201)
def create_category(body: CategoryIn, user: AdminUser, c: ContainerDep) -> CategoryOut:
    assert user.id is not None
    return CategoryOut.of(c.catalog.save_category(None, body.name, body.display_order, user.id))


@router.put("/categories/{category_id}", response_model=CategoryOut)
def update_category(category_id: int, body: CategoryIn, user: AdminUser, c: ContainerDep) -> CategoryOut:
    assert user.id is not None
    return CategoryOut.of(c.catalog.save_category(category_id, body.name, body.display_order, user.id))


@router.delete("/categories/{category_id}", status_code=204)
def delete_category(category_id: int, user: AdminUser, c: ContainerDep) -> Response:
    assert user.id is not None
    c.catalog.delete_category(category_id, user.id)
    return Response(status_code=204)


# ---------------------------------------------------- recursos/profesionales
def _resource_out(r: Any) -> dict[str, Any]:
    return {"id": r.id, "name": r.name, "kind": r.kind.value, "active": r.active, "notes": r.notes}


@router.get("/resources", summary="Profesionales, equipos y salas")
def list_resources(_: StaffUser, c: ContainerDep) -> list[dict[str, Any]]:
    return [_resource_out(r) for r in c.catalog.resources()]


@router.post("/resources", status_code=201)
def create_resource(body: ResourceIn, user: AdminUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    return _resource_out(c.catalog.save_resource(None, body.name, body.kind, body.active, body.notes, user.id))


@router.put("/resources/{resource_id}")
def update_resource(resource_id: int, body: ResourceIn, user: AdminUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    return _resource_out(c.catalog.save_resource(resource_id, body.name, body.kind, body.active, body.notes, user.id))


# ----------------------------------------------------------------- imágenes
@router.post("/uploads/image", status_code=201, summary="Subir imagen (JPG/PNG/WebP, se convierte a WebP)")
async def upload_image(
    user: AdminUser,
    c: ContainerDep,
    file: UploadFile = File(...),
    kind: str = Query("service", pattern="^(service|logo)$"),
) -> dict[str, str]:
    limit = c.config.max_upload_mb * 1024 * 1024
    content = await file.read(limit + 1)
    url = c.images.save_image(content, prefix=kind)
    with c.uow_factory() as uow:
        uow.audit.add(
            actor_user_id=user.id, action="upload.image", entity="media", entity_id=None, details={"url": url}
        )
        uow.commit()
    return {"url": url}


# ----------------------------------------------------------------- horarios
def _hours_out(c: ContainerDep) -> list[dict[str, Any]]:
    return [
        {
            "id": h.id,
            "weekday": h.weekday,
            "opens_at": h.opens_at.strftime("%H:%M"),
            "closes_at": h.closes_at.strftime("%H:%M"),
        }
        for h in c.schedule.business_hours()
    ]


@router.get("/schedule/hours", summary="Horarios de atención semanales")
def get_hours(_: StaffUser, c: ContainerDep) -> list[dict[str, Any]]:
    return _hours_out(c)


@router.put("/schedule/hours", summary="Reemplazar horarios semanales (las franjas separadas definen descansos)")
def put_hours(body: HoursIn, user: AdminUser, c: ContainerDep) -> list[dict[str, Any]]:
    assert user.id is not None
    c.schedule.replace_business_hours([(w.weekday, w.opens_at, w.closes_at) for w in body.windows], user.id)
    return _hours_out(c)


def _exc_out(e: ScheduleException) -> dict[str, Any]:
    return {
        "id": e.id,
        "day": e.day,
        "closed": e.closed,
        "opens_at": e.opens_at.strftime("%H:%M") if e.opens_at else None,
        "closes_at": e.closes_at.strftime("%H:%M") if e.closes_at else None,
        "reason": e.reason,
    }


@router.get("/schedule/exceptions", summary="Feriados y días especiales")
def list_exceptions(
    _: StaffUser, c: ContainerDep, start: date = Query(alias="from"), end: date = Query(alias="to")
) -> list[dict[str, Any]]:
    return [_exc_out(e) for e in c.schedule.exceptions(start, end)]


@router.get("/schedule/exceptions/page", response_model=PageOut, summary="Feriados y días especiales (paginado)")
def page_exceptions(
    _: StaffUser,
    c: ContainerDep,
    start: date = Query(alias="from"),
    page: int = Query(1, ge=1),
    page_size: int = Query(DEFAULT_PAGE_SIZE, ge=1, le=100),
) -> PageOut:
    items, total = c.schedule.exceptions_page(start, page, page_size)
    return PageOut(
        items=[{**_exc_out(e), "day": e.day.isoformat()} for e in items], total=total, page=page, page_size=page_size
    )


@router.post("/schedule/exceptions", status_code=201)
def add_exception(body: ExceptionIn, user: AdminUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    return _exc_out(
        c.schedule.add_exception(
            ScheduleException(None, body.day, body.closed, body.opens_at, body.closes_at, body.reason), user.id
        )
    )


@router.delete("/schedule/exceptions/{exception_id}", status_code=204)
def delete_exception(exception_id: int, user: AdminUser, c: ContainerDep) -> Response:
    assert user.id is not None
    c.schedule.delete_exception(exception_id, user.id)
    return Response(status_code=204)


def _block_out(b: BlockedSlot) -> dict[str, Any]:
    return {
        "id": b.id,
        "starts_at": b.starts_at,
        "ends_at": b.ends_at,
        "resource_id": b.resource_id,
        "reason": b.reason,
    }


@router.get("/schedule/blocks", summary="Bloqueos manuales")
def list_blocks(
    _: StaffUser, c: ContainerDep, start: datetime = Query(alias="from"), end: datetime = Query(alias="to")
) -> list[dict[str, Any]]:
    return [_block_out(b) for b in c.schedule.blocks(start, end)]


@router.post("/schedule/blocks", status_code=201, summary="Bloquear horario")
def add_block(body: BlockIn, user: StaffUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    return _block_out(
        c.schedule.add_block(BlockedSlot(None, body.starts_at, body.ends_at, body.resource_id, body.reason), user.id)
    )


@router.delete("/schedule/blocks/{block_id}", status_code=204)
def delete_block(block_id: int, user: StaffUser, c: ContainerDep) -> Response:
    assert user.id is not None
    c.schedule.delete_block(block_id, user.id)
    return Response(status_code=204)


# ------------------------------------------------------------ configuración
def _settings_out(c: ContainerDep) -> dict[str, Any]:
    data = asdict(c.settings.get())
    data["confirmation_mode"] = (
        data["confirmation_mode"].value if hasattr(data["confirmation_mode"], "value") else data["confirmation_mode"]
    )
    return data


@router.get("/settings", summary="Configuración del negocio")
def get_settings(_: StaffUser, c: ContainerDep) -> dict[str, Any]:
    return _settings_out(c)


@router.put("/settings", summary="Actualizar configuración")
def put_settings(body: SettingsIn, user: AdminUser, c: ContainerDep) -> dict[str, Any]:
    assert user.id is not None
    changes = body.changes()
    if "faqs" in changes and changes["faqs"] is not None:
        changes["faqs"] = [{"question": f["question"], "answer": f["answer"]} for f in changes["faqs"]]
    c.settings.update(changes, user.id)
    return _settings_out(c)
