from dataclasses import dataclass
from typing import Optional

from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import engine, get_db
from app.core.security import ROLE_PERMISSIONS, decode_token
from app.models import AuditLog, Organisation, OrganisationMember, User

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class OrgContext:
    user: User
    organisation: Organisation
    membership: OrganisationMember
    role: str

    def has_permission(self, permission: str) -> bool:
        if self.user.is_super_admin:
            return True
        return permission in ROLE_PERMISSIONS.get(self.role, set())


def _resolve_user_from_token(db: Session, raw_token: str) -> User:
    try:
        payload = decode_token(raw_token)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        )
    if payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type.",
        )
    user_id = payload.get("sub")
    user = db.query(User).filter(User.id == user_id, User.is_active.is_(True)).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found or inactive.",
        )
    if engine.dialect.name == "postgresql":
        db.execute(
            text("SELECT set_config('app.current_user_id', :uid, true)"),
            {"uid": str(user.id)},
        )
    return user


def resolve_org_context_for_user(db: Session, user: User, org_id: Optional[str] = None) -> OrgContext:
    query = (
        db.query(OrganisationMember, Organisation)
        .join(Organisation, Organisation.id == OrganisationMember.organisation_id)
        .filter(
            OrganisationMember.user_id == user.id,
            OrganisationMember.status == "active",
            Organisation.is_active.is_(True),
        )
    )
    if org_id:
        row = query.filter(Organisation.id == org_id).first()
        if not row:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: you do not belong to the requested organisation.",
            )
    else:
        row = query.order_by(OrganisationMember.created_at.asc()).first()
        if not row:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No active organisation membership found. Create or join an organisation first.",
            )

    membership, org = row
    effective_role = "super_admin" if user.is_super_admin else membership.role
    return OrgContext(
        user=user,
        organisation=org,
        membership=membership,
        role=effective_role,
    )


def resolve_org_context_from_token(db: Session, raw_token: str, org_id: Optional[str] = None) -> OrgContext:
    user = _resolve_user_from_token(db, raw_token)
    return resolve_org_context_for_user(db, user, org_id)


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials required.",
        )
    return _resolve_user_from_token(db, credentials.credentials)


def get_org_context(
    request: Request,
    x_organisation_id: Optional[str] = Header(default=None, alias="X-Organisation-Id"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrgContext:
    org_id = x_organisation_id or request.query_params.get("org_id")
    return resolve_org_context_for_user(db, user, org_id)


def require_permission(permission: str):
    def _checker(ctx: OrgContext = Depends(get_org_context)) -> OrgContext:
        if not ctx.has_permission(permission):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Insufficient permissions: '{permission}' required.",
            )
        return ctx

    return _checker


def require_super_admin(user: User = Depends(get_current_user)) -> User:
    if not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="System administrator access required.",
        )
    return user


def record_audit_log(
    db: Session,
    *,
    organisation_id: Optional[str],
    user_id: Optional[str],
    action: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    details: Optional[dict] = None,
    ip_address: Optional[str] = None,
) -> None:
    log = AuditLog(
        organisation_id=organisation_id,
        user_id=user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        details=details or {},
        ip_address=ip_address,
    )
    db.add(log)
