import hashlib
import re
from pathlib import Path
from typing import Tuple

from fastapi import HTTPException, UploadFile, status

from app.core.config import get_settings

settings = get_settings()

ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".tiff", ".tif"}
ALLOWED_MIME_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/tiff",
}

EXT_TO_MIME = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
}

MAGIC_SIGNATURES = {
    ".pdf": [b"%PDF-"],
    ".png": [b"\x89PNG\r\n\x1a\n"],
    ".jpg": [b"\xff\xd8\xff"],
    ".jpeg": [b"\xff\xd8\xff"],
    ".tiff": [b"II*\x00", b"MM\x00*"],
    ".tif": [b"II*\x00", b"MM\x00*"],
}


def sanitize_filename(filename: str) -> str:
    base = Path(filename).name
    return re.sub(r"[^A-Za-z0-9._-]", "_", base)[:180] or "document.pdf"


async def read_limited_upload(upload: UploadFile) -> bytes:
    """Stream upload in 256 KB chunks and abort before exceeding MAX_UPLOAD_SIZE_MB."""
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(256 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File exceeds maximum allowed limit of {settings.MAX_UPLOAD_SIZE_MB} MB.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def validate_upload_bytes(filename: str, content_type: str, data: bytes) -> Tuple[str, str]:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file extension '{ext}'. Supported formats: PDF, JPG, JPEG, PNG, TIFF.",
        )

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(data) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed limit of {settings.MAX_UPLOAD_SIZE_MB} MB.",
        )

    sigs = MAGIC_SIGNATURES.get(ext, [])
    if sigs and not any(data.startswith(sig) for sig in sigs):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File content does not match the declared file format (magic-byte check failed).",
        )

    canonical_mime = EXT_TO_MIME.get(ext, "application/pdf")
    mime = content_type if content_type in ALLOWED_MIME_TYPES else canonical_mime
    return sanitize_filename(filename), mime


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _ensure_local_backend() -> None:
    if settings.STORAGE_BACKEND != "local":
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail=f"Configured storage backend '{settings.STORAGE_BACKEND}' requires cloud SDK credentials.",
        )


def save_private_document(org_id: str, transaction_id: str, doc_id: str, safe_filename: str, data: bytes) -> str:
    _ensure_local_backend()
    rel_key = f"{org_id}/{transaction_id}/{doc_id}_{safe_filename}"
    root = settings.storage_root.resolve()
    full_path = (root / rel_key).resolve()
    if not full_path.is_relative_to(root):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid storage path.")
    full_path.parent.mkdir(parents=True, exist_ok=True)
    full_path.write_bytes(data)
    return rel_key


def read_private_document(storage_key: str) -> bytes:
    _ensure_local_backend()
    root = settings.storage_root.resolve()
    target = (root / storage_key).resolve()
    if not target.is_relative_to(root):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid storage path.")
    if not target.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found.")
    return target.read_bytes()


def delete_private_document(storage_key: str) -> None:
    _ensure_local_backend()
    root = settings.storage_root.resolve()
    target = (root / storage_key).resolve()
    if target.is_relative_to(root) and target.exists():
        target.unlink()
