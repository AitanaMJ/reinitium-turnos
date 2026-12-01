"""Almacenamiento local de imágenes subidas desde el panel.

Validación: tamaño máximo, decodificación real con Pillow (no se confía en la extensión ni en
el Content-Type), formatos permitidos y límite de píxeles. La imagen se re-codifica a WebP,
lo que elimina metadatos EXIF (ubicación, etc.) y cualquier contenido embebido.
"""

from __future__ import annotations

import io
import secrets
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.orm import Session, sessionmaker

from app.domain.errors import ValidationError
from app.infrastructure.db.models import MediaFileModel

ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_DIMENSION = 2400
Image.MAX_IMAGE_PIXELS = 40_000_000


def process_image(content: bytes, *, prefix: str, max_bytes: int) -> tuple[str, bytes]:
    """Valida y re-codifica a WebP. Devuelve (nombre de archivo único, bytes). Común a todos los adaptadores."""
    if not content:
        raise ValidationError("El archivo está vacío.")
    if len(content) > max_bytes:
        raise ValidationError(f"La imagen supera el máximo de {max_bytes // (1024 * 1024)} MB.")
    try:
        with Image.open(io.BytesIO(content)) as probe:
            fmt = probe.format
            probe.verify()
        if fmt not in ALLOWED_FORMATS:
            raise ValidationError("Formato no permitido. Usá JPG, PNG o WebP.")
        with Image.open(io.BytesIO(content)) as img:
            img = ImageOps.exif_transpose(img)
            img.thumbnail((MAX_DIMENSION, MAX_DIMENSION))
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
            out = io.BytesIO()
            img.save(out, "WEBP", quality=82, method=6)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValidationError("El archivo no es una imagen válida.") from exc

    safe_prefix = "".join(ch for ch in prefix if ch.isalnum() or ch in "-_")[:20] or "img"
    return f"{safe_prefix}-{secrets.token_hex(8)}.webp", out.getvalue()


class LocalImageStorage:
    """Guarda en disco (MEDIA_DIR/uploads). Requiere almacenamiento persistente."""

    def __init__(self, media_dir: Path, media_url: str, max_bytes: int) -> None:
        self._dir = media_dir
        self._url = media_url.rstrip("/")
        self._max = max_bytes

    def save_image(self, content: bytes, *, prefix: str) -> str:
        name, data = process_image(content, prefix=prefix, max_bytes=self._max)
        target_dir = self._dir / "uploads"
        target_dir.mkdir(parents=True, exist_ok=True)
        (target_dir / name).write_bytes(data)
        return f"{self._url}/uploads/{name}"


class DatabaseImageStorage:
    """Guarda en PostgreSQL (tabla media_files). Para hostings con disco efímero (p. ej. Render free)."""

    def __init__(self, session_factory: sessionmaker[Session], media_url: str, max_bytes: int) -> None:
        self._sf = session_factory
        self._url = media_url.rstrip("/")
        self._max = max_bytes

    def save_image(self, content: bytes, *, prefix: str) -> str:
        name, data = process_image(content, prefix=prefix, max_bytes=self._max)
        with self._sf.begin() as session:
            session.add(MediaFileModel(name=name, content_type="image/webp", data=data))
        return f"{self._url}/uploads/{name}"

    def read(self, name: str) -> tuple[str, bytes] | None:
        with self._sf() as session:
            row = session.get(MediaFileModel, name)
            return (row.content_type, row.data) if row else None
