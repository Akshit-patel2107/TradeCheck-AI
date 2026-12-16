from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.models import ApprovalRequest, Counterparty, CounterpartyQuote, RiskAlert

router = APIRouter(prefix="/counterparties", tags=["Buyer & Supplier Intelligence"])


class CounterpartyCreate(BaseModel):
    party_type: str = Field(default="buyer", pattern="^(buyer|supplier|prospect)$")
    name: str = Field(min_length=2, max_length=255)
    country: str = Field(min_length=2, max_length=100)
    industry: Optional[str] = Field(default=None, max_length=120)
    products_of_interest: List[str] = Field(default_factory=list)
    website: Optional[str] = Field(default=None, max_length=255)
    contact_name: Optional[str] = Field(default=None, max_length=120)
    contact_email: Optional[str] = Field(default=None, max_length=255)
    contact_phone: Optional[str] = Field(default=None, max_length=64)
    registration_number: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = None
    next_follow_up_date: Optional[str] = None


class CounterpartyUpdate(BaseModel):
    party_type: Optional[str] = Field(default=None, pattern="^(buyer|supplier|prospect)$")
    website: Optional[str] = None
    contact_name: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    registration_number: Optional[str] = None
    notes: Optional[str] = None
    outreach_status: Optional[str] = None
    next_follow_up_date: Optional[str] = None


class QuoteCreate(BaseModel):
    product_name: str = Field(min_length=2, max_length=255)
    hs_code: Optional[str] = None
    currency: str = Field(default="USD", max_length=12)
    unit_price: float = Field(gt=0)
    moq: Optional[int] = Field(default=None, ge=1)
    incoterms: Optional[str] = None
    lead_time_days: Optional[int] = Field(default=None, ge=0)
    payment_terms: Optional[str] = None
    notes: Optional[str] = None


class OutreachDraftRequest(BaseModel):
    subject: str = Field(min_length=3, max_length=255)
    message_body: str = Field(min_length=10)


def _evaluate_counterparty_risk(cp: Counterparty) -> Dict[str, Any]:
    signals: List[Dict[str, str]] = []
    missing: List[str] = []

    if cp.registration_number:
        signals.append({
            "signal": "Business Registration Identifier Recorded",
            "classification": "user_recorded_fact",
            "evidence": f"Registration ID: {cp.registration_number}",
            "source": "Workspace Counterparty Profile (unverified against external registry API)",
        })
    else:
        missing.append("Official Company Registration / Tax ID / DUNS")

    if cp.website and cp.contact_email:
        web_dom = cp.website.lower().replace("https://", "").replace("http://", "").replace("www.", "").split("/")[0]
        email_dom = cp.contact_email.lower().split("@")[-1] if "@" in cp.contact_email else ""
        if email_dom and web_dom and web_dom in email_dom:
            signals.append({
                "signal": "Website & Email Domain Match",
                "classification": "confirmed_consistency",
                "evidence": f"Website domain '{web_dom}' matches email domain '{email_dom}'.",
                "source": "TradeCheck Domain Consistency Check",
            })
        elif email_dom in {"gmail.com", "yahoo.com", "hotmail.com", "outlook.com"}:
            signals.append({
                "signal": "Free Webmail Contact Domain",
                "classification": "potential_warning",
                "evidence": f"Contact email uses public provider '{email_dom}' while website lists '{web_dom}'. Confirm corporate domain ownership before advancing credit terms.",
                "source": "TradeCheck Domain Consistency Check",
            })
    else:
        if not cp.website:
            missing.append("Verified Corporate Website URL")
        if not cp.contact_email:
            missing.append("Corporate Contact Email")

    signals.append({
        "signal": "External Sanctions / Restricted-Party API Status",
        "classification": "requires_external_provider",
        "evidence": "Live OFAC / UN / EU consolidated sanctions & corporate registry APIs are not connected; no automated screening confirmation can be issued.",
        "source": "TradeCheck Sanctions Screening Adapter",
    })

    if len(missing) >= 2:
        ver_status = "unverified"
        risk_lvl = "MEDIUM"
    elif any(s["classification"] == "potential_warning" for s in signals):
        ver_status = "potential_risk"
        risk_lvl = "MEDIUM"
    else:
        ver_status = "partially_verified"
        risk_lvl = "LOW"

    return {
        "verification_status": ver_status,
        "risk_level": risk_lvl,
        "methodology": (
            "Evaluates presence of registration ID, website-to-email domain alignment, and contact completeness. "
            "Never classifies an entity as fraudulent automatically or substitutes for live OFAC/registry APIs."
        ),
        "signals": signals,
        "missing_information": missing,
        "recommended_steps": [
            "Obtain official company incorporation certificate and bank reference letter.",
            "Run legal entity name through official OFAC / UN / EU sanctions portals before finalizing LC/open-account terms.",
        ],
    }


def _serialize_cp(cp: Counterparty) -> Dict[str, Any]:
    return {
        "id": cp.id, "party_type": cp.party_type, "name": cp.name, "country": cp.country,
        "industry": cp.industry, "products_of_interest": cp.products_of_interest or [],
        "website": cp.website, "contact_name": cp.contact_name, "contact_email": cp.contact_email,
        "contact_phone": cp.contact_phone, "registration_number": cp.registration_number,
        "verification_status": cp.verification_status, "risk_level": cp.risk_level,
        "verification_methodology": cp.verification_methodology,
        "risk_signals": cp.risk_signals or [], "missing_information": cp.missing_information or [],
        "outreach_status": cp.outreach_status, "next_follow_up_date": cp.next_follow_up_date,
        "notes": cp.notes, "updated_at": cp.updated_at,
    }


@router.get("")
def list_counterparties(
    party_type: Optional[str] = Query(default=None),
    country: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    q = db.query(Counterparty).filter(Counterparty.organisation_id == ctx.organisation.id)
    if party_type:
        q = q.filter(Counterparty.party_type == party_type)
    if country:
        q = q.filter(Counterparty.country.ilike(f"%{country.strip()}%"))
    if search:
        like = f"%{search.strip()}%"
        q = q.filter(or_(Counterparty.name.ilike(like), Counterparty.industry.ilike(like), Counterparty.country.ilike(like)))
    rows = q.order_by(Counterparty.updated_at.desc()).all()
    return [_serialize_cp(r) for r in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_counterparty(
    payload: CounterpartyCreate,
    ctx: OrgContext = Depends(require_permission("counterparty:write")),
    db: Session = Depends(get_db),
):
    cp = Counterparty(organisation_id=ctx.organisation.id, created_by=ctx.user.id, **payload.model_dump())
    ev = _evaluate_counterparty_risk(cp)
    cp.verification_status = ev["verification_status"]
    cp.risk_level = ev["risk_level"]
    cp.verification_methodology = ev["methodology"]
    cp.risk_signals = ev["signals"]
    cp.missing_information = ev["missing_information"]
    db.add(cp)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="counterparty.created", resource_type="counterparty", resource_id=cp.id, details={"name": cp.name, "party_type": cp.party_type})
    db.commit()
    db.refresh(cp)
    return _serialize_cp(cp)


@router.patch("/{cp_id}")
def update_counterparty(
    cp_id: str,
    payload: CounterpartyUpdate,
    ctx: OrgContext = Depends(require_permission("counterparty:write")),
    db: Session = Depends(get_db),
):
    cp = db.query(Counterparty).filter(Counterparty.id == cp_id, Counterparty.organisation_id == ctx.organisation.id).first()
    if not cp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Counterparty not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(cp, k, v)
    ev = _evaluate_counterparty_risk(cp)
    cp.verification_status = ev["verification_status"]
    cp.risk_level = ev["risk_level"]
    cp.verification_methodology = ev["methodology"]
    cp.risk_signals = ev["signals"]
    cp.missing_information = ev["missing_information"]
    db.commit()
    db.refresh(cp)
    return _serialize_cp(cp)


@router.post("/{cp_id}/verify")
def verify_counterparty(
    cp_id: str,
    ctx: OrgContext = Depends(require_permission("counterparty:write")),
    db: Session = Depends(get_db),
):
    cp = db.query(Counterparty).filter(Counterparty.id == cp_id, Counterparty.organisation_id == ctx.organisation.id).first()
    if not cp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Counterparty not found.")
    ev = _evaluate_counterparty_risk(cp)
    cp.verification_status = ev["verification_status"]
    cp.risk_level = ev["risk_level"]
    cp.verification_methodology = ev["methodology"]
    cp.risk_signals = ev["signals"]
    cp.missing_information = ev["missing_information"]
    if ev["verification_status"] == "potential_risk":
        existing = db.query(RiskAlert).filter(
            RiskAlert.organisation_id == ctx.organisation.id,
            RiskAlert.linked_entity_type == "counterparty",
            RiskAlert.linked_entity_id == cp.id,
            RiskAlert.status == "open",
        ).first()
        if not existing:
            db.add(RiskAlert(
                organisation_id=ctx.organisation.id,
                risk_category="buyer_supplier",
                severity="MEDIUM",
                claim_type="potential_warning",
                title=f"Counterparty Identity Verification Needed: {cp.name}",
                description="Free email domain or missing registration identifier warrants pre-contract identity check.",
                evidence="; ".join(s["evidence"] for s in ev["signals"]),
                source_reference="TradeCheck Counterparty Verification Engine",
                methodology_note=ev["methodology"],
                recommended_action="Request corporate incorporation document and confirm domain ownership before open credit.",
                linked_entity_type="counterparty",
                linked_entity_id=cp.id,
            ))
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="counterparty.verified", resource_type="counterparty", resource_id=cp.id)
    db.commit()
    return {"counterparty": _serialize_cp(cp), "risk_report": ev}


@router.get("/{cp_id}/quotes")
def list_quotes(cp_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    cp = db.query(Counterparty).filter(Counterparty.id == cp_id, Counterparty.organisation_id == ctx.organisation.id).first()
    if not cp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Counterparty not found.")
    rows = db.query(CounterpartyQuote).filter(CounterpartyQuote.counterparty_id == cp.id, CounterpartyQuote.organisation_id == ctx.organisation.id).order_by(CounterpartyQuote.created_at.desc()).all()
    return [
        {
            "id": q.id, "product_name": q.product_name, "hs_code": q.hs_code, "currency": q.currency,
            "unit_price": q.unit_price, "moq": q.moq, "incoterms": q.incoterms,
            "lead_time_days": q.lead_time_days, "payment_terms": q.payment_terms, "notes": q.notes,
        }
        for q in rows
    ]


@router.post("/{cp_id}/quotes", status_code=status.HTTP_201_CREATED)
def add_quote(
    cp_id: str,
    payload: QuoteCreate,
    ctx: OrgContext = Depends(require_permission("counterparty:write")),
    db: Session = Depends(get_db),
):
    cp = db.query(Counterparty).filter(Counterparty.id == cp_id, Counterparty.organisation_id == ctx.organisation.id).first()
    if not cp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Counterparty not found.")
    q = CounterpartyQuote(organisation_id=ctx.organisation.id, counterparty_id=cp.id, **payload.model_dump())
    db.add(q)
    db.commit()
    db.refresh(q)
    return {"id": q.id, "product_name": q.product_name, "unit_price": q.unit_price, "currency": q.currency}


@router.post("/{cp_id}/draft-outreach", status_code=status.HTTP_201_CREATED)
def draft_outreach_for_approval(
    cp_id: str,
    payload: OutreachDraftRequest,
    ctx: OrgContext = Depends(require_permission("counterparty:write")),
    db: Session = Depends(get_db),
):
    """Creates a pending approval request instead of ever sending external outreach automatically."""
    cp = db.query(Counterparty).filter(Counterparty.id == cp_id, Counterparty.organisation_id == ctx.organisation.id).first()
    if not cp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Counterparty not found.")
    if not cp.contact_email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Counterparty contact_email is required before preparing outreach.")
    req = ApprovalRequest(
        organisation_id=ctx.organisation.id,
        action_type="send_outreach_email",
        title=f"Approve Outreach Email to {cp.name}",
        target_entity_type="counterparty",
        target_entity_id=cp.id,
        recipient=cp.contact_email,
        draft_subject=payload.subject,
        draft_body=payload.message_body,
        status="pending",
        requested_by=ctx.user.id,
    )
    cp.outreach_status = "drafted"
    db.add(req)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="outreach.approval_requested", resource_type="approval_request", resource_id=req.id)
    db.commit()
    return {"approval_request_id": req.id, "status": req.status, "recipient": req.recipient}
