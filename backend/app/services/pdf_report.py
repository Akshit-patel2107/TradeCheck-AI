import io
import uuid
from datetime import datetime, timezone
from typing import List
from xml.sax.saxutils import escape as xml_escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.models import (
    ComplianceCheck,
    CorrectionDraft,
    CorrectionTask,
    DiscrepancyFinding,
    Document,
    LCAmendmentDraft,
    LCRecord,
    Organisation,
    Report,
    ShipmentDeadline,
    Transaction,
)
from app.services.risk_engine import compute_trade_risk_score
from app.services.storage import save_private_document

NAVY = colors.HexColor("#14283D")
MIDNIGHT = colors.HexColor("#203B56")
TEAL = colors.HexColor("#168C85")
MINT_BG = colors.HexColor("#E8F4F0")
BG_LIGHT = colors.HexColor("#F5F7F8")
BORDER = colors.HexColor("#DCE4E9")
TEXT_MAIN = colors.HexColor("#233244")
TEXT_MUTED = colors.HexColor("#738091")
WARN_AMBER_BG = colors.HexColor("#FFF6E5")

REPORT_TITLES = {
    "lc_feasibility": "LC Feasibility Analysis Report",
    "pre_shipment_risk": "Pre-Shipment Risk Assessment Report",
    "verification_report": "Document Verification Summary Report",
    "discrepancy_report": "Discrepancy Detailed Audit Report",
    "shipment_readiness": "Shipment Readiness Sign-off Report",
    "final_review": "Comprehensive TradeCheck Final Review Pack",
    "corrected_draft": "INTERNAL CORRECTED DRAFT & CORRECTION SCHEDULE",
}


def generate_verification_pdf_report(
    db: Session,
    tx: Transaction,
    org: Organisation,
    user_id: str,
    report_type: str = "verification_report",
) -> Report:
    rtype = report_type if report_type in REPORT_TITLES else "verification_report"
    report_title = REPORT_TITLES[rtype]

    docs: List[Document] = (
        db.query(Document)
        .filter(Document.transaction_id == tx.id, Document.deleted_at.is_(None))
        .all()
    )
    findings: List[DiscrepancyFinding] = (
        db.query(DiscrepancyFinding)
        .filter(DiscrepancyFinding.transaction_id == tx.id)
        .order_by(DiscrepancyFinding.created_at.asc())
        .all()
    )
    tasks: List[CorrectionTask] = (
        db.query(CorrectionTask)
        .filter(CorrectionTask.transaction_id == tx.id)
        .all()
    )
    exim_checks: List[ComplianceCheck] = (
        db.query(ComplianceCheck)
        .filter(ComplianceCheck.transaction_id == tx.id)
        .all()
    )
    lc_rec = db.query(LCRecord).filter(LCRecord.transaction_id == tx.id).first()
    amendments: List[LCAmendmentDraft] = (
        db.query(LCAmendmentDraft)
        .filter(LCAmendmentDraft.transaction_id == tx.id)
        .order_by(LCAmendmentDraft.created_at.desc())
        .all()
    )
    deadlines: List[ShipmentDeadline] = (
        db.query(ShipmentDeadline)
        .filter(ShipmentDeadline.transaction_id == tx.id)
        .order_by(ShipmentDeadline.due_date.asc())
        .all()
    )
    correction_drafts: List[CorrectionDraft] = (
        db.query(CorrectionDraft)
        .filter(CorrectionDraft.transaction_id == tx.id)
        .order_by(CorrectionDraft.created_at.asc())
        .all()
    )
    risk_score = compute_trade_risk_score(db, tx)

    audit_ref = f"TCA-RPT-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    timestamp_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=f"TradeCheck AI {report_title} - {tx.reference_code}",
    )

    styles = getSampleStyleSheet()
    h2 = ParagraphStyle("TC_H2", parent=styles["Heading2"], fontSize=11.5, textColor=MIDNIGHT, spaceBefore=10, spaceAfter=5)
    body = ParagraphStyle("TC_Body", parent=styles["BodyText"], fontSize=8.8, leading=12.5, textColor=TEXT_MAIN)
    muted = ParagraphStyle("TC_Muted", parent=styles["BodyText"], fontSize=7.8, leading=11, textColor=TEXT_MUTED)

    elements = []

    # Header banner
    header_data = [[
        Paragraph(
            f"<b>TRADECHECK AI</b><br/><font size='9' color='#FFFFFF'>{xml_escape(report_title)}</font><br/>"
            f"<font size='7.5' color='#DCE4E9'>Pre-Submission Trade Documentation & Compliance Intelligence</font>",
            ParagraphStyle("W", fontSize=13, textColor=colors.white, leading=16),
        ),
        Paragraph(
            f"<b>Audit Reference:</b> {audit_ref}<br/><b>Generated:</b> {timestamp_str}<br/>"
            f"<b>Risk Score:</b> {risk_score['overall_score']}/100 ({risk_score['overall_level']})<br/>"
            f"<b>Mode:</b> {'SYNTHETIC DEMO' if tx.is_demo else 'Production Workspace'}",
            ParagraphStyle("WR", fontSize=7.8, textColor=colors.white, leading=11, alignment=2),
        ),
    ]]
    ht = Table(header_data, colWidths=[106 * mm, 72 * mm])
    ht.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), NAVY),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 10),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
    ]))
    elements.append(ht)
    elements.append(Spacer(1, 8))

    if rtype == "corrected_draft":
        draft_banner = Table(
            [[Paragraph(
                "<b>CLEARLY LABELLED INTERNAL CORRECTED DRAFT — NOT AN OFFICIAL SUBMITTED TRADE DOCUMENT.</b> "
                "This sheet captures user-reviewed suggested corrections before external re-issuance of official supplier, carrier, or bank documents.",
                body,
            )]],
            colWidths=[178 * mm],
        )
        draft_banner.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), WARN_AMBER_BG),
            ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#D69B36")),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ]))
        elements.append(draft_banner)
        elements.append(Spacer(1, 8))

    # 1. Transaction & Scope
    elements.append(Paragraph("1. Transaction Scope & Risk Classification", h2))
    meta_rows = [
        ["Organisation", org.name, "Transaction Ref", tx.reference_code],
        ["Exporter / Seller", tx.seller_name, "Importer / Buyer", tx.buyer_name],
        ["Corridor", f"{tx.origin_country} -> {tx.destination_country}", "Incoterms / Value", f"{tx.incoterms or 'N/A'} / {tx.currency} {tx.declared_value or 'TBD'}"],
        ["Verification Status", tx.verification_status.upper(), "Composite Risk Score", f"{risk_score['overall_score']}/100 ({risk_score['overall_level']})"],
        ["LC Feasibility Risk", f"{risk_score['dimensions']['lc_feasibility_risk']['score']}/100 ({risk_score['dimensions']['lc_feasibility_risk']['level']})", "Doc Discrepancy Risk", f"{risk_score['dimensions']['documentation_discrepancy_risk']['score']}/100"],
    ]
    mt = Table(meta_rows, colWidths=[36 * mm, 53 * mm, 36 * mm, 53 * mm])
    mt.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), BG_LIGHT),
        ("BACKGROUND", (2, 0), (2, -1), BG_LIGHT),
        ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
        ("FONTSIZE", (0, 0), (-1, -1), 7.8),
        ("TEXTCOLOR", (0, 0), (-1, -1), TEXT_MAIN),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    elements.append(mt)
    elements.append(Spacer(1, 8))

    # 2. Documents Evaluated
    elements.append(Paragraph("2. Evaluated Documents & Integrity Hashes", h2))
    if docs:
        doc_rows = [["Filename", "Category", "Pages", "Status", "SHA-256 (Prefix)"]]
        for d in docs:
            doc_rows.append([
                Paragraph(xml_escape(d.filename or ""), muted),
                d.category,
                str(d.page_count),
                d.processing_status,
                d.sha256_hash[:14] + "...",
            ])
        dt = Table(doc_rows, colWidths=[56 * mm, 46 * mm, 16 * mm, 28 * mm, 32 * mm])
        dt.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), MIDNIGHT),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 7.8),
            ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, BG_LIGHT]),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        elements.append(dt)
    else:
        elements.append(Paragraph("No documents uploaded in this transaction yet.", muted))
    elements.append(Spacer(1, 8))

    # 3. LC Feasibility & Amendment Intelligence (especially for lc_feasibility, pre_shipment_risk, shipment_readiness, final_review)
    if rtype in {"lc_feasibility", "pre_shipment_risk", "shipment_readiness", "final_review", "verification_report"} and lc_rec:
        elements.append(Paragraph("3. Letter of Credit Terms & Pre-Shipment Feasibility Risks", h2))
        elements.append(Paragraph(
            f"<b>LC {xml_escape(lc_rec.lc_number or 'N/A')}</b> · Issuing Bank: {xml_escape(lc_rec.issuing_bank or 'N/A')} · "
            f"Advising Bank: {xml_escape(lc_rec.advising_bank or 'N/A')} · Latest Shipment: {xml_escape(lc_rec.latest_shipment_date or 'N/A')} · "
            f"Expiry: {xml_escape(lc_rec.expiry_date or 'N/A')} ({xml_escape(lc_rec.expiry_place or 'N/A')})",
            body,
        ))
        feas = lc_rec.feasibility_findings or []
        if feas:
            f_tbl = [["Severity", "Pre-Shipment Feasibility Issue", "Clause & Recommended Action"]]
            for item in feas:
                f_tbl.append([
                    str(item.get("severity", "MEDIUM")),
                    Paragraph(f"<b>{xml_escape(str(item.get('issue_title', '')))}</b><br/><font size='7' color='#738091'>{xml_escape(str(item.get('reason', '')))}</font>", muted),
                    Paragraph(f"Clause: {xml_escape(str(item.get('original_clause', '')))}<br/>Action: {xml_escape(str(item.get('recommended_action', '')))}", muted),
                ])
            ftb = Table(f_tbl, colWidths=[22 * mm, 74 * mm, 82 * mm], repeatRows=1)
            ftb.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), TEAL),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTSIZE", (0, 0), (-1, -1), 7.5),
                ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, BG_LIGHT]),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]))
            elements.append(Spacer(1, 4))
            elements.append(ftb)
        if amendments:
            elements.append(Spacer(1, 5))
            elements.append(Paragraph(f"<b>Saved LC Amendment Drafts ({len(amendments)}):</b>", body))
            for am in amendments[:6]:
                elements.append(Paragraph(
                    f"- [{xml_escape(am.status.upper())}] <b>{xml_escape(am.title)}</b>: {xml_escape(am.proposed_wording)}",
                    muted,
                ))
        elements.append(Spacer(1, 8))

    # 4. Discrepancy Findings (skip only if purely corrected_draft and empty)
    crit_count = sum(1 for f in findings if f.severity == "CRITICAL")
    high_count = sum(1 for f in findings if f.severity == "HIGH")
    if rtype != "corrected_draft":
        elements.append(Paragraph("4. Cross-Document Discrepancy Findings & Rule Citations", h2))
        elements.append(Paragraph(
            f"Evaluated <b>{len(docs)}</b> documents and flagged <b>{len(findings)}</b> findings (<b>{crit_count}</b> Critical, <b>{high_count}</b> High).",
            body,
        ))
        elements.append(Spacer(1, 4))
        if findings:
            f_rows = [["Code / Sev", "Discrepancy", "Doc A Value", "Doc B Value", "Recommended Action & Evidence"]]
            for fn in findings:
                f_rows.append([
                    f"{fn.discrepancy_code or 'DISC'}\n{fn.severity}",
                    Paragraph(f"<b>{xml_escape(fn.title or '')}</b><br/><font size='7' color='#738091'>{xml_escape(fn.rule_reference or '')}</font>", body),
                    Paragraph(f"{xml_escape(fn.doc_a_name or 'Doc A')}: {xml_escape(fn.doc_a_value or 'N/A')}", muted),
                    Paragraph(f"{xml_escape(fn.doc_b_name or 'Doc B')}: {xml_escape(fn.doc_b_value or 'N/A')}", muted),
                    Paragraph(f"{xml_escape(fn.recommended_action or '')}<br/><font size='7' color='#738091'>Evidence: {xml_escape(fn.evidence_location or 'N/A')}</font>", muted),
                ])
            ft = Table(f_rows, colWidths=[22 * mm, 44 * mm, 31 * mm, 31 * mm, 50 * mm], repeatRows=1)
            ft.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), NAVY),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTSIZE", (0, 0), (-1, -1), 7.3),
                ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, BG_LIGHT]),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]))
            elements.append(ft)
        else:
            elements.append(Paragraph("No cross-document mismatches were flagged in the current snapshot.", body))
        elements.append(Spacer(1, 8))

    # 5. Correction Drafts / Deadlines / EXIM Compliance
    if rtype in {"corrected_draft", "final_review", "shipment_readiness"} and correction_drafts:
        elements.append(Paragraph("5. Document Correction Workspace Schedule (Draft)", h2))
        c_rows = [["Field", "Original Value", "Expected Value", "Suggested / Approved Correction", "Status"]]
        for cd in correction_drafts:
            c_rows.append([
                Paragraph(xml_escape(cd.field_label), muted),
                Paragraph(xml_escape(cd.original_value or "N/A"), muted),
                Paragraph(xml_escape(cd.expected_value or "N/A"), muted),
                Paragraph(xml_escape(cd.edited_value or cd.suggested_value), body),
                cd.status.upper(),
            ])
        ct = Table(c_rows, colWidths=[30 * mm, 34 * mm, 34 * mm, 58 * mm, 22 * mm], repeatRows=1)
        ct.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), MIDNIGHT),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 7.4),
            ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, BG_LIGHT]),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        elements.append(ct)
        elements.append(Spacer(1, 8))

    if rtype in {"pre_shipment_risk", "shipment_readiness", "final_review"} and deadlines:
        elements.append(Paragraph("Shipment & LC Deadline Schedule", h2))
        dl_rows = [["Type", "Milestone", "Due Date", "Status", "Confirmation"]]
        for dl in deadlines:
            dl_rows.append([
                dl.deadline_type,
                Paragraph(xml_escape(dl.title), muted),
                dl.due_date,
                dl.status.upper(),
                "Confirm Needed" if dl.requires_confirmation and not dl.confirmed_at else ("Confirmed" if dl.confirmed_at else "Auto"),
            ])
        dlt = Table(dl_rows, colWidths=[28 * mm, 66 * mm, 26 * mm, 26 * mm, 32 * mm], repeatRows=1)
        dlt.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), TEAL),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 7.4),
            ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        elements.append(dlt)
        elements.append(Spacer(1, 8))

    if exim_checks and rtype != "corrected_draft":
        elements.append(Paragraph("India EXIM Regulatory Reference Checks", h2))
        ex_rows = [["Rule Code", "Authority", "Status", "Explanation & Source"]]
        for c in exim_checks:
            ex_rows.append([
                c.rule_code,
                c.authority,
                c.status.upper(),
                Paragraph(
                    f"{xml_escape(c.explanation or '')}<br/><font size='7' color='#738091'>Source: {xml_escape(c.source_reference or '')} (Verified {xml_escape(str(c.last_verified_date or ''))})</font>",
                    muted,
                ),
            ])
        et = Table(ex_rows, colWidths=[30 * mm, 36 * mm, 22 * mm, 90 * mm], repeatRows=1)
        et.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), TEAL),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 7.5),
            ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        elements.append(et)

    elements.append(Spacer(1, 10))
    elements.append(Paragraph("Human Review Requirements & Limitations Disclaimer", h2))
    open_tasks = sum(1 for t in tasks if t.status != "resolved")
    elements.append(Paragraph(
        f"<b>Human Review Status:</b> {open_tasks} open correction task(s) remain under human review. "
        "TradeCheck AI never silently modifies official trade documents.<br/><br/>"
        "<b>Important Notice:</b> This output is a pre-submission analysis report generated by TradeCheck AI. "
        "It is <b>NOT</b> an official bank negotiation approval, ICC certification, or customs clearance certificate. "
        "Final determination remains with licensed customs brokers, authorised trade specialists, and issuing/negotiating banks.",
        muted,
    ))

    doc.build(elements)
    pdf_bytes = buf.getvalue()

    report_id = str(uuid.uuid4())
    storage_key = save_private_document(
        org.id,
        tx.id,
        report_id,
        f"TradeCheck_{rtype}_{tx.reference_code}_{audit_ref}.pdf",
        pdf_bytes,
    )

    rep = Report(
        id=report_id,
        organisation_id=org.id,
        transaction_id=tx.id,
        audit_reference=audit_ref,
        report_type=rtype,
        storage_key=storage_key,
        overall_status=tx.verification_status,
        summary_payload={
            "report_type": rtype,
            "report_title": report_title,
            "documents_count": len(docs),
            "findings_count": len(findings),
            "critical_count": crit_count,
            "high_count": high_count,
            "open_tasks": open_tasks,
            "overall_risk_score": risk_score["overall_score"],
        },
        is_demo=tx.is_demo,
        created_by=user_id,
    )
    db.add(rep)
    db.flush()
    return rep
