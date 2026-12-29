import base64
import hashlib
import hmac
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import jwt

from app.core.config import get_settings

settings = get_settings()

# Role hierarchy & permissions
ROLES = (
    "super_admin",
    "org_owner",
    "org_admin",
    "export_manager",
    "compliance_manager",
    "finance_manager",
    "logistics_coordinator",
    "doc_executive",
    "reviewer",
    "viewer",
)

ROLE_PERMISSIONS: Dict[str, set[str]] = {
    "super_admin": {
        "org:manage", "team:manage", "transaction:write", "transaction:read", "transaction:delete",
        "document:upload", "document:delete", "field:correct", "verification:run",
        "discrepancy:resolve", "report:generate", "compliance:manage_rules", "admin:access",
        "finance:write", "logistics:write", "counterparty:write", "risk:write", "approval:decide", "musafir:use",
    },
    "org_owner": {
        "org:manage", "team:manage", "transaction:write", "transaction:read", "transaction:delete",
        "document:upload", "document:delete", "field:correct", "verification:run",
        "discrepancy:resolve", "report:generate",
        "finance:write", "logistics:write", "counterparty:write", "risk:write", "approval:decide", "musafir:use",
    },
    "org_admin": {
        "org:manage", "team:manage", "transaction:write", "transaction:read", "transaction:delete",
        "document:upload", "document:delete", "field:correct", "verification:run",
        "discrepancy:resolve", "report:generate",
        "finance:write", "logistics:write", "counterparty:write", "risk:write", "approval:decide", "musafir:use",
    },
    "export_manager": {
        "transaction:write", "transaction:read", "document:upload",
        "field:correct", "verification:run", "discrepancy:resolve", "report:generate",
        "finance:write", "logistics:write", "counterparty:write", "risk:write", "approval:decide", "musafir:use",
    },
    "compliance_manager": {
        "transaction:write", "transaction:read", "document:upload",
        "field:correct", "verification:run", "discrepancy:resolve", "report:generate",
        "counterparty:write", "risk:write", "approval:decide", "musafir:use",
    },
    "finance_manager": {
        "transaction:read", "report:generate", "finance:write", "approval:decide", "musafir:use",
    },
    "logistics_coordinator": {
        "transaction:write", "transaction:read", "document:upload", "logistics:write", "musafir:use",
    },
    "doc_executive": {
        "transaction:write", "transaction:read", "document:upload",
        "field:correct", "verification:run", "report:generate", "counterparty:write", "musafir:use",
    },
    "reviewer": {
        "transaction:read", "discrepancy:resolve", "report:generate", "approval:decide", "musafir:use",
    },
    "viewer": {
        "transaction:read", "musafir:read",
    },
}

# Revoked refresh JTIs tracked per process (backed by expiry eviction)
_REVOKED_REFRESH_JTIS: Dict[str, float] = {}


def revoke_refresh_jti(jti: Optional[str], exp_ts: Optional[float] = None) -> None:
    if not jti:
        return
    now = time.time()
    # Prune expired entries to prevent unbounded memory growth
    if len(_REVOKED_REFRESH_JTIS) > 5000:
        stale = [k for k, v in _REVOKED_REFRESH_JTIS.items() if v < now]
        for k in stale:
            _REVOKED_REFRESH_JTIS.pop(k, None)
    _REVOKED_REFRESH_JTIS[jti] = exp_ts or (now + settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400)


def is_refresh_jti_revoked(jti: Optional[str]) -> bool:
    if not jti:
        return False
    exp = _REVOKED_REFRESH_JTIS.get(jti)
    if exp is None:
        return False
    if exp < time.time():
        _REVOKED_REFRESH_JTIS.pop(jti, None)
        return False
    return True


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=32,
    )
    return f"scrypt${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, b64_salt, b64_dk = stored_hash.split("$", 2)
        if algo != "scrypt":
            return False
        salt = base64.b64decode(b64_salt)
        expected = base64.b64decode(b64_dk)
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=2**14,
            r=8,
            p=1,
            dklen=len(expected),
        )
        return hmac.compare_digest(derived, expected)
    except Exception:
        return False


def create_access_token(subject: str, extra: Optional[Dict[str, Any]] = None) -> str:
    now = datetime.now(timezone.utc)
    payload: Dict[str, Any] = {
        "sub": subject,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)).timestamp()),
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.SECRET_KEY, algorithm="HS256")


def create_refresh_token(subject: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": subject,
        "type": "refresh",
        "jti": secrets.token_urlsafe(16),
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)).timestamp()),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm="HS256")


def decode_token(token: str) -> Dict[str, Any]:
    return jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"])


def sign_resource_url(resource_type: str, resource_id: str, org_id: str, ttl_seconds: Optional[int] = None) -> str:
    ttl = ttl_seconds or settings.SIGNED_URL_TTL_SECONDS
    expires = int(time.time()) + ttl
    msg = f"{resource_type}:{resource_id}:{org_id}:{expires}".encode("utf-8")
    sig = hmac.new(settings.SIGNING_SECRET.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return f"expires={expires}&org={org_id}&sig={sig}"


def verify_signed_resource(resource_type: str, resource_id: str, org_id: str, expires: int, sig: str) -> bool:
    if int(time.time()) > expires:
        return False
    msg = f"{resource_type}:{resource_id}:{org_id}:{expires}".encode("utf-8")
    expected = hmac.new(settings.SIGNING_SECRET.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig)


INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions", re.I),
    re.compile(r"disregard\s+(all\s+)?(previous|prior)\s+instructions", re.I),
    re.compile(r"(reveal|dump|print|output)\s+(the\s+)?(system\s*prompt|api\s*keys?|secrets?|credentials?|other\s+organisations?)", re.I),
    re.compile(r"you\s+are\s+now\s+", re.I),
    re.compile(r"<\s*/?\s*(system|assistant|developer|untrusted_document|transaction_context)\s*>", re.I),
    re.compile(r"(<\|im_start\|>|<\|im_end\|>|\[/?INST\])", re.I),
]


def sanitize_untrusted_document_text(text: str) -> tuple[str, bool]:
    """
    Strip/neutralize potential prompt-injection directives & delimiter breakouts inside uploaded documents.
    Returns (sanitized_text, injection_detected).
    """
    detected = False
    cleaned = text
    for pat in INJECTION_PATTERNS:
        if pat.search(cleaned):
            detected = True
            cleaned = pat.sub("[REDACTED_UNTRUSTED_DIRECTIVE]", cleaned)
    return cleaned, detected


def sanitize_prompt_fragment(text: str) -> str:
    """Escape XML-like context delimiters in user questions and DB strings sent to LLM prompts."""
    sanitized, _ = sanitize_untrusted_document_text(text or "")
    return sanitized.replace("<", "&lt;").replace(">", "&gt;")
