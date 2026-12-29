from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.models import ComplianceCheck, CorrectionTask, DiscrepancyFinding, LCRecord, Transaction
from app.services.verification import run_transaction_verification

router = APIRouter(tags=["Verification, LC & EXIM Compliance"])


def _get_tx(db: Session, tx_id: str, org_id: str) -> Transaction:
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.organisation_id == org_id, Transaction.deleted_at.is_(None))
        .first()
    )
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    return tx


@router.post("/transactions/{tx_id}/verify")
def trigger_verification(
    tx_id: str,
    ctx: OrgContext = Depends(require_permission("verification:run")),
    db: Session = Depends(get_db),
):
    tx = _get_tx(db, tx_id, ctx.organisation.id)
    job = run_transaction_verification(db, tx, ctx.organisation, user_id=ctx.user.id)
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="verification.executed",
        resource_type="transaction",
        resource_id=tx.id,
        details=job.summary_payload,
    )
    db.commit()
    return {
        "job_id": job.id,
        "status": job.status,
        "duration_ms": job.duration_ms,
        "summary": job.summary_payload,
        "verification_status": tx.verification_status,
        "risk_level": tx.risk_level,
    }


@router.get("/transactions/{tx_id}/findings")
def list_transaction_findings(
    tx_id: str,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    tx = _get_tx(db, tx_id, ctx.organisation.id)
    findings = (
        db.query(DiscrepancyFinding)
        .filter(DiscrepancyFinding.transaction_id == tx.id, DiscrepancyFinding.organisation_id == ctx.organisation.id)
        .order_by(DiscrepancyFinding.created_at.asc())
        .all()
    )
    tasks_by_finding = {
        t.finding_id: t
        for t in db.query(CorrectionTask).filter(CorrectionTask.transaction_id == tx.id).all()
    }
    return [
        {
            "id": f.id,
            "discrepancy_code": f.discrepancy_code,
            "category": f.category,
            "severity": f.severity,
            "match_status": f.match_status,
            "title": f.title,
            "field_name": f.field_name,
            "doc_a_id": f.doc_a_id,
            "doc_a_name": f.doc_a_name,
            "doc_a_value": f.doc_a_value,
            "doc_b_id": f.doc_b_id,
            "doc_b_name": f.doc_b_name,
            "doc_b_value": f.doc_b_value,
            "reason": f.reason,
            "why_it_matters": f.why_it_matters,
            "evidence_location": f.evidence_location,
            "recommended_action": f.recommended_action,
            "rule_reference": f.rule_reference,
            "requires_human_review": f.requires_human_review,
            "is_demo": f.is_demo,
            "correction_task": (
                {
                    "id": tasks_by_finding[f.id].id,
                    "status": tasks_by_finding[f.id].status,
                    "owner_party": tasks_by_finding[f.id].owner_party,
                    "assigned_to": tasks_by_finding[f.id].assigned_to,
                    "suggested_resolution": tasks_by_finding[f.id].suggested_resolution,
                    "checklist": tasks_by_finding[f.id].checklist,
                    "resolution_notes": tasks_by_finding[f.id].resolution_notes,
                    "updated_at": tasks_by_finding[f.id].updated_at,
                }
                if f.id in tasks_by_finding
                else None
            ),
        }
        for f in findings
    ]


@router.get("/transactions/{tx_id}/lc")
def get_transaction_lc(
    tx_id: str,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    tx = _get_tx(db, tx_id, ctx.organisation.id)
    rec = db.query(LCRecord).filter(LCRecord.transaction_id == tx.id, LCRecord.organisation_id == ctx.organisation.id).first()
    if not rec:
        return {"lc_record": None}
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


@router.get("/lc-records")
def list_org_lc_records(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(LCRecord, Transaction)
        .join(Transaction, Transaction.id == LCRecord.transaction_id)
        .filter(LCRecord.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .all()
    )
    return [
        {
            "id": rec.id,
            "transaction_id": tx.id,
            "reference_code": tx.reference_code,
            "lc_number": rec.lc_number,
            "issuing_bank": rec.issuing_bank,
            "advising_bank": rec.advising_bank,
            "currency": rec.currency,
            "max_amount": rec.max_amount,
            "expiry_date": rec.expiry_date,
            "latest_shipment_date": rec.latest_shipment_date,
            "checklist_results": rec.checklist_results,
            "feasibility_findings": rec.feasibility_findings,
            "rule_standard_note": rec.rule_standard_note,
            "is_demo": tx.is_demo,
        }
        for rec, tx in rows
    ]


@router.get("/transactions/{tx_id}/compliance")
def get_transaction_compliance(
    tx_id: str,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    tx = _get_tx(db, tx_id, ctx.organisation.id)
    checks = (
        db.query(ComplianceCheck)
        .filter(ComplianceCheck.transaction_id == tx.id, ComplianceCheck.organisation_id == ctx.organisation.id)
        .all()
    )
    return [
        {
            "id": c.id,
            "rule_code": c.rule_code,
            "rule_name": c.rule_name,
            "authority": c.authority,
            "jurisdiction": c.jurisdiction,
            "status": c.status,
            "explanation": c.explanation,
            "evidence": c.evidence,
            "last_verified_date": c.last_verified_date,
            "source_reference": c.source_reference,
        }
        for c in checks
    ]


@router.get("/compliance/checks")
def list_org_compliance_checks(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(ComplianceCheck, Transaction)
        .join(Transaction, Transaction.id == ComplianceCheck.transaction_id)
        .filter(ComplianceCheck.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .order_by(ComplianceCheck.created_at.desc())
        .all()
    )
    return [
        {
            "id": c.id,
            "transaction_id": tx.id,
            "reference_code": tx.reference_code,
            "rule_code": c.rule_code,
            "rule_name": c.rule_name,
            "authority": c.authority,
            "jurisdiction": c.jurisdiction,
            "status": c.status,
            "explanation": c.explanation,
            "last_verified_date": c.last_verified_date,
            "source_reference": c.source_reference,
            "is_demo": tx.is_demo,
        }
        for c, tx in rows
    ]
