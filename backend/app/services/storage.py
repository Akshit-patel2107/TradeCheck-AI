import datetime
import hashlib
import hmac
import re
from pathlib import Path
from typing import Tuple
from urllib.parse import quote

import httpx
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


def _supabase_headers() -> dict[str, str]:
    key = settings.SUPABASE_SERVICE_ROLE_KEY.strip()
    if not settings.SUPABASE_URL.strip() or not key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase storage backend selected, but SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured.",
        )
    if key.startswith("sb_secret_"):
        return {"apikey": key}
    return {
        "Authorization": f"Bearer {key}",
        "apikey": key,
    }


def _supabase_object_url(storage_key: str) -> str:
    base = settings.SUPABASE_URL.rstrip("/")
    bucket = quote(settings.SUPABASE_STORAGE_BUCKET.strip() or "trade-documents", safe="")
    clean_key = "/".join(quote(part, safe="") for part in storage_key.lstrip("/").split("/"))
    return f"{base}/storage/v1/object/{bucket}/{clean_key}"


def _s3_signed_request(method: str, storage_key: str, payload: bytes = b"", content_type: str = "application/octet-stream") -> httpx.Response:
    bucket = settings.S3_BUCKET_NAME.strip()
    access_key = settings.S3_ACCESS_KEY_ID.strip()
    secret_key = settings.S3_SECRET_ACCESS_KEY.strip()
    region = settings.S3_REGION.strip() or "ap-south-1"
    if not bucket or not access_key or not secret_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="S3 storage backend selected, but S3_BUCKET_NAME, S3_ACCESS_KEY_ID, or S3_SECRET_ACCESS_KEY is missing.",
        )

    host = f"{bucket}.s3.{region}.amazonaws.com"
    canonical_uri = "/" + "/".join(quote(part, safe="~") for part in storage_key.lstrip("/").split("/"))
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(payload).hexdigest()

    headers_to_sign = {
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    if method == "PUT":
        headers_to_sign["content-type"] = content_type

    signed_headers = ";".join(sorted(headers_to_sign.keys()))
    canonical_headers = "".join(f"{k}:{headers_to_sign[k]}\n" for k in sorted(headers_to_sign.keys()))
    canonical_request = f"{method}\n{canonical_uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"

    credential_scope = f"{date_stamp}/{region}/s3/aws4_request"
    string_to_sign = (
        f"AWS4-HMAC-SHA256\n{amz_date}\n{credential_scope}\n"
        f"{hashlib.sha256(canonical_request.encode('utf-8')).hexdigest()}"
    )

    def _hmac(key_bytes: bytes, msg: str) -> bytes:
        return hmac.new(key_bytes, msg.encode("utf-8"), hashlib.sha256).digest()

    k_date = _hmac(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    k_region = _hmac(k_date, region)
    k_service = _hmac(k_region, "s3")
    k_signing = _hmac(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    auth_header = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    req_headers = {**headers_to_sign, "Authorization": auth_header}
    url = f"https://{host}{canonical_uri}"
    return httpx.request(method, url, headers=req_headers, content=payload if method == "PUT" else None, timeout=30.0)


def save_private_document(org_id: str, transaction_id: str, doc_id: str, safe_filename: str, data: bytes) -> str:
    rel_key = f"{org_id}/{transaction_id}/{doc_id}_{safe_filename}"
    backend = settings.STORAGE_BACKEND.lower().strip()

    if backend == "local":
        root = settings.storage_root.resolve()
        full_path = (root / rel_key).resolve()
        if not full_path.is_relative_to(root):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid storage path.")
        full_path.parent.mkdir(parents=True, exist_ok=True)
        full_path.write_bytes(data)
        return rel_key

    mime = EXT_TO_MIME.get(Path(safe_filename).suffix.lower(), "application/octet-stream")
    if backend == "supabase":
        url = _supabase_object_url(rel_key)
        headers = {**_supabase_headers(), "Content-Type": mime, "x-upsert": "true"}
        resp = httpx.post(url, headers=headers, content=data, timeout=30.0)
        if resp.status_code not in (200, 201):
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Supabase storage upload failed ({resp.status_code}).")
        return rel_key

    if backend == "s3":
        resp = _s3_signed_request("PUT", rel_key, payload=data, content_type=mime)
        if resp.status_code not in (200, 201):
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"S3 upload failed ({resp.status_code}).")
        return rel_key

    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail=f"Unsupported storage backend '{settings.STORAGE_BACKEND}'.")


def read_private_document(storage_key: str) -> bytes:
    backend = settings.STORAGE_BACKEND.lower().strip()

    if backend == "local":
        root = settings.storage_root.resolve()
        target = (root / storage_key).resolve()
        if not target.is_relative_to(root):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid storage path.")
        if not target.exists():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found.")
        return target.read_bytes()

    if backend == "supabase":
        url = _supabase_object_url(storage_key)
        resp = httpx.get(url, headers=_supabase_headers(), timeout=30.0)
        if resp.status_code == 404:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found.")
        if resp.status_code != 200:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Supabase storage fetch failed ({resp.status_code}).")
        return resp.content

    if backend == "s3":
        resp = _s3_signed_request("GET", storage_key)
        if resp.status_code == 404:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found.")
        if resp.status_code != 200:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"S3 fetch failed ({resp.status_code}).")
        return resp.content

    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail=f"Unsupported storage backend '{settings.STORAGE_BACKEND}'.")


def delete_private_document(storage_key: str) -> None:
    backend = settings.STORAGE_BACKEND.lower().strip()

    if backend == "local":
        root = settings.storage_root.resolve()
        target = (root / storage_key).resolve()
        if target.is_relative_to(root) and target.exists():
            target.unlink()
        return

    if backend == "supabase":
        url = _supabase_object_url(storage_key)
        httpx.delete(url, headers=_supabase_headers(), timeout=20.0)
        return

    if backend == "s3":
        _s3_signed_request("DELETE", storage_key)
        return
