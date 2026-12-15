import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_current_user, get_org_context, record_audit_log, require_permission
from app.core.security import ROLES
from app.models import Invitation, Organisation, OrganisationMember, Subscription, User
from app.schemas.all_schemas import InviteMemberRequest, OrganisationCreate, UpdateMemberRoleRequest

router = APIRouter(prefix="/organisations", tags=["Organisations"])


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "org"
    return f"{base[:48]}-{secrets.token_hex(3)}"


@router.get("")
def list_my_organisations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(Organisation, OrganisationMember)
        .join(OrganisationMember, Organisation.id == OrganisationMember.organisation_id)
        .filter(OrganisationMember.user_id == user.id, OrganisationMember.status == "active")
        .all()
    )
    return [
        {
            "id": o.id,
            "name": o.name,
            "slug": o.slug,
            "country": o.country,
            "iec_code": o.iec_code,
            "gstin": o.gstin,
            "plan_tier": o.plan_tier,
            "role": m.role,
            "created_at": o.created_at,
        }
        for o, m in rows
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_organisation(payload: OrganisationCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    org = Organisation(
        name=payload.name.strip(),
        slug=_slugify(payload.name),
        country=payload.country,
        iec_code=payload.iec_code.upper() if payload.iec_code else None,
        gstin=payload.gstin.upper() if payload.gstin else None,
        plan_tier="FREE",
    )
    db.add(org)
    db.flush()
    db.add(OrganisationMember(organisation_id=org.id, user_id=user.id, role="org_owner", status="active"))
    db.add(Subscription(organisation_id=org.id, plan_tier="FREE", monthly_doc_limit=25, seats_limit=3))
    record_audit_log(db, organisation_id=org.id, user_id=user.id, action="organisation.created", resource_type="organisation", resource_id=org.id)
    db.commit()
    db.refresh(org)
    return {"id": org.id, "name": org.name, "slug": org.slug, "country": org.country, "plan_tier": org.plan_tier, "role": "org_owner"}


@router.get("/current")
def current_organisation(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    sub = db.query(Subscription).filter(Subscription.organisation_id == ctx.organisation.id).first()
    return {
        "id": ctx.organisation.id,
        "name": ctx.organisation.name,
        "slug": ctx.organisation.slug,
        "country": ctx.organisation.country,
        "iec_code": ctx.organisation.iec_code,
        "gstin": ctx.organisation.gstin,
        "plan_tier": ctx.organisation.plan_tier,
        "role": ctx.role,
        "subscription": {
            "plan_tier": sub.plan_tier if sub else ctx.organisation.plan_tier,
            "monthly_doc_limit": sub.monthly_doc_limit if sub else 25,
            "seats_limit": sub.seats_limit if sub else 3,
        },
    }


@router.get("/members")
def list_members(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(OrganisationMember, User)
        .join(User, User.id == OrganisationMember.user_id)
        .filter(OrganisationMember.organisation_id == ctx.organisation.id)
        .all()
    )
    can_manage_team = ctx.has_permission("team:manage")
    invites = (
        db.query(Invitation)
        .filter(Invitation.organisation_id == ctx.organisation.id, Invitation.status == "pending")
        .all()
        if can_manage_team
        else []
    )
    return {
        "members": [
            {
                "id": m.id,
                "user_id": u.id,
                "email": u.email,
                "full_name": u.full_name,
                "role": m.role,
                "status": m.status,
                "joined_at": m.created_at,
            }
            for m, u in rows
        ],
        "invitations": [
            {
                "id": inv.id,
                "email": inv.email,
                "role": inv.role,
                "status": inv.status,
                "token": inv.token if ctx.role in {"org_owner", "super_admin"} else None,
                "expires_at": inv.expires_at,
            }
            for inv in invites
        ],
    }


@router.post("/invite", status_code=status.HTTP_201_CREATED)
def invite_member(
    payload: InviteMemberRequest,
    ctx: OrgContext = Depends(require_permission("team:manage")),
    db: Session = Depends(get_db),
):
    if payload.role not in ROLES or payload.role == "super_admin":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid organisation role.")
    inv = Invitation(
        organisation_id=ctx.organisation.id,
        email=payload.email.lower(),
        role=payload.role,
        token=secrets.token_urlsafe(24),
        invited_by=ctx.user.id,
        status="pending",
        expires_at=datetime.now(timezone.utc) + timedelta(days=7),
    )
    db.add(inv)
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="team.invited",
        resource_type="invitation",
        details={"email": inv.email, "role": inv.role},
    )
    db.commit()
    db.refresh(inv)
    return {"id": inv.id, "email": inv.email, "role": inv.role, "token": inv.token, "status": inv.status}


@router.post("/invitations/{token}/accept")
def accept_invitation(token: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    inv = db.query(Invitation).filter(Invitation.token == token, Invitation.status == "pending").first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found or already used.")
    if inv.expires_at:
        exp = inv.expires_at.replace(tzinfo=timezone.utc) if inv.expires_at.tzinfo is None else inv.expires_at
        if exp < datetime.now(timezone.utc):
            inv.status = "expired"
            db.commit()
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invitation has expired.")
    if inv.email.lower() != user.email.lower():
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invitation email does not match your account.")
    existing = (
        db.query(OrganisationMember)
        .filter(OrganisationMember.organisation_id == inv.organisation_id, OrganisationMember.user_id == user.id)
        .first()
    )
    if not existing:
        db.add(OrganisationMember(organisation_id=inv.organisation_id, user_id=user.id, role=inv.role, status="active"))
    inv.status = "accepted"
    db.commit()
    return {"status": "accepted", "organisation_id": inv.organisation_id, "role": inv.role}


@router.patch("/members/{member_id}/role")
def update_member_role(
    member_id: str,
    payload: UpdateMemberRoleRequest,
    ctx: OrgContext = Depends(require_permission("team:manage")),
    db: Session = Depends(get_db),
):
    if payload.role not in ROLES or payload.role == "super_admin":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid role.")
    member = (
        db.query(OrganisationMember)
        .filter(OrganisationMember.id == member_id, OrganisationMember.organisation_id == ctx.organisation.id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")
    # Only org_owner or super_admin may grant/revoke org_owner role
    if (member.role == "org_owner" or payload.role == "org_owner") and ctx.role not in {"org_owner", "super_admin"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only an Organisation Owner can assign or modify the org_owner role.")
    if member.role == "org_owner" and payload.role != "org_owner":
        other_owners = (
            db.query(OrganisationMember)
            .filter(
                OrganisationMember.organisation_id == ctx.organisation.id,
                OrganisationMember.role == "org_owner",
                OrganisationMember.status == "active",
                OrganisationMember.id != member.id,
            )
            .count()
        )
        if other_owners == 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Organisation must retain at least one active owner.")
    member.role = payload.role
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="team.role_updated",
        resource_type="organisation_member",
        resource_id=member.id,
        details={"new_role": payload.role},
    )
    db.commit()
    return {"id": member.id, "role": member.role}
