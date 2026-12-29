from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.models import (
    AuditLog,
    CommunicationLog,
    CommunicationTemplate,
    CorrectionDraft,
    CorrectionTask,
    DiscrepancyFinding,
    Document,
    LCAmendmentDraft,
    LCRecord,
    ShipmentDeadline,
    Transaction,
)
from app.services.communication_service import RECIPIENT_ROLES, TEMPLATE_TYPES, generate_trade_message
from app.services.deadline_engine import serialize_deadline, sync_transaction_deadlines
from app.services.lc_engine import evaluate_lc_intelligence, generate_lc_amendment_drafts
from app.services.risk_engine import compute_trade_risk_score
from app.services.verification import build_side_by_side_matrix

router = APIRouter(tags=["Trade Intelligence Workspace"])


def _get_tx(db: Session, tx_id: str, org_id: str) -> Transaction:
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.organisation_id == org_id, Transaction.deleted_at.is_(None))
        .first()
    )
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    return tx


class LCRecordUpdateRequest(BaseModel):
    lc_number: Optional[str] = None
    issuing_bank: Optional[str] = None
    advising_bank: Optional[str] = None
    applicant: Optional[str] = None
    beneficiary: Optional[str] = None
    expiry_date: Optional[str] = None
    expiry_place: Optional[str] = None
    latest_shipment_date: Optional[str] = None
    presentation_period_days: Optional[int] = Field(default=None, ge=1, le=180)
    currency: Optional[str] = None
    max_amount: Optional[float] = Field(default=None, ge=0)
    tolerance_pct: Optional[float] = Field(default=None, ge=0, le=50)
    partial_shipment: Optional[str] = None
    transshipment: Optional[str] = None
    port_of_loading: Optional[str] = None
    port_of_discharge: Optional[str] = None
    goods_description: Optional[str] = None
    required_documents: Optional[List[str]] = None
    required_certificates: Optional[List[str]] = None
    shipping_conditions: Optional[str] = None
    insurance_requirements: Optional[str] = None
    special_conditions: Optional[str] = None
    applicable_rules: Optional[str] = None


class AmendmentGenerateIssue(BaseModel):
    title: str = Field(min_length=2, max_length=255)
    source: Optional[str] = None
    original_clause: Optional[str] = None
    reason: Optional[str] = None


class AmendmentGenerateRequest(BaseModel):
    issues: List[AmendmentGenerateIssue] = Field(min_length=1, max_length=10)


class AmendmentUpdateRequest(BaseModel):
    title: Optional[str] = None
    proposed_wording: Optional[str] = None
    alternative_wording: Optional[str] = None
    amendment_reason: Optional[str] = None
    business_justification: Optional[str] = None
    buyer_communication: Optional[str] = None
    status: Optional[str] = Field(default=None, pattern="^(draft|approved|exported|rejected)$")


class DeadlineCreateRequest(BaseModel):
    deadline_type: str = "custom"
    title: str = Field(min_length=2, max_length=255)
    due_date: str = Field(min_length=8, max_length=32)
    reminder_days_before: int = Field(default=3, ge=0, le=60)
    notes: Optional[str] = None


class DeadlineUpdateRequest(BaseModel):
    title: Optional[str] = None
    due_date: Optional[str] = None
    status: Optional[str] = Field(default=None, pattern="^(upcoming|due_soon|overdue|completed)$")
    reminder_days_before: Optional[int] = Field(default=None, ge=0, le=60)
    confirm_calculation: Optional[bool] = None
    notes: Optional[str] = None


class CommunicationGenerateRequest(BaseModel):
    transaction_id: Optional[str] = None
    template_type: str = "discrepancy_clarification"
    recipient_role: str = "buyer"
    recipient_name: Optional[str] = None
    recipient_contact: Optional[str] = None
    channel: str = Field(default="email", pattern="^(email|whatsapp_copy|internal_draft)$")
    tone: str = Field(default="formal", pattern="^(formal|friendly)$")
    language: str = Field(default="en", pattern="^(en|hi|gu)$")
    custom_context: Optional[str] = None
    save_log: bool = True


class CommunicationTemplateCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    template_type: str = "custom"
    recipient_role: str = "buyer"
    tone: str = Field(default="formal", pattern="^(formal|friendly)$")
    subject_template: str = Field(min_length=2, max_length=255)
    body_template: str = Field(min_length=5)


class CorrectionDraftUpdateRequest(BaseModel):
    edited_value: Optional[str] = None
    status: Optional[str] = Field(default=None, pattern="^(pending|approved|rejected|applied_to_draft)$")
    explanation: Optional[str] = None


# --- Upgrade 1: Smart LC Edit & Feasibility Re-evaluation ---
@router.patch("/transactions/{tx_id}/lc")
def update_transaction_lc(
    tx_id: str,
    payload: LCRecordUpdateRequest,
    ctx: OrgContext = Depends(require_permission("field:correct")),
    db: Session = Depends(get_db),
):
    tx = _get_tx(db, tx_id, ctx.organisation.id)
    rec = db.query(LCRecord).filter(LCRecord.transaction_id == tx.id, LCRecord.organisation_id == ctx.organisation.id).first()
    if not rec:
        rec = LCRecord(organisation_id=ctx.organisation.id, transaction_id=tx.id)
        db.add(rec)
    updates = payload.model_dump(exclude_none=True)
    for k, v in updates.items():
        setattr(rec, k, v)
    db.flush()
    rec = evaluate_lc_intelligence(db, tx, existing_record=rec)
    sync_transaction_deadlines(db, tx, user_id=ctx.user.id)
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="lc_record.updated",
        resource_type="transaction",
        resource_id=tx.id,
        details={"updated_fields": list(updates.keys())},
    )
    db.commit()
    db.refresh(rec)
    return {
        "lc_record": {
            "id": rec.id,
            "lc_number": rec.lc_number,
            "issuing_bank": rec.issuing_bank,
            "advising_bank": rec.advising_bank,
            "applicant": rec.applicant,
            "beneficiary": rec.beneficiary,
            "expiry_date": rec.expiry_date,
            "expiry_place": rec.expiry_place,
            "latest_shipment_date": rec.latest_shipment_date,
            "presentation_period_days": rec.presentation_period_days,
            "currency": rec.currency,
            "max_amount": rec.max_amount,
            "tolerance_pct": rec.tolerance_pct,
            "partial_shipment": rec.partial_shipment,
            "transshipment": rec.transshipment,
            "port_of_loading": rec.port_of_loading,
            "port_of_discharge": rec.port_of_discharge,
            "goods_description": rec.goods_description,
            "required_documents": rec.required_documents,
            "required_certificates": rec.required_certificates,
            "shipping_conditions": rec.shipping_conditions,
            "insurance_requirements": rec.insurance_requirements,
            "special_conditions": rec.special_conditions,
            "applicable_rules": rec.applicable_rules,
            "checklist_results": rec.checklist_results,
            "feasibility_findings": rec.feasibility_findings,
            "rule_standard_note": rec.rule_standard_note,
        }
    }


def _serialize_amendment(a: LCAmendmentDraft) -> Dict[str, Any]:
    return {
        "id": a.id,
        "transaction_id": a.transaction_id,
        "lc_record_id": a.lc_record_id,
        "title": a.title,
        "discrepancy_source": a.discrepancy_source,
        "proposed_wording": a.proposed_wording,
        "alternative_wording": a.alternative_wording,
        "amendment_reason": a.amendment_reason,
        "business_justification": a.business_justification,
        "buyer_communication": a.buyer_communication,
        "status": a.status,
        "created_at": a.created_at,
        "updated_at": a.updated_at,
    }


@router.get("/transactions/{tx_id}/lc/amendments")
def list_lc_amendments(tx_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    _get_tx(db, tx_id, ctx.organisation.id)
    rows = (
        db.query(LCAmendmentDraft)
        .filter(LCAmendmentDraft.transaction_id == tx_id, LCAmendmentDraft.organisation_id == ctx.organisation.id)
        .order_by(LCAmendmentDraft.created_at.desc())
        .all()
    )
    return [_serialize_amendment(r) for r in rows]


@router.post("/transactions/{tx_id}/lc/amendments", status_code=status.HTTP_201_CREATED)
def create_lc_amendments(
    tx_id: str,
    payload: AmendmentGenerateRequest,
    ctx: OrgContext = Depends(require_permission("field:correct")),
    db: Session = Depends(get_db),
):
    tx = _get_tx(db, tx_id, ctx.organisation.id)
    rec = db.query(LCRecord).filter(LCRecord.transaction_id == tx.id, LCRecord.organisation_id == ctx.organisation.id).first()
    if not rec:
        rec = LCRecord(organisation_id=ctx.organisation.id, transaction_id=tx.id, applicant=tx.buyer_name, beneficiary=tx.seller_name, currency=tx.currency)
        db.add(rec)
        db.flush()
    drafts = generate_lc_amendment_drafts(db, tx, rec, [i.model_dump() for i in payload.issues], user_id=ctx.user.id)
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="lc_amendment.generated",
        resource_type="transaction",
        resource_id=tx.id,
        details={"count": len(drafts)},
    )
    db.commit()
    return [_serialize_amendment(d) for d in drafts]


@router.patch("/lc/amendments/{draft_id}")
def update_lc_amendment(
    draft_id: str,
    payload: AmendmentUpdateRequest,
    ctx: OrgContext = Depends(require_permission("field:correct")),
    db: Session = Depends(get_db),
):
    draft = (
        db.query(LCAmendmentDraft)
        .filter(LCAmendmentDraft.id == draft_id, LCAmendmentDraft.organisation_id == ctx.organisation.id)
        .first()
    )
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="LC Amendment draft not found.")
    for k, v in payload.model_dump(exclude_none=True).items():
        setattr(draft, k, v)
    if payload.status == "approved":
        draft.approved_by = ctx.user.id
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="lc_amendment.updated",
        resource_type="lc_amendment",
        resource_id=draft.id,
        details={"status": draft.status},
    )
    db.commit()
    db.refresh(draft)
    return _serialize_amendment(draft)


@router.delete("/lc/amendments/{draft_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_lc_amendment(
    draft_id: str,
    ctx: OrgContext = Depends(require_permission("field:correct")),
    db: Session = Depends(get_db),
):
    draft = (
        db.query(LCAmendmentDraft)
        .filter(LCAmendmentDraft.id == draft_id, LCAmendmentDraft.organisation_id == ctx.organisation.id)
        .first()
    )
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="LC Amendment draft not found.")
    db.delete(draft)
    db.commit()


# --- Upgrade 2: Side-by-Side Comparison Matrix ---
@router.get("/transactions/{tx_id}/comparison-matrix")
def get_comparison_matrix(tx_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    _get_tx(db, tx_id, ctx.organisation.id)
    return build_side_by_side_matrix(db, tx_id)


# --- Upgrade 3: 3-Dimension Trade Risk Score ---
@router.get("/transactions/{tx_id}/risk-score")
def get_transaction_risk_score(tx_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    tx = _get_tx(db, tx_id, ctx.organisation.id)
    return compute_trade_risk_score(db, tx)


# --- Upgrade 4: Deadline Management ---
@router.get("/deadlines")
def list_org_deadlines(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(ShipmentDeadline, Transaction)
        .join(Transaction, Transaction.id == ShipmentDeadline.transaction_id)
        .filter(ShipmentDeadline.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .order_by(ShipmentDeadline.due_date.asc())
        .all()
    )
    return [serialize_deadline(d, tx.reference_code) for d, tx in rows]


@router.get("/transactions/{tx_id}/deadlines")
def list_tx_deadlines(tx_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    tx = _get_tx(db, tx_id, ctx.organisation.id)
    rows = sync_transaction_deadlines(db, tx, user_id=ctx.user.id)
    db.commit()
    return [serialize_deadline(d, tx.reference_code) for d in rows]


@router.post("/transactions/{tx_id}/deadlines", status_code=status.HTTP_201_CREATED)
def create_tx_deadline(
    tx_id: str,
    payload: DeadlineCreateRequest,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    tx = _get_tx(db, tx_id, ctx.organisation.id)
    dl = ShipmentDeadline(
        organisation_id=ctx.organisation.id,
        transaction_id=tx.id,
        deadline_type=payload.deadline_type,
        title=payload.title.strip(),
        due_date=payload.due_date[:10],
        calculated_from_lc=False,
        requires_confirmation=False,
        reminder_days_before=payload.reminder_days_before,
        notes=payload.notes,
        is_demo=tx.is_demo,
        created_by=ctx.user.id,
    )
    db.add(dl)
    db.commit()
    db.refresh(dl)
    return serialize_deadline(dl, tx.reference_code)


@router.patch("/deadlines/{deadline_id}")
def update_deadline(
    deadline_id: str,
    payload: DeadlineUpdateRequest,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    dl = (
        db.query(ShipmentDeadline)
        .filter(ShipmentDeadline.id == deadline_id, ShipmentDeadline.organisation_id == ctx.organisation.id)
        .first()
    )
    if not dl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deadline not found.")
    if payload.title is not None:
        dl.title = payload.title
    if payload.due_date is not None:
        dl.due_date = payload.due_date[:10]
    if payload.status is not None:
        dl.status = payload.status
    if payload.reminder_days_before is not None:
        dl.reminder_days_before = payload.reminder_days_before
    if payload.notes is not None:
        dl.notes = payload.notes
    if payload.confirm_calculation:
        dl.requires_confirmation = False
        dl.confirmed_by = ctx.user.id
        dl.confirmed_at = datetime.now(timezone.utc)
    tx = db.query(Transaction).filter(Transaction.id == dl.transaction_id).first()
    db.commit()
    db.refresh(dl)
    return serialize_deadline(dl, tx.reference_code if tx else "")


@router.delete("/deadlines/{deadline_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_deadline(
    deadline_id: str,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    dl = (
        db.query(ShipmentDeadline)
        .filter(ShipmentDeadline.id == deadline_id, ShipmentDeadline.organisation_id == ctx.organisation.id)
        .first()
    )
    if not dl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deadline not found.")
    db.delete(dl)
    db.commit()


# --- Upgrade 6: Trade Communication Centre ---
@router.get("/communications/meta")
def get_communication_meta(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    templates = (
        db.query(CommunicationTemplate)
        .filter(CommunicationTemplate.organisation_id == ctx.organisation.id)
        .order_by(CommunicationTemplate.created_at.desc())
        .all()
    )
    return {
        "recipient_roles": [{"id": k, "label": v} for k, v in RECIPIENT_ROLES.items()],
        "template_types": [{"id": k, "label": v} for k, v in TEMPLATE_TYPES.items()],
        "saved_templates": [
            {
                "id": t.id,
                "name": t.name,
                "template_type": t.template_type,
                "recipient_role": t.recipient_role,
                "tone": t.tone,
                "subject_template": t.subject_template,
                "body_template": t.body_template,
                "created_at": t.created_at,
            }
            for t in templates
        ],
    }


@router.post("/communications/generate")
def generate_communication(
    payload: CommunicationGenerateRequest,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    tx = _get_tx(db, payload.transaction_id, ctx.organisation.id) if payload.transaction_id else None
    result = generate_trade_message(
        db,
        ctx.organisation,
        tx,
        template_type=payload.template_type,
        recipient_role=payload.recipient_role,
        recipient_name=payload.recipient_name,
        tone=payload.tone,
        language=payload.language,
        custom_context=payload.custom_context,
    )
    log_id = None
    if payload.save_log:
        log = CommunicationLog(
            organisation_id=ctx.organisation.id,
            transaction_id=tx.id if tx else None,
            template_type=payload.template_type,
            recipient_role=payload.recipient_role,
            recipient_name=payload.recipient_name,
            recipient_contact=payload.recipient_contact,
            channel=payload.channel,
            tone=payload.tone,
            language=payload.language,
            subject=result["subject"],
            body=result["body"],
            translated_subject=result["translated_subject"] or None,
            translated_body=result["translated_body"] or None,
            status="draft",
            created_by=ctx.user.id,
        )
        db.add(log)
        db.commit()
        db.refresh(log)
        log_id = log.id
    return {"id": log_id, **result}


@router.get("/communications/logs")
def list_communication_logs(
    transaction_id: Optional[str] = None,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    q = db.query(CommunicationLog).filter(CommunicationLog.organisation_id == ctx.organisation.id)
    if transaction_id:
        q = q.filter(CommunicationLog.transaction_id == transaction_id)
    rows = q.order_by(CommunicationLog.created_at.desc()).limit(50).all()
    return [
        {
            "id": r.id,
            "transaction_id": r.transaction_id,
            "template_type": r.template_type,
            "recipient_role": r.recipient_role,
            "recipient_name": r.recipient_name,
            "channel": r.channel,
            "tone": r.tone,
            "language": r.language,
            "subject": r.subject,
            "body": r.body,
            "translated_subject": r.translated_subject,
            "translated_body": r.translated_body,
            "status": r.status,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/communications/templates", status_code=status.HTTP_201_CREATED)
def save_communication_template(
    payload: CommunicationTemplateCreate,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    tpl = CommunicationTemplate(
        organisation_id=ctx.organisation.id,
        name=payload.name.strip(),
        template_type=payload.template_type,
        recipient_role=payload.recipient_role,
        tone=payload.tone,
        subject_template=payload.subject_template.strip(),
        body_template=payload.body_template.strip(),
        created_by=ctx.user.id,
    )
    db.add(tpl)
    db.commit()
    db.refresh(tpl)
    return {"id": tpl.id, "name": tpl.name}


@router.delete("/communications/templates/{tpl_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_communication_template(
    tpl_id: str,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    tpl = (
        db.query(CommunicationTemplate)
        .filter(CommunicationTemplate.id == tpl_id, CommunicationTemplate.organisation_id == ctx.organisation.id)
        .first()
    )
    if not tpl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template not found.")
    db.delete(tpl)
    db.commit()


# --- Upgrade 7: Smart Document Correction Workspace ---
@router.get("/transactions/{tx_id}/correction-drafts")
def list_correction_drafts(tx_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    _get_tx(db, tx_id, ctx.organisation.id)
    rows = (
        db.query(CorrectionDraft)
        .filter(CorrectionDraft.transaction_id == tx_id, CorrectionDraft.organisation_id == ctx.organisation.id)
        .order_by(CorrectionDraft.created_at.asc())
        .all()
    )
    docs = {d.id: d.filename for d in db.query(Document).filter(Document.transaction_id == tx_id).all()}
    return [
        {
            "id": r.id,
            "transaction_id": r.transaction_id,
            "document_id": r.document_id,
            "document_filename": docs.get(r.document_id or "", "Transaction Document"),
            "finding_id": r.finding_id,
            "field_key": r.field_key,
            "field_label": r.field_label,
            "original_value": r.original_value,
            "expected_value": r.expected_value,
            "suggested_value": r.suggested_value,
            "edited_value": r.edited_value,
            "explanation": r.explanation,
            "status": r.status,
            "reviewed_at": r.reviewed_at,
            "updated_at": r.updated_at,
        }
        for r in rows
    ]


@router.patch("/correction-drafts/{draft_id}")
def update_correction_draft(
    draft_id: str,
    payload: CorrectionDraftUpdateRequest,
    ctx: OrgContext = Depends(require_permission("field:correct")),
    db: Session = Depends(get_db),
):
    draft = (
        db.query(CorrectionDraft)
        .filter(CorrectionDraft.id == draft_id, CorrectionDraft.organisation_id == ctx.organisation.id)
        .first()
    )
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Correction draft not found.")
    if payload.edited_value is not None:
        draft.edited_value = payload.edited_value
    if payload.explanation is not None:
        draft.explanation = payload.explanation
    if payload.status is not None:
        draft.status = payload.status
        draft.reviewed_by = ctx.user.id
        draft.reviewed_at = datetime.now(timezone.utc)
        # Sync linked CorrectionTask if approved
        if payload.status in {"approved", "applied_to_draft"} and draft.finding_id:
            task = db.query(CorrectionTask).filter(CorrectionTask.finding_id == draft.finding_id).first()
            if task and task.status == "open":
                task.status = "correction_suggested"
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="correction_draft.updated",
        resource_type="correction_draft",
        resource_id=draft.id,
        details={"status": draft.status},
    )
    db.commit()
    db.refresh(draft)
    return {
        "id": draft.id,
        "edited_value": draft.edited_value,
        "status": draft.status,
        "reviewed_at": draft.reviewed_at,
    }


# --- Upgrade 10: Dashboard Attention Required & Recent Trade Intelligence ---
@router.get("/analytics/intelligence-feed")
def get_dashboard_intelligence_feed(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    org_id = ctx.organisation.id
    txs = (
        db.query(Transaction)
        .filter(Transaction.organisation_id == org_id, Transaction.deleted_at.is_(None), Transaction.is_archived.is_(False))
        .all()
    )
    tx_map = {t.id: t for t in txs}

    attention_items: List[Dict[str, Any]] = []
    # 1. Critical/High unresolved discrepancies
    findings = (
        db.query(DiscrepancyFinding)
        .join(CorrectionTask, CorrectionTask.finding_id == DiscrepancyFinding.id, isouter=True)
        .filter(DiscrepancyFinding.organisation_id == org_id, DiscrepancyFinding.severity.in_(["CRITICAL", "HIGH"]))
        .order_by(DiscrepancyFinding.created_at.desc())
        .limit(12)
        .all()
    )
    open_task_map = {
        t.finding_id: t
        for t in db.query(CorrectionTask).filter(CorrectionTask.organisation_id == org_id).all()
    }
    for f in findings:
        t = open_task_map.get(f.id)
        if t and t.status in {"resolved", "rejected"}:
            continue
        tx = tx_map.get(f.transaction_id)
        if not tx:
            continue
        attention_items.append({
            "kind": "discrepancy",
            "priority": f.severity,
            "title": f.title,
            "subtitle": f"{tx.reference_code} · {f.evidence_location or f.field_name}",
            "href": f"/app/transactions/{tx.id}?tab=verification",
            "created_at": f.created_at,
        })

    # 2. Urgent / Overdue Deadlines
    deadlines = (
        db.query(ShipmentDeadline)
        .filter(ShipmentDeadline.organisation_id == org_id, ShipmentDeadline.status != "completed")
        .order_by(ShipmentDeadline.due_date.asc())
        .all()
    )
    upcoming_deadlines = []
    for d in deadlines:
        tx = tx_map.get(d.transaction_id)
        if not tx:
            continue
        ser = serialize_deadline(d, tx.reference_code)
        upcoming_deadlines.append(ser)
        if ser["status"] in {"overdue", "due_soon"} or ser["requires_confirmation"]:
            attention_items.append({
                "kind": "deadline",
                "priority": "CRITICAL" if ser["status"] == "overdue" else "HIGH",
                "title": ser["title"],
                "subtitle": f"{tx.reference_code} · Due {ser['due_date']}" + (" (Confirm calc)" if ser["requires_confirmation"] else ""),
                "href": f"/app/transactions/{tx.id}?tab=deadlines",
                "created_at": d.created_at,
            })

    # 3. Pending LC Amendment drafts & LC records under review
    pending_amendments = (
        db.query(LCAmendmentDraft)
        .filter(LCAmendmentDraft.organisation_id == org_id, LCAmendmentDraft.status == "draft")
        .all()
    )
    lcs = db.query(LCRecord).filter(LCRecord.organisation_id == org_id).all()

    risk_dist = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0, "UNVERIFIED": 0}
    for t in txs:
        lvl = t.risk_level if t.risk_level in risk_dist else "UNVERIFIED"
        risk_dist[lvl] += 1

    logs = (
        db.query(AuditLog)
        .filter(AuditLog.organisation_id == org_id)
        .order_by(AuditLog.created_at.desc())
        .limit(12)
        .all()
    )

    return {
        "attention_required": attention_items[:10],
        "counts": {
            "active_transactions": len(txs),
            "lcs_under_review": len(lcs),
            "pending_amendments": len(pending_amendments),
            "upcoming_deadlines": len(upcoming_deadlines),
        },
        "risk_distribution": [{"level": k, "count": v} for k, v in risk_dist.items()],
        "upcoming_deadlines": upcoming_deadlines[:6],
        "recent_trade_intelligence": [
            {
                "id": l.id,
                "action": l.action,
                "resource_type": l.resource_type,
                "resource_id": l.resource_id,
                "details": l.details,
                "created_at": l.created_at,
            }
            for l in logs
        ],
    }
