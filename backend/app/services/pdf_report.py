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
    CorrectionTask,
    DiscrepancyFinding,
    Document,
    LCRecord,
    Organisation,
    Report,
    Transaction,
)
from app.services.storage import save_private_document

NAVY = colors.HexColor("#14283D")
MIDNIGHT = colors.HexColor("#203B56")
TEAL = colors.HexColor("#168C85")
MINT_BG = colors.HexColor("#E8F4F0")
BG_LIGHT = colors.HexColor("#F5F7F8")
BORDER = colors.HexColor("#DCE4E9")
TEXT_MAIN = colors.HexColor("#233244")
TEXT_MUTED = colors.HexColor("#738091")
CRIT_RED = colors.HexColor("#C84F55")
WARN_AMBER = colors.HexColor("#D69B36")
SUCCESS_GREEN = colors.HexColor("#31876B")


def generate_verification_pdf_report(db: Session, tx: Transaction, org: Organisation, user_id: str) -> Report:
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
        title=f"TradeCheck AI Verification Report - {tx.reference_code}",
    )

    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("TC_H1", parent=styles["Heading1"], fontSize=18, textColor=NAVY, spaceAfter=4)
    h2 = ParagraphStyle("TC_H2", parent=styles["Heading2"], fontSize=12, textColor=MIDNIGHT, spaceBefore=12, spaceAfter=6)
    body = ParagraphStyle("TC_Body", parent=styles["BodyText"], fontSize=9, leading=13, textColor=TEXT_MAIN)
    muted = ParagraphStyle("TC_Muted", parent=styles["BodyText"], fontSize=8, leading=11, textColor=TEXT_MUTED)
    small_bold = ParagraphStyle("TC_SB", parent=styles["BodyText"], fontSize=8.5, leading=12, textColor=NAVY)

    elements = []

    # Header banner
    header_data = [[
        Paragraph("<b>TRADECHECK AI</b><br/><font size='8' color='#DCE4E9'>Pre-Submission Trade Documentation & Compliance Verification Report</font>", ParagraphStyle("W", fontSize=14, textColor=colors.white, leading=17)),
        Paragraph(f"<b>Audit Reference:</b> {audit_ref}<br/><b>Generated:</b> {timestamp_str}<br/><b>Mode:</b> {'SYNTHETIC DEMO DATA' if tx.is_demo else 'Production Workspace'}", ParagraphStyle("WR", fontSize=8, textColor=colors.white, leading=11, alignment=2)),
    ]]
    ht = Table(header_data, colWidths=[108 * mm, 70 * mm])
    ht.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), NAVY),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 10),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
    ]))
    elements.append(ht)
    elements.append(Spacer(1, 10))

    # Transaction & Organisation Overview
    elements.append(Paragraph("1. Transaction & Organisation Metadata", h2))
    meta_rows = [
        ["Organisation", org.name, "Transaction Ref", tx.reference_code],
        ["Exporter / Seller", tx.seller_name, "Importer / Buyer", tx.buyer_name],
        ["Trade Corridor", f"{tx.origin_country} -> {tx.destination_country}", "Incoterms / Currency", f"{tx.incoterms or 'N/A'} / {tx.currency}"],
        ["Overall Status", tx.verification_status.upper(), "Risk Assessment", tx.risk_level],
        ["Verification Scope", "Cross-Doc, LC Consistency & India EXIM Reference Checks", "Documents Analysed", str(len(docs))],
    ]
    mt = Table(meta_rows, colWidths=[34 * mm, 55 * mm, 34 * mm, 55 * mm])
    mt.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), BG_LIGHT),
        ("BACKGROUND", (2, 0), (2, -1), BG_LIGHT),
        ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
        ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("TEXTCOLOR", (0, 0), (-1, -1), TEXT_MAIN),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    elements.append(mt)
    elements.append(Spacer(1, 8))

    # Documents Analysed
    elements.append(Paragraph("2. Documents Analysed", h2))
    doc_rows = [["Filename", "Document Category", "Pages", "Status", "SHA-256 (Prefix)"]]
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
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, BG_LIGHT]),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    elements.append(dt)
    elements.append(Spacer(1, 8))

    # Summary & Discrepancy Findings
    crit_count = sum(1 for f in findings if f.severity == "CRITICAL")
    high_count = sum(1 for f in findings if f.severity == "HIGH")
    elements.append(Paragraph("3. Executive Summary & Detailed Findings", h2))
    elements.append(Paragraph(
        f"TradeCheck AI evaluated <b>{len(docs)}</b> trade documents and identified <b>{len(findings)}</b> total findings "
        f"(<b>{crit_count}</b> Critical, <b>{high_count}</b> High). "
        "All flagged items require human review prior to bank presentation or customs filing.",
        body,
    ))
    elements.append(Spacer(1, 6))

    if findings:
        f_rows = [["Severity", "Field / Discrepancy", "Doc A Value", "Doc B Value", "Recommended Action & Evidence"]]
        for fn in findings:
            f_rows.append([
                fn.severity,
                Paragraph(f"<b>{xml_escape(fn.title or '')}</b><br/><font size='7' color='#738091'>{xml_escape(fn.rule_reference or '')}</font>", body),
                Paragraph(f"{xml_escape(fn.doc_a_name or 'Doc A')}: {xml_escape(fn.doc_a_value or 'N/A')}", muted),
                Paragraph(f"{xml_escape(fn.doc_b_name or 'Doc B')}: {xml_escape(fn.doc_b_value or 'N/A')}", muted),
                Paragraph(f"{xml_escape(fn.recommended_action or '')}<br/><font size='7' color='#738091'>Evidence: {xml_escape(fn.evidence_location or 'N/A')}</font>", muted),
            ])
        ft = Table(f_rows, colWidths=[20 * mm, 44 * mm, 32 * mm, 32 * mm, 50 * mm], repeatRows=1)
        ft.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), NAVY),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 7.5),
            ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, BG_LIGHT]),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ]))
        elements.append(ft)
    else:
        elements.append(Paragraph("No cross-document mismatches were flagged in the current document snapshot.", body))

    elements.append(Spacer(1, 8))

    # India EXIM & LC References
    elements.append(Paragraph("4. Applicable Regulatory & LC Reference Checks", h2))
    if exim_checks:
        ex_rows = [["Rule Code", "Authority", "Status", "Explanation & Reference"]]
        for c in exim_checks:
            ex_rows.append([
                c.rule_code,
                c.authority,
                c.status.upper(),
                Paragraph(f"{xml_escape(c.explanation or '')}<br/><font size='7' color='#738091'>Source: {xml_escape(c.source_reference or '')} (Verified {xml_escape(str(c.last_verified_date or ''))})</font>", muted),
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
    if lc_rec:
        elements.append(Spacer(1, 6))
        elements.append(Paragraph(f"<b>LC Consistency Summary ({xml_escape(lc_rec.lc_number or 'LC')}):</b> {xml_escape(lc_rec.rule_standard_note or '')}", muted))

    # Human Review & Disclaimer
    elements.append(Spacer(1, 10))
    elements.append(Paragraph("5. Human Review Requirements & Limitations Disclaimer", h2))
    open_tasks = sum(1 for t in tasks if t.status != "resolved")
    elements.append(Paragraph(
        f"<b>Human Review Status:</b> {open_tasks} open correction task(s) await human verification. "
        "TradeCheck AI never modifies official trade documents automatically.<br/><br/>"
        "<b>Important Notice:</b> This document is an internal pre-submission verification and discrepancy analysis report generated by TradeCheck AI. "
        "It is <b>NOT</b> a bank approval certificate, Letter of Credit negotiation guarantee, or government/customs compliance certificate. "
        "Final legal, banking, and customs determinations remain the responsibility of authorised trade professionals, licensed customs brokers, and issuing/negotiating banks.",
        muted,
    ))

    doc.build(elements)
    pdf_bytes = buf.getvalue()

    report_id = str(uuid.uuid4())
    storage_key = save_private_document(
        org.id,
        tx.id,
        report_id,
        f"TradeCheck_Report_{tx.reference_code}_{audit_ref}.pdf",
        pdf_bytes,
    )

    rep = Report(
        id=report_id,
        organisation_id=org.id,
        transaction_id=tx.id,
        audit_reference=audit_ref,
        report_type="verification_report",
        storage_key=storage_key,
        overall_status=tx.verification_status,
        summary_payload={
            "documents_count": len(docs),
            "findings_count": len(findings),
            "critical_count": crit_count,
            "high_count": high_count,
            "open_tasks": open_tasks,
        },
        is_demo=tx.is_demo,
        created_by=user_id,
    )
    db.add(rep)
    db.commit()
    db.refresh(rep)
    return rep
