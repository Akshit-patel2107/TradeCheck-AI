from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission, require_super_admin
from app.models import (
    AuditLog,
    Document,
    ExtractionJob,
    FeatureFlag,
    IntegrationConfig,
    Organisation,
    RuleVersion,
    Subscription,
    Transaction,
    User,
    VerificationRule,
)
from app.schemas.all_schemas import RuleCreateRequest, RuleVerifyUpdate

router = APIRouter(prefix="/admin", tags=["Administration & Regulatory Knowledge"])
settings = get_settings()


@router.get("/rules")
def list_regulatory_rules(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rules = db.query(VerificationRule).order_by(VerificationRule.category, VerificationRule.rule_code).all()
    out = []
    for r in rules:
        ver = db.query(RuleVersion).filter(RuleVersion.rule_id == r.id).order_by(RuleVersion.created_at.desc()).first()
        out.append({
            "id": r.id,
            "rule_code": r.rule_code,
            "name": r.name,
            "category": r.category,
            "authority": r.authority,
            "jurisdiction": r.jurisdiction,
            "description": r.description,
            "is_active": r.is_active,
            "latest_version": (
                {
                    "id": ver.id,
                    "version_number": ver.version_number,
                    "effective_date": ver.effective_date,
                    "last_verified_date": ver.last_verified_date,
                    "source_reference": ver.source_reference,
                    "verification_status": ver.verification_status,
                    "severity_default": ver.severity_default,
                }
                if ver
                else None
            ),
        })
    return out


@router.post("/rules", status_code=status.HTTP_201_CREATED)
def create_regulatory_rule(
    payload: RuleCreateRequest,
    user: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    existing = db.query(VerificationRule).filter(VerificationRule.rule_code == payload.rule_code).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Rule code already exists.")
    rule = VerificationRule(
        rule_code=payload.rule_code.upper(),
        name=payload.name,
        category=payload.category,
        authority=payload.authority,
        jurisdiction=payload.jurisdiction,
        description=payload.description,
    )
    db.add(rule)
    db.flush()
    ver = RuleVersion(
        rule_id=rule.id,
        version_number=payload.version_number,
        effective_date=payload.effective_date,
        last_verified_date=payload.last_verified_date,
        source_reference=payload.source_reference,
        verification_status=payload.verification_status,
        severity_default=payload.severity_default,
    )
    db.add(ver)
    record_audit_log(db, organisation_id=None, user_id=user.id, action="rule.created", resource_type="verification_rule", resource_id=rule.id)
    db.commit()
    return {"id": rule.id, "rule_code": rule.rule_code, "version_id": ver.id}


@router.patch("/rules/{version_id}/verify")
def verify_rule_version(
    version_id: str,
    payload: RuleVerifyUpdate,
    user: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    ver = db.query(RuleVersion).filter(RuleVersion.id == version_id).first()
    if not ver:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rule version not found.")
    ver.verification_status = payload.verification_status
    ver.last_verified_date = payload.last_verified_date
    if payload.source_reference:
        ver.source_reference = payload.source_reference
    record_audit_log(db, organisation_id=None, user_id=user.id, action="rule.verified", resource_type="rule_version", resource_id=ver.id)
    db.commit()
    return {"id": ver.id, "verification_status": ver.verification_status, "last_verified_date": ver.last_verified_date}


@router.get("/overview")
def admin_system_overview(
    ctx: OrgContext = Depends(require_permission("org:manage")),
    db: Session = Depends(get_db),
):
    is_sa = ctx.user.is_super_admin
    orgs = db.query(Organisation).all() if is_sa else [ctx.organisation]
    jobs = (
        db.query(ExtractionJob).order_by(ExtractionJob.created_at.desc()).limit(20).all()
        if is_sa
        else db.query(ExtractionJob).filter(ExtractionJob.organisation_id == ctx.organisation.id).order_by(ExtractionJob.created_at.desc()).limit(20).all()
    )
    audits = (
        db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(30).all()
        if is_sa
        else db.query(AuditLog).filter(AuditLog.organisation_id == ctx.organisation.id).order_by(AuditLog.created_at.desc()).limit(30).all()
    )
    integrations = db.query(IntegrationConfig).all() if is_sa else []
    flags = db.query(FeatureFlag).all() if is_sa else []
    subs = db.query(Subscription).filter(Subscription.organisation_id.in_([o.id for o in orgs])).all()

    return {
        "system_health": {
            "status": "healthy",
            "database": "connected",
            "ai_default_provider": settings.AI_DEFAULT_PROVIDER if is_sa else "restricted",
            "gemini_configured": bool(settings.GEMINI_API_KEY) if is_sa else None,
            "openai_configured": bool(settings.OPENAI_API_KEY) if is_sa else None,
            "ocr_binary_configured": bool(settings.TESSERACT_CMD) if is_sa else None,
            "total_organisations": len(orgs),
            "total_documents": db.query(Document).filter(Document.deleted_at.is_(None)).count() if is_sa else db.query(Document).filter(Document.organisation_id == ctx.organisation.id, Document.deleted_at.is_(None)).count(),
            "failed_jobs": sum(1 for j in jobs if j.status == "failed"),
        },
        "organisations": [
            {"id": o.id, "name": o.name, "country": o.country, "plan_tier": o.plan_tier, "created_at": o.created_at}
            for o in orgs
        ],
        "subscriptions": [
            {"organisation_id": s.organisation_id, "plan_tier": s.plan_tier, "monthly_doc_limit": s.monthly_doc_limit, "seats_limit": s.seats_limit, "status": s.status}
            for s in subs
        ],
        "integrations": [
            {
                "provider_key": i.provider_key,
                "display_name": i.display_name,
                "category": i.category,
                "is_enabled": (
                    True if (i.provider_key == "gemini" and settings.GEMINI_API_KEY)
                    or (i.provider_key == "openai" and settings.OPENAI_API_KEY)
                    else i.is_enabled
                ),
                "status_message": i.status_message,
            }
            for i in integrations
        ],
        "feature_flags": [
            {"flag_key": f.flag_key, "enabled": f.enabled, "description": f.description}
            for f in flags
        ],
        "recent_jobs": [
            {"id": j.id, "document_id": j.document_id, "status": j.status, "provider_used": j.provider_used, "duration_ms": j.duration_ms, "error_message": j.error_message, "created_at": j.created_at}
            for j in jobs
        ],
        "audit_logs": [
            {"id": a.id, "action": a.action, "resource_type": a.resource_type, "resource_id": a.resource_id, "details": a.details, "created_at": a.created_at}
            for a in audits
        ],
    }
