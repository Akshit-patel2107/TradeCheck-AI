from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.models import (
    ApprovalRequest,
    ComplianceCheck,
    CorrectionTask,
    Counterparty,
    DiscrepancyFinding,
    Document,
    InsuranceClaim,
    InsurancePolicy,
    OperationalTask,
    ReceivableInvoice,
    RiskAlert,
    Shipment,
    Transaction,
)

router = APIRouter(tags=["Problem Resolution, Risk Radar & Insurance"])
settings = get_settings()


class TaskCreate(BaseModel):
    title: str = Field(min_length=3, max_length=255)
    description: str = ""
    category: str = "general"
    priority: str = Field(default="HIGH", pattern="^(CRITICAL|HIGH|MEDIUM|LOW)$")
    linked_entity_type: Optional[str] = None
    linked_entity_id: Optional[str] = None
    due_date: Optional[str] = None


class TaskUpdate(BaseModel):
    status: Optional[str] = Field(default=None, pattern="^(open|in_progress|awaiting_approval|resolved|closed)$")
    priority: Optional[str] = Field(default=None, pattern="^(CRITICAL|HIGH|MEDIUM|LOW)$")
    assigned_to: Optional[str] = None
    resolution_notes: Optional[str] = None


class ApprovalDecision(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")
    decision_note: Optional[str] = None


class RiskAlertCreate(BaseModel):
    risk_category: str = "operational"
    severity: str = Field(default="HIGH", pattern="^(CRITICAL|HIGH|MEDIUM|LOW)$")
    claim_type: str = Field(default="potential_warning", pattern="^(confirmed_fact|data_inconsistency|source_reported|potential_warning|ai_hypothesis)$")
    title: str = Field(min_length=3, max_length=255)
    description: str = Field(min_length=5)
    evidence: Optional[str] = None
    source_reference: Optional[str] = None
    recommended_action: str = Field(min_length=3)
    linked_entity_type: Optional[str] = None
    linked_entity_id: Optional[str] = None


class RiskAlertUpdate(BaseModel):
    status: str = Field(pattern="^(open|under_review|mitigated|dismissed)$")


class PolicyCreate(BaseModel):
    policy_number: str = Field(min_length=2, max_length=80)
    insurer_name: str = Field(min_length=2, max_length=160)
    coverage_type: str = "Marine Cargo All-Risk"
    currency: str = Field(default="USD", max_length=12)
    insured_amount: float = Field(gt=0)
    valid_from: str = Field(min_length=8, max_length=32)
    valid_to: str = Field(min_length=8, max_length=32)
    linked_shipment_id: Optional[str] = None


class ClaimCreate(BaseModel):
    policy_id: Optional[str] = None
    shipment_id: Optional[str] = None
    claim_type: str = Field(default="damage", pattern="^(damage|shortage|loss|rejected_cargo_return)$")
    incident_date: str = Field(min_length=8, max_length=32)
    description: str = Field(min_length=5)
    estimated_loss_amount: float = Field(ge=0)
    currency: str = Field(default="USD", max_length=12)
    return_logistics_cost: float = Field(default=0.0, ge=0)


class ClaimUpdate(BaseModel):
    status: str = Field(pattern="^(draft|evidence_gathering|submitted_manual|settled|rejected)$")
    settlement_amount: Optional[float] = Field(default=None, ge=0)


@router.get("/operations/command-center")
def command_center(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    org_id = ctx.organisation.id
    active_txs = db.query(Transaction).filter(Transaction.organisation_id == org_id, Transaction.deleted_at.is_(None)).all()
    docs_review = db.query(Document).filter(Document.organisation_id == org_id, Document.deleted_at.is_(None), Document.processing_status.in_(["needs_ocr_review", "failed"])).count()
    open_discrepancies = db.query(DiscrepancyFinding).filter(DiscrepancyFinding.organisation_id == org_id).count()
    active_buyers = db.query(Counterparty).filter(Counterparty.organisation_id == org_id, Counterparty.party_type == "buyer").count()
    shipments = db.query(Shipment).filter(Shipment.organisation_id == org_id).all()
    receivables = db.query(ReceivableInvoice).filter(ReceivableInvoice.organisation_id == org_id).all()
    open_alerts = db.query(RiskAlert).filter(RiskAlert.organisation_id == org_id, RiskAlert.status.in_(["open", "under_review"])).all()
    open_tasks = db.query(OperationalTask).filter(OperationalTask.organisation_id == org_id, OperationalTask.status.in_(["open", "in_progress", "awaiting_approval"])).all()
    pending_approvals = db.query(ApprovalRequest).filter(ApprovalRequest.organisation_id == org_id, ApprovalRequest.status == "pending").count()

    overdue_invoices = 0
    outstanding_by_currency: Dict[str, float] = {}
    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    for inv in receivables:
        rem = max(0.0, round(inv.total_amount - inv.amount_received, 2))
        if rem > 0:
            cur = inv.currency.upper()
            outstanding_by_currency[cur] = round(outstanding_by_currency.get(cur, 0.0) + rem, 2)
            try:
                due_dt = datetime.strptime(inv.due_date[:10], "%Y-%m-%d")
                if due_dt < now_dt:
                    overdue_count_flag = True
                    overdue_invoices += 1
            except ValueError:
                pass

    return {
        "business": {
            "active_transactions": len(active_txs),
            "active_buyers": active_buyers,
            "docs_requiring_review": docs_review,
            "open_discrepancies": open_discrepancies,
        },
        "finance": {
            "total_receivables": len(receivables),
            "overdue_invoices": overdue_invoices,
            "outstanding_by_currency": outstanding_by_currency,
        },
        "shipments": {
            "total_shipments": len(shipments),
            "in_transit": sum(1 for s in shipments if s.status in {"in_transit", "transshipment"}),
            "delayed": sum(1 for s in shipments if s.status == "delayed"),
            "delivered": sum(1 for s in shipments if s.status == "delivered"),
        },
        "risk_and_actions": {
            "open_risk_alerts": len(open_alerts),
            "open_operational_tasks": len(open_tasks),
            "pending_approvals": pending_approvals,
        },
        "integrations": {
            "ai_provider": settings.AI_DEFAULT_PROVIDER,
            "gemini_configured": bool(settings.GEMINI_API_KEY),
            "openai_configured": bool(settings.OPENAI_API_KEY),
            "smtp_configured": bool(settings.SMTP_HOST and settings.SMTP_USER),
            "carrier_tracking_configured": bool(settings.CARRIER_TRACKING_API_URL and settings.CARRIER_TRACKING_API_KEY),
            "fx_api_configured": bool(settings.EXCHANGE_RATE_API_URL),
            "tts_configured": bool((settings.ELEVENLABS_API_KEY and settings.ELEVENLABS_VOICE_ID) or settings.OPENAI_API_KEY),
        },
    }


@router.get("/tasks")
def list_operational_tasks(
    status_filter: Optional[str] = Query(default=None),
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    q = db.query(OperationalTask).filter(OperationalTask.organisation_id == ctx.organisation.id)
    if status_filter:
        q = q.filter(OperationalTask.status == status_filter)
    rows = q.order_by(OperationalTask.updated_at.desc()).all()
    return [
        {
            "id": t.id, "title": t.title, "description": t.description, "category": t.category,
            "priority": t.priority, "status": t.status,
            "linked_entity_type": t.linked_entity_type, "linked_entity_id": t.linked_entity_id,
            "assigned_to": t.assigned_to, "due_date": t.due_date, "resolution_notes": t.resolution_notes,
            "updated_at": t.updated_at,
        }
        for t in rows
    ]


@router.post("/tasks", status_code=status.HTTP_201_CREATED)
def create_operational_task(
    payload: TaskCreate,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    t = OperationalTask(
        organisation_id=ctx.organisation.id,
        title=payload.title,
        description=payload.description,
        category=payload.category,
        priority=payload.priority,
        linked_entity_type=payload.linked_entity_type,
        linked_entity_id=payload.linked_entity_id,
        assigned_to=ctx.user.id,
        due_date=payload.due_date,
        created_by=ctx.user.id,
    )
    db.add(t)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="task.created", resource_type="operational_task", resource_id=t.id)
    db.commit()
    db.refresh(t)
    return {"id": t.id, "title": t.title, "status": t.status, "priority": t.priority}


@router.patch("/tasks/{task_id}")
def update_operational_task(
    task_id: str,
    payload: TaskUpdate,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    t = db.query(OperationalTask).filter(OperationalTask.id == task_id, OperationalTask.organisation_id == ctx.organisation.id).first()
    if not t:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(t, k, v)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="task.updated", resource_type="operational_task", resource_id=t.id, details={"status": t.status})
    db.commit()
    return {"id": t.id, "status": t.status, "resolution_notes": t.resolution_notes}


@router.get("/approvals")
def list_approvals(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(ApprovalRequest).filter(ApprovalRequest.organisation_id == ctx.organisation.id).order_by(ApprovalRequest.created_at.desc()).all()
    return [
        {
            "id": a.id, "action_type": a.action_type, "title": a.title,
            "target_entity_type": a.target_entity_type, "target_entity_id": a.target_entity_id,
            "recipient": a.recipient, "draft_subject": a.draft_subject, "draft_body": a.draft_body,
            "payload": a.payload, "status": a.status, "execution_result": a.execution_result,
            "decision_note": a.decision_note, "decided_at": a.decided_at, "created_at": a.created_at,
        }
        for a in rows
    ]


@router.post("/approvals/{approval_id}/decide")
def decide_approval(
    approval_id: str,
    payload: ApprovalDecision,
    ctx: OrgContext = Depends(require_permission("approval:decide")),
    db: Session = Depends(get_db),
):
    req = db.query(ApprovalRequest).filter(ApprovalRequest.id == approval_id, ApprovalRequest.organisation_id == ctx.organisation.id).first()
    if not req:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approval request not found.")
    if req.status != "pending":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Approval is already finalized ({req.status}).")

    req.decided_by = ctx.user.id
    req.decided_at = datetime.now(timezone.utc)
    req.decision_note = payload.decision_note

    if payload.decision == "reject":
        req.status = "rejected"
        req.execution_result = "Action rejected by reviewer; no external action was executed."
    else:
        smtp_ready = bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD)
        if smtp_ready and req.recipient and req.action_type in {"send_payment_reminder", "send_outreach_email", "send_discrepancy_notice"}:
            import smtplib
            from email.message import EmailMessage
            try:
                msg = EmailMessage()
                msg["Subject"] = req.draft_subject or req.title
                msg["From"] = settings.EMAIL_FROM
                msg["To"] = req.recipient
                msg.set_content(req.draft_body or "")
                with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as srv:
                    srv.starttls()
                    srv.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                    srv.send_message(msg)
                req.status = "approved_executed"
                req.execution_result = f"Email transmitted via configured SMTP ({settings.SMTP_HOST}) to {req.recipient}."
            except Exception as exc:
                req.status = "approved_manual"
                req.execution_result = f"Approved, but SMTP delivery failed ({type(exc).__name__}); send manually using drafted text."
        else:
            req.status = "approved_manual"
            req.execution_result = (
                "Approved and logged for manual delivery. Live SMTP server (SMTP_HOST / SMTP_USER / SMTP_PASSWORD) "
                "is not configured, so no email was silently dispatched."
            )

        if req.action_type == "send_outreach_email" and req.target_entity_type == "counterparty" and req.target_entity_id:
            cp = db.query(Counterparty).filter(Counterparty.id == req.target_entity_id, Counterparty.organisation_id == ctx.organisation.id).first()
            if cp:
                cp.outreach_status = "sent" if req.status == "approved_executed" else "approved"

    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action=f"approval.{payload.decision}", resource_type="approval_request", resource_id=req.id, details={"status": req.status})
    db.commit()
    db.refresh(req)
    return {"id": req.id, "status": req.status, "execution_result": req.execution_result}


@router.get("/risk-alerts")
def list_risk_alerts(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(RiskAlert).filter(RiskAlert.organisation_id == ctx.organisation.id).order_by(RiskAlert.created_at.desc()).all()
    return [
        {
            "id": r.id, "risk_category": r.risk_category, "severity": r.severity,
            "claim_type": r.claim_type, "title": r.title, "description": r.description,
            "evidence": r.evidence, "source_reference": r.source_reference,
            "methodology_note": r.methodology_note, "recommended_action": r.recommended_action,
            "linked_entity_type": r.linked_entity_type, "linked_entity_id": r.linked_entity_id,
            "status": r.status, "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/risk-alerts", status_code=status.HTTP_201_CREATED)
def create_risk_alert(payload: RiskAlertCreate, ctx: OrgContext = Depends(require_permission("risk:write")), db: Session = Depends(get_db)):
    alert = RiskAlert(
        organisation_id=ctx.organisation.id,
        risk_category=payload.risk_category,
        severity=payload.severity,
        claim_type=payload.claim_type,
        title=payload.title,
        description=payload.description,
        evidence=payload.evidence,
        source_reference=payload.source_reference or "Manual User Entry",
        methodology_note="Recorded explicitly by workspace compliance/operations reviewer.",
        recommended_action=payload.recommended_action,
        linked_entity_type=payload.linked_entity_type,
        linked_entity_id=payload.linked_entity_id,
        owner_user_id=ctx.user.id,
    )
    db.add(alert)
    db.flush()
    db.add(OperationalTask(
        organisation_id=ctx.organisation.id,
        title=f"Resolve Risk Alert: {alert.title}",
        description=alert.recommended_action,
        category="risk_alert",
        priority=alert.severity,
        linked_entity_type="risk_alert",
        linked_entity_id=alert.id,
        assigned_to=ctx.user.id,
        created_by=ctx.user.id,
    ))
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="risk_alert.created", resource_type="risk_alert", resource_id=alert.id)
    db.commit()
    db.refresh(alert)
    return {"id": alert.id, "title": alert.title, "severity": alert.severity, "claim_type": alert.claim_type}


@router.patch("/risk-alerts/{alert_id}")
def update_risk_alert(alert_id: str, payload: RiskAlertUpdate, ctx: OrgContext = Depends(require_permission("risk:write")), db: Session = Depends(get_db)):
    alert = db.query(RiskAlert).filter(RiskAlert.id == alert_id, RiskAlert.organisation_id == ctx.organisation.id).first()
    if not alert:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Risk alert not found.")
    alert.status = payload.status
    if payload.status in {"mitigated", "dismissed"}:
        tasks = db.query(OperationalTask).filter(OperationalTask.organisation_id == ctx.organisation.id, OperationalTask.linked_entity_type == "risk_alert", OperationalTask.linked_entity_id == alert.id).all()
        for t in tasks:
            t.status = "resolved"
            t.resolution_notes = f"Risk alert marked {payload.status}."
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="risk_alert.updated", resource_type="risk_alert", resource_id=alert.id, details={"status": payload.status})
    db.commit()
    return {"id": alert.id, "status": alert.status}


@router.post("/risk-alerts/scan")
def scan_lifecycle_risks(ctx: OrgContext = Depends(require_permission("risk:write")), db: Session = Depends(get_db)):
    """Derive evidence-backed RiskAlerts from real open discrepancies, overdue invoices, and delayed shipments."""
    org_id = ctx.organisation.id
    created_count = 0

    def _add_if_new(key_type: str, key_id: str, **kwargs):
        nonlocal created_count
        existing = db.query(RiskAlert).filter(
            RiskAlert.organisation_id == org_id,
            RiskAlert.linked_entity_type == key_type,
            RiskAlert.linked_entity_id == key_id,
            RiskAlert.status.in_(["open", "under_review"]),
        ).first()
        if not existing:
            db.add(RiskAlert(organisation_id=org_id, linked_entity_type=key_type, linked_entity_id=key_id, owner_user_id=ctx.user.id, **kwargs))
            created_count += 1

    # 1. Critical document discrepancies
    crits = db.query(DiscrepancyFinding).filter(DiscrepancyFinding.organisation_id == org_id, DiscrepancyFinding.severity == "CRITICAL").all()
    for f in crits:
        _add_if_new(
            "finding", f.id,
            risk_category="document",
            severity="CRITICAL",
            claim_type="data_inconsistency",
            title=f"Critical Document Mismatch: {f.title}",
            description=f.reason,
            evidence=f"{f.doc_a_name}: {f.doc_a_value} vs {f.doc_b_name}: {f.doc_b_value} ({f.evidence_location})",
            source_reference=f.rule_reference or "Verification Engine",
            methodology_note="Triggered deterministically from cross-document CRITICAL finding.",
            recommended_action=f.recommended_action,
        )

    # 2. Overdue receivables
    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    for inv in db.query(ReceivableInvoice).filter(ReceivableInvoice.organisation_id == org_id).all():
        rem = round(inv.total_amount - inv.amount_received, 2)
        try:
            due_dt = datetime.strptime(inv.due_date[:10], "%Y-%m-%d")
        except ValueError:
            due_dt = None
        if rem > 0 and due_dt and due_dt < now_dt:
            days = (now_dt - due_dt).days
            _add_if_new(
                "receivable", inv.id,
                risk_category="payment",
                severity="HIGH" if days < 30 else "CRITICAL",
                claim_type="confirmed_fact",
                title=f"Overdue Export Receivable: {inv.invoice_number} ({days}d overdue)",
                description=f"Buyer {inv.buyer_name} has {inv.currency} {rem:,.2f} unpaid past due date {inv.due_date}.",
                evidence=f"Total {inv.currency} {inv.total_amount:,.2f}, Received {inv.amount_received:,.2f}",
                source_reference="Receivables Ledger",
                methodology_note="Exact date arithmetic between current UTC date and invoice due_date.",
                recommended_action="Prepare and approve payment reminder via Export Payment Recovery Assistant.",
            )

    db.commit()
    return {"new_alerts_created": created_count}


@router.get("/insurance/policies")
def list_policies(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(InsurancePolicy).filter(InsurancePolicy.organisation_id == ctx.organisation.id).order_by(InsurancePolicy.valid_to.asc()).all()
    return [
        {
            "id": p.id, "policy_number": p.policy_number, "insurer_name": p.insurer_name,
            "coverage_type": p.coverage_type, "currency": p.currency, "insured_amount": p.insured_amount,
            "valid_from": p.valid_from, "valid_to": p.valid_to, "linked_shipment_id": p.linked_shipment_id,
            "status": p.status,
        }
        for p in rows
    ]


@router.post("/insurance/policies", status_code=status.HTTP_201_CREATED)
def create_policy(payload: PolicyCreate, ctx: OrgContext = Depends(require_permission("logistics:write")), db: Session = Depends(get_db)):
    p = InsurancePolicy(organisation_id=ctx.organisation.id, **payload.model_dump())
    db.add(p)
    db.commit()
    db.refresh(p)
    return {"id": p.id, "policy_number": p.policy_number, "valid_to": p.valid_to}


@router.get("/insurance/claims")
def list_claims(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(InsuranceClaim).filter(InsuranceClaim.organisation_id == ctx.organisation.id).order_by(InsuranceClaim.created_at.desc()).all()
    return [
        {
            "id": c.id, "policy_id": c.policy_id, "shipment_id": c.shipment_id, "claim_type": c.claim_type,
            "incident_date": c.incident_date, "description": c.description,
            "estimated_loss_amount": c.estimated_loss_amount, "currency": c.currency,
            "return_logistics_cost": c.return_logistics_cost, "evidence_checklist": c.evidence_checklist or [],
            "draft_claim_letter": c.draft_claim_letter, "status": c.status,
            "settlement_amount": c.settlement_amount, "updated_at": c.updated_at,
        }
        for c in rows
    ]


@router.post("/insurance/claims", status_code=status.HTTP_201_CREATED)
def create_claim(payload: ClaimCreate, ctx: OrgContext = Depends(require_permission("logistics:write")), db: Session = Depends(get_db)):
    checklist = [
        {"document": "Marine Insurance Policy Certificate", "done": bool(payload.policy_id)},
        {"document": "Commercial Invoice & Packing List", "done": False},
        {"document": "Bill of Lading / Air Waybill & Carrier Notice of Loss", "done": False},
        {"document": "Independent Surveyor Damage / Shortage Report & Timestamped Photos", "done": False},
    ]
    if payload.claim_type == "rejected_cargo_return":
        checklist.append({"document": "Re-Import Customs Declaration & Return Reason Verification", "done": False})

    draft_letter = (
        f"Subject: Preliminary Marine Claim Notice ({payload.claim_type.replace('_', ' ').title()}) — Incident {payload.incident_date}\n\n"
        f"To Claims Department,\n"
        f"Please record our preliminary incident notification for loss/damage estimated at {payload.currency} {payload.estimated_loss_amount:,.2f}"
        + (f" (plus estimated return logistics cost {payload.currency} {payload.return_logistics_cost:,.2f})" if payload.return_logistics_cost > 0 else "")
        + f".\nIncident Summary: {payload.description}\n\n"
        f"Notice: This draft supports claim evidence preparation and does not constitute insurer acceptance or legal determination.\n"
        f"Prepared by {ctx.organisation.name}"
    )

    c = InsuranceClaim(
        organisation_id=ctx.organisation.id,
        policy_id=payload.policy_id,
        shipment_id=payload.shipment_id,
        claim_type=payload.claim_type,
        incident_date=payload.incident_date,
        description=payload.description,
        estimated_loss_amount=payload.estimated_loss_amount,
        currency=payload.currency.upper(),
        return_logistics_cost=payload.return_logistics_cost,
        evidence_checklist=checklist,
        draft_claim_letter=draft_letter,
        status="evidence_gathering",
        created_by=ctx.user.id,
    )
    db.add(c)
    db.flush()
    db.add(OperationalTask(
        organisation_id=ctx.organisation.id,
        title=f"Prepare Insurance Claim Evidence ({payload.claim_type})",
        description="Assemble survey report, B/L notice of loss, photos, and commercial docs for claim submission.",
        category="claim",
        priority="HIGH",
        linked_entity_type="claim",
        linked_entity_id=c.id,
        created_by=ctx.user.id,
    ))
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="claim.created", resource_type="insurance_claim", resource_id=c.id)
    db.commit()
    db.refresh(c)
    return {
        "id": c.id, "status": c.status, "evidence_checklist": c.evidence_checklist, "draft_claim_letter": c.draft_claim_letter
    }


@router.patch("/insurance/claims/{claim_id}")
def update_claim(claim_id: str, payload: ClaimUpdate, ctx: OrgContext = Depends(require_permission("logistics:write")), db: Session = Depends(get_db)):
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id, InsuranceClaim.organisation_id == ctx.organisation.id).first()
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Insurance claim not found.")
    c.status = payload.status
    if payload.settlement_amount is not None:
        c.settlement_amount = payload.settlement_amount
    db.commit()
    return {"id": c.id, "status": c.status, "settlement_amount": c.settlement_amount}
