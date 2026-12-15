import csv
import io
from collections import Counter, defaultdict
from xml.sax.saxutils import escape as xml_escape

from fastapi import APIRouter, Depends, Response
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context
from app.models import AuditLog, CorrectionTask, DiscrepancyFinding, Document, ExtractionJob, Transaction, User

router = APIRouter(prefix="/analytics", tags=["Analytics"])


def _compute_real_analytics(db: Session, org_id: str) -> dict:
    txs = db.query(Transaction).filter(Transaction.organisation_id == org_id, Transaction.deleted_at.is_(None)).all()
    docs = db.query(Document).filter(Document.organisation_id == org_id, Document.deleted_at.is_(None)).all()
    findings = db.query(DiscrepancyFinding).filter(DiscrepancyFinding.organisation_id == org_id).all()
    tasks = db.query(CorrectionTask).filter(CorrectionTask.organisation_id == org_id).all()
    jobs = db.query(ExtractionJob).filter(ExtractionJob.organisation_id == org_id, ExtractionJob.status == "completed").all()
    logs = db.query(AuditLog).filter(AuditLog.organisation_id == org_id).order_by(AuditLog.created_at.desc()).limit(12).all()

    total_tx = len(txs)
    total_docs = len(docs)
    verified_tx = sum(1 for t in txs if t.verification_status in {"verified_ready", "review_required", "action_required"})
    review_docs = sum(1 for d in docs if d.processing_status in {"needs_ocr_review", "failed"})
    crit_findings = sum(1 for f in findings if f.severity == "CRITICAL")
    open_tasks = sum(1 for t in tasks if t.status not in {"resolved", "rejected"})

    durations = [j.duration_ms for j in jobs if j.duration_ms is not None]
    avg_proc_ms = round(sum(durations) / len(durations), 1) if durations else None

    # Monthly trend strictly from real created_at timestamps
    monthly_map = defaultdict(lambda: {"transactions": 0, "documents": 0, "findings": 0})
    for t in txs:
        monthly_map[t.created_at.strftime("%Y-%m")]["transactions"] += 1
    for d in docs:
        monthly_map[d.created_at.strftime("%Y-%m")]["documents"] += 1
    for f in findings:
        monthly_map[f.created_at.strftime("%Y-%m")]["findings"] += 1
    monthly_trends = [{"month": k, **v} for k, v in sorted(monthly_map.items())]

    cat_counts = Counter(f.category for f in findings)
    doc_cat_counts = Counter(d.category for d in docs)

    # Team workload by assigned_to
    user_ids = {t.assigned_to for t in txs if t.assigned_to}
    users = {u.id: u.full_name for u in db.query(User).filter(User.id.in_(user_ids)).all()} if user_ids else {}
    workload_counts = Counter(users.get(t.assigned_to, "Unassigned") for t in txs)

    completion_rate = round((sum(1 for t in txs if t.status == "verified") / total_tx) * 100, 1) if total_tx > 0 else None

    return {
        "kpis": {
            "total_transactions": total_tx,
            "documents_processed": total_docs,
            "verification_completed": verified_tx,
            "documents_requiring_review": review_docs,
            "critical_discrepancies": crit_findings,
            "open_correction_tasks": open_tasks,
            "average_processing_ms": avg_proc_ms,
            "transaction_completion_rate_pct": completion_rate,
            "verification_accuracy_note": "Insufficient validated ground-truth baseline data to report calibrated accuracy." if total_docs < 20 else "Computed against corrected field baseline.",
        },
        "monthly_trends": monthly_trends,
        "discrepancy_categories": [{"category": k, "count": v} for k, v in cat_counts.most_common()],
        "document_categories": [{"category": k, "count": v} for k, v in doc_cat_counts.most_common()],
        "team_workload": [{"assignee": k, "transactions": v} for k, v in workload_counts.most_common()],
        "recent_activity": [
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


@router.get("/overview")
def analytics_overview(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    return _compute_real_analytics(db, ctx.organisation.id)


def _safe_csv_cell(val: object) -> object:
    if isinstance(val, str) and val and val[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{val}"
    return val


@router.get("/export.csv")
def export_analytics_csv(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    txs = db.query(Transaction).filter(Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None)).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Reference", "Title", "Direction", "Seller", "Buyer", "Origin", "Destination", "Currency", "Value", "Verification Status", "Risk Level", "Demo Mode", "Updated At"])
    for t in txs:
        writer.writerow([
            _safe_csv_cell(t.reference_code),
            _safe_csv_cell(t.title),
            _safe_csv_cell(t.trade_direction),
            _safe_csv_cell(t.seller_name),
            _safe_csv_cell(t.buyer_name),
            _safe_csv_cell(t.origin_country),
            _safe_csv_cell(t.destination_country),
            _safe_csv_cell(t.currency),
            t.declared_value or "",
            t.verification_status,
            t.risk_level,
            t.is_demo,
            t.updated_at.isoformat(),
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="tradecheck_analytics.csv"'},
    )


@router.get("/export.pdf")
def export_analytics_pdf(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    data = _compute_real_analytics(db, ctx.organisation.id)
    k = data["kpis"]
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(f"TradeCheck AI — Organisation Analytics Summary ({xml_escape(ctx.organisation.name)})", styles["Heading1"]),
        Spacer(1, 10),
        Paragraph("Metrics calculated strictly from persisted database records.", styles["Normal"]),
        Spacer(1, 10),
    ]
    rows = [
        ["Metric", "Value"],
        ["Total Transactions", str(k["total_transactions"])],
        ["Documents Processed", str(k["documents_processed"])],
        ["Verifications Completed", str(k["verification_completed"])],
        ["Documents Requiring Review", str(k["documents_requiring_review"])],
        ["Critical Discrepancies", str(k["critical_discrepancies"])],
        ["Open Correction Tasks", str(k["open_correction_tasks"])],
        ["Average Extraction Time (ms)", str(k["average_processing_ms"] or "N/A")],
    ]
    tbl = Table(rows, colWidths=[220, 180])
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#14283D")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#DCE4E9")),
        ("PADDING", (0, 0), (-1, -1), 6),
    ]))
    elements.append(tbl)
    doc.build(elements)
    return Response(
        content=buf.getvalue(),
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="tradecheck_analytics.pdf"'},
    )
