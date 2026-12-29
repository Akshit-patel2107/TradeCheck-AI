from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.models import CorrectionTask, DiscrepancyFinding, OrganisationMember, Transaction
from app.schemas.all_schemas import CorrectionStatusUpdate

router = APIRouter(tags=["Discrepancies & Corrections"])

VALID_CORRECTION_STATUSES = {
    "open",
    "under_review",
    "correction_suggested",
    "awaiting_confirmation",
    "resolved",
    "rejected",
    "escalated",
}


@router.get("/discrepancies")
def list_org_discrepancies(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(DiscrepancyFinding, Transaction, CorrectionTask)
        .join(Transaction, Transaction.id == DiscrepancyFinding.transaction_id)
        .outerjoin(CorrectionTask, CorrectionTask.finding_id == DiscrepancyFinding.id)
        .filter(DiscrepancyFinding.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .order_by(DiscrepancyFinding.created_at.desc())
        .all()
    )
    return [
        {
            "id": f.id,
            "discrepancy_code": f.discrepancy_code,
            "transaction_id": tx.id,
            "reference_code": tx.reference_code,
            "severity": f.severity,
            "category": f.category,
            "title": f.title,
            "field_name": f.field_name,
            "doc_a_name": f.doc_a_name,
            "doc_a_value": f.doc_a_value,
            "doc_b_name": f.doc_b_name,
            "doc_b_value": f.doc_b_value,
            "reason": f.reason,
            "recommended_action": f.recommended_action,
            "evidence_location": f.evidence_location,
            "is_demo": tx.is_demo,
            "task_id": t.id if t else None,
            "task_status": t.status if t else "open",
            "owner_party": t.owner_party if t else None,
        }
        for f, tx, t in rows
    ]


@router.patch("/corrections/{task_id}")
def update_correction_task(
    task_id: str,
    payload: CorrectionStatusUpdate,
    ctx: OrgContext = Depends(require_permission("discrepancy:resolve")),
    db: Session = Depends(get_db),
):
    if payload.status not in VALID_CORRECTION_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid status. Must be one of: {', '.join(sorted(VALID_CORRECTION_STATUSES))}",
        )
    task = (
        db.query(CorrectionTask)
        .filter(CorrectionTask.id == task_id, CorrectionTask.organisation_id == ctx.organisation.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Correction task not found.")

    task.status = payload.status
    if payload.resolution_notes is not None:
        task.resolution_notes = payload.resolution_notes
    if payload.assigned_to is not None:
        is_member = (
            db.query(OrganisationMember)
            .filter(
                OrganisationMember.organisation_id == ctx.organisation.id,
                OrganisationMember.user_id == payload.assigned_to,
                OrganisationMember.status == "active",
            )
            .first()
        )
        if not is_member:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Assignee must be an active member of this organisation.")
        task.assigned_to = payload.assigned_to
    if payload.owner_party is not None:
        task.owner_party = payload.owner_party
    if payload.checklist is not None:
        task.checklist = payload.checklist
    if payload.status == "resolved":
        task.resolved_by = ctx.user.id
        task.resolved_at = datetime.now(timezone.utc)

    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="correction_task.updated",
        resource_type="correction_task",
        resource_id=task.id,
        details={"status": task.status},
    )
    db.commit()
    db.refresh(task)
    return {
        "id": task.id,
        "status": task.status,
        "owner_party": task.owner_party,
        "resolution_notes": task.resolution_notes,
        "checklist": task.checklist,
        "resolved_at": task.resolved_at,
    }
