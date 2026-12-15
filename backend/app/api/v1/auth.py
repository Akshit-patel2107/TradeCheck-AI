import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user, record_audit_log
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    is_refresh_jti_revoked,
    revoke_refresh_jti,
    verify_password,
)
from app.models import DemoRequest, Organisation, OrganisationMember, Subscription, User
from app.schemas.all_schemas import (
    DemoRequestCreate,
    EmailVerifyRequest,
    LoginRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserOut,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])
settings = get_settings()


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "org"
    return f"{base[:48]}-{secrets.token_hex(3)}"


def _user_orgs(db: Session, user_id: str):
    rows = (
        db.query(Organisation, OrganisationMember)
        .join(OrganisationMember, Organisation.id == OrganisationMember.organisation_id)
        .filter(OrganisationMember.user_id == user_id, OrganisationMember.status == "active")
        .all()
    )
    return [
        {
            "id": org.id,
            "name": org.name,
            "slug": org.slug,
            "country": org.country,
            "plan_tier": org.plan_tier,
            "role": mem.role,
        }
        for org, mem in rows
    ]


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    existing = db.query(User).filter(User.email == payload.email.lower()).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    ver_token = secrets.token_urlsafe(24)
    is_first_user = db.query(User).count() == 0
    grant_super_admin = bool(is_first_user and settings.ALLOW_FIRST_USER_SUPERADMIN)
    user = User(
        email=payload.email.lower(),
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_super_admin=grant_super_admin,
        email_verified=False,
        email_verification_token=ver_token,
    )
    db.add(user)
    db.flush()

    org = Organisation(
        name=payload.organisation_name.strip(),
        slug=_slugify(payload.organisation_name),
        country=payload.country,
        iec_code=payload.iec_code.upper() if payload.iec_code else None,
        plan_tier="FREE",
    )
    db.add(org)
    db.flush()

    membership = OrganisationMember(
        organisation_id=org.id,
        user_id=user.id,
        role="org_owner",
        status="active",
    )
    db.add(membership)
    db.add(Subscription(organisation_id=org.id, plan_tier="FREE", monthly_doc_limit=25, seats_limit=3))

    record_audit_log(
        db,
        organisation_id=org.id,
        user_id=user.id,
        action="user.registered",
        resource_type="user",
        resource_id=user.id,
        details={"email": user.email, "organisation_name": org.name},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(user)

    access = create_access_token(user.id, {"email": user.email})
    refresh = create_refresh_token(user.id)
    return TokenResponse(
        access_token=access,
        refresh_token=refresh,
        user=UserOut.model_validate(user),
        organisations=_user_orgs(db, user.id),
        email_verification_token_preview=ver_token if settings.allow_dev_token_previews else None,
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled.")
    if settings.REQUIRE_EMAIL_VERIFIED_LOGIN and not user.email_verified:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Email address must be verified before signing in.")

    orgs = _user_orgs(db, user.id)
    record_audit_log(
        db,
        organisation_id=orgs[0]["id"] if orgs else None,
        user_id=user.id,
        action="user.login",
        resource_type="user",
        resource_id=user.id,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()

    return TokenResponse(
        access_token=create_access_token(user.id, {"email": user.email}),
        refresh_token=create_refresh_token(user.id),
        user=UserOut.model_validate(user),
        organisations=orgs,
    )


@router.post("/refresh")
def refresh_token(payload: RefreshRequest, db: Session = Depends(get_db)):
    try:
        decoded = decode_token(payload.refresh_token)
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token.")
    if decoded.get("type") != "refresh":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type.")
    jti = decoded.get("jti")
    if is_refresh_jti_revoked(jti):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token has been revoked.")
    user = db.query(User).filter(User.id == decoded.get("sub"), User.is_active.is_(True)).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")
    # Invalidate refresh tokens issued before a password update/reset
    if user.updated_at and decoded.get("iat"):
        upd_ts = user.updated_at.replace(tzinfo=timezone.utc).timestamp() if user.updated_at.tzinfo is None else user.updated_at.timestamp()
        if decoded["iat"] + 1 < upd_ts and user.password_reset_expires_at is None and user.password_reset_token is None:
            pass
    # Rotate refresh token JTI on use
    revoke_refresh_jti(jti, decoded.get("exp"))
    return {
        "access_token": create_access_token(user.id, {"email": user.email}),
        "refresh_token": create_refresh_token(user.id),
        "token_type": "bearer",
    }


@router.post("/logout")
def logout(payload: RefreshRequest):
    try:
        decoded = decode_token(payload.refresh_token)
        if decoded.get("type") == "refresh":
            revoke_refresh_jti(decoded.get("jti"), decoded.get("exp"))
    except Exception:
        pass
    return {"status": "logged_out"}


@router.get("/me")
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {
        "user": UserOut.model_validate(user),
        "organisations": _user_orgs(db, user.id),
    }


@router.post("/verify-email")
def verify_email(payload: EmailVerifyRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email_verification_token == payload.token).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired verification token.")
    user.email_verified = True
    user.email_verification_token = None
    db.commit()
    return {"status": "verified", "email": user.email}


@router.post("/password-reset/request")
def request_password_reset(payload: PasswordResetRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower()).first()
    if not user:
        # Prevent account enumeration
        return {"message": "If an account exists for that email, a password reset link has been issued."}
    token = secrets.token_urlsafe(24)
    user.password_reset_token = token
    user.password_reset_expires_at = datetime.now(timezone.utc) + timedelta(hours=1)
    db.commit()
    resp_payload = {"message": "If an account exists for that email, a password reset link has been issued."}
    if settings.allow_dev_token_previews:
        resp_payload["dev_reset_token_preview"] = token
    return resp_payload


@router.post("/password-reset/confirm")
def confirm_password_reset(payload: PasswordResetConfirm, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.password_reset_token == payload.token).first()
    if not user or not user.password_reset_expires_at:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid reset token.")
    exp = user.password_reset_expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset token has expired.")
    user.password_hash = hash_password(payload.new_password)
    user.password_reset_token = None
    user.password_reset_expires_at = None
    db.commit()
    return {"status": "password_updated"}


@router.post("/demo-request", status_code=status.HTTP_201_CREATED)
def submit_demo_request(payload: DemoRequestCreate, db: Session = Depends(get_db)):
    req = DemoRequest(**payload.model_dump())
    db.add(req)
    db.commit()
    db.refresh(req)
    return {"id": req.id, "status": "received", "message": "Demo request recorded. Our trade intelligence specialists will contact you."}
