from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.core.security import sign_resource_url, verify_signed_resource
from app.models import Report, Transaction
from app.services.pdf_report import generate_verification_pdf_report
from app.services.storage import read_private_document

router = APIRouter(tags=["Reports"])
settings = get_settings()


def _serialize_report(r: Report, tx_ref: str = "") -> dict:
    qs = sign_resource_url("report", r.id, r.organisation_id)
    return {
        "id": r.id,
        "transaction_id": r.transaction_id,
        "reference_code": tx_ref,
        "audit_reference": r.audit_reference,
        "report_type": r.report_type,
        "overall_status": r.overall_status,
        "summary_payload": r.summary_payload,
        "is_demo": r.is_demo,
        "download_url": f"{settings.API_V1_PREFIX}/reports/{r.id}/download?{qs}",
        "created_at": r.created_at,
    }


@router.get("/reports")
def list_org_reports(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(Report, Transaction)
        .join(Transaction, Transaction.id == Report.transaction_id)
        .filter(Report.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .order_by(Report.created_at.desc())
        .all()
    )
    return [_serialize_report(r, tx.reference_code) for r, tx in rows]


class ReportCreateRequest(BaseModel):
    report_type: str = "verification_report"


@router.post("/transactions/{tx_id}/reports", status_code=status.HTTP_201_CREATED)
def create_transaction_report(
    tx_id: str,
    payload: Optional[ReportCreateRequest] = Body(default=None),
    ctx: OrgContext = Depends(require_permission("report:generate")),
    db: Session = Depends(get_db),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .first()
    )
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    rtype = payload.report_type if payload else "verification_report"
    rep = generate_verification_pdf_report(db, tx, ctx.organisation, ctx.user.id, report_type=rtype)
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="report.generated",
        resource_type="report",
        resource_id=rep.id,
        details={"audit_reference": rep.audit_reference, "report_type": rep.report_type},
    )
    db.commit()
    return _serialize_report(rep, tx.reference_code)


@router.get("/reports/{report_id}/download")
def download_report(
    report_id: str,
    expires: int = Query(...),
    org: str = Query(...),
    sig: str = Query(...),
    db: Session = Depends(get_db),
):
    if not verify_signed_resource("report", report_id, org, expires, sig):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Signed report URL is invalid or expired.")
    rep = db.query(Report).filter(Report.id == report_id, Report.organisation_id == org).first()
    if not rep:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
    pdf_bytes = read_private_document(rep.storage_key)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{rep.audit_reference}.pdf"'},
    )
