import json
import logging
from typing import Dict, Optional, Tuple

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import DiscrepancyFinding, LCRecord, Organisation, Transaction

logger = logging.getLogger("tradecheck.communications")
settings = get_settings()

RECIPIENT_ROLES = {
    "buyer": "Buyer / Importer",
    "supplier": "Supplier / Manufacturer",
    "cha": "CHA (Customs House Agent)",
    "freight_forwarder": "Freight Forwarder",
    "shipping_agent": "Shipping Line / Carrier Agent",
    "inspection_agency": "Pre-Shipment Inspection Agency",
}

TEMPLATE_TYPES = {
    "lc_amendment_request": "LC Amendment Request",
    "discrepancy_clarification": "Document Discrepancy Clarification",
    "revised_invoice_request": "Revised Commercial Invoice Request",
    "bl_draft_correction": "Draft Bill of Lading Correction Request",
    "supplier_packing_list_fix": "Supplier Packing List Alignment Request",
    "cha_customs_brief": "CHA / Customs Pre-Clearance Brief",
    "inspection_certificate_request": "Inspection / Certificate Issuance Request",
}


def generate_trade_message(
    db: Session,
    org: Organisation,
    tx: Optional[Transaction],
    *,
    template_type: str,
    recipient_role: str,
    recipient_name: Optional[str],
    tone: str = "formal",
    language: str = "en",
    custom_context: Optional[str] = None,
) -> Dict[str, str]:
    """
    Upgrade 6: Trade Communication Centre.
    Generates grounded operational messages & optional multilingual translation (EN / HI / GU).
    WhatsApp actions are always generated as manual copy text unless a genuine external gateway exists.
    """
    ref = tx.reference_code if tx else "General Trade Inquiry"
    buyer = tx.buyer_name if tx else "Buyer"
    seller = tx.seller_name if tx else org.name
    route = f"{tx.port_of_loading or tx.origin_country} -> {tx.port_of_discharge or tx.destination_country}" if tx else "International Corridor"

    findings = (
        db.query(DiscrepancyFinding)
        .filter(DiscrepancyFinding.transaction_id == tx.id)
        .order_by(DiscrepancyFinding.created_at.asc())
        .limit(5)
        .all()
        if tx
        else []
    )
    lc_rec = db.query(LCRecord).filter(LCRecord.transaction_id == tx.id).first() if tx else None

    findings_lines = "\n".join(
        f"- [{f.severity}] {f.title}: {f.doc_a_name or 'Doc A'} ({f.doc_a_value or 'N/A'}) vs {f.doc_b_name or 'Doc B'} ({f.doc_b_value or 'N/A'}) — Action: {f.recommended_action}"
        for f in findings
    ) or "- No pending findings logged; confirming pre-submission alignment."

    salutation = f"Dear {recipient_name or RECIPIENT_ROLES.get(recipient_role, 'Partner')} Team,"
    if tone == "friendly":
        salutation = f"Hi {recipient_name or RECIPIENT_ROLES.get(recipient_role, 'Team')},"

    closing = (
        f"Best regards,\n{seller}\n({org.name})"
        if tone == "friendly"
        else f"Yours faithfully,\nExport Documentation & Compliance Team\n{org.name}"
    )

    if template_type == "lc_amendment_request":
        lc_no = lc_rec.lc_number if lc_rec and lc_rec.lc_number else "TBD"
        subject = f"Urgent: LC {lc_no} Amendment Request — Shipment {ref}"
        body = (
            f"{salutation}\n\n"
            f"We are preparing shipment {ref} ({route}) under Letter of Credit {lc_no} (Issuing Bank: {lc_rec.issuing_bank if lc_rec and lc_rec.issuing_bank else 'TBD'}).\n"
            f"During pre-shipment compliance checks, we observed the following points requiring an LC amendment before presentation:\n\n"
            f"{findings_lines}\n"
            f"{f'Additional Note: {custom_context}' if custom_context else ''}\n\n"
            f"Kindly arrange SWIFT MT707 amendment confirmation at the earliest so cargo dispatch and bank presentation proceed smoothly.\n\n{closing}"
        ).strip()
    elif template_type == "bl_draft_correction":
        subject = f"Draft B/L Correction Request — Ref {ref} ({route})"
        body = (
            f"{salutation}\n\n"
            f"Please hold final Bill of Lading issuance for shipment {ref} ({route}) and apply the following mandatory corrections to align with LC/Invoice records:\n\n"
            f"{findings_lines}\n"
            f"{f'Specific Correction Instruction: {custom_context}' if custom_context else ''}\n\n"
            f"Kindly share the revised B/L draft for final approval prior to master signing.\n\n{closing}"
        ).strip()
    elif template_type == "cha_customs_brief":
        subject = f"CHA Customs Filing & ICEGATE Alignment Brief — {ref}"
        body = (
            f"{salutation}\n\n"
            f"Please find shipment summary for {ref} ({route}, Incoterms: {tx.incoterms if tx and tx.incoterms else 'As agreed'}, Value: {tx.currency if tx else 'USD'} {tx.declared_value if tx and tx.declared_value else 'TBD'}):\n"
            f"Please verify ITC-HS codes, IEC ({org.iec_code or 'See Invoice'}), and Shipping Bill values against the items below prior to Let Export Order (LEO):\n\n"
            f"{findings_lines}\n"
            f"{f'Instructions: {custom_context}' if custom_context else ''}\n\n{closing}"
        ).strip()
    elif template_type == "supplier_packing_list_fix":
        subject = f"Packing List / Weight & Carton Reconciliation Needed — {ref}"
        body = (
            f"{salutation}\n\n"
            f"For export consignment {ref}, our pre-shipment check noted packaging/quantity alignment items requiring an updated Packing List before dispatch:\n\n"
            f"{findings_lines}\n"
            f"{f'Details: {custom_context}' if custom_context else ''}\n\n"
            f"Please share the signed revised Packing List PDF today.\n\n{closing}"
        ).strip()
    elif template_type == "inspection_certificate_request":
        certs = ", ".join(lc_rec.required_certificates or []) if lc_rec and lc_rec.required_certificates else "Pre-Shipment / Quality Certificate"
        subject = f"Certificate & Pre-Shipment Inspection Scheduling — {ref}"
        body = (
            f"{salutation}\n\n"
            f"We request priority scheduling for ({certs}) covering consignment {ref} ({route}).\n"
            f"Important compliance points to reflect accurately on the certificate:\n\n"
            f"{findings_lines}\n"
            f"{f'Notes: {custom_context}' if custom_context else ''}\n\n{closing}"
        ).strip()
    else:
        subject = f"{TEMPLATE_TYPES.get(template_type, 'Trade Documentation Update')} — {ref}"
        body = (
            f"{salutation}\n\n"
            f"Regarding international shipment {ref} ({buyer} / {seller}, Corridor: {route}):\n\n"
            f"{findings_lines}\n"
            f"{f'Additional Context: {custom_context}' if custom_context else ''}\n\n"
            f"Please confirm action taken or send revised documentation for verification.\n\n{closing}"
        ).strip()

    # Optional Gemini polish + target language translation (EN / HI / GU)
    translated_subject = None
    translated_body = None
    lang_code = (language or "en").lower()

    if settings.AI_DEFAULT_PROVIDER == "gemini" and settings.GEMINI_API_KEY and (lang_code in {"hi", "gu"} or custom_context):
        try:
            lang_label = {"hi": "Hindi (Devanagari, natural Indian business tone)", "gu": "Gujarati (Gujarati script, natural business tone)"}.get(lang_code, "Professional English")
            prompt = (
                "You are a trade operations communications specialist. Return ONLY JSON with keys: subject, body, translated_subject, translated_body. "
                "Keep all numbers, dates, LC numbers, ports, and reference codes 100% verbatim. Never invent facts.\n"
                f"Target translation language: {lang_label} (if English, repeat polished English in translated_* or leave identical).\n"
                f"Draft Subject: {subject}\nDraft Body:\n{body}"
            )
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent"
            resp = httpx.post(
                url,
                headers={"x-goog-api-key": settings.GEMINI_API_KEY},
                json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}},
                timeout=12.0,
            )
            if resp.status_code == 200:
                parsed = json.loads(resp.json()["candidates"][0]["content"]["parts"][0]["text"])
                subject = str(parsed.get("subject") or subject)
                body = str(parsed.get("body") or body)
                if lang_code in {"hi", "gu"}:
                    translated_subject = str(parsed.get("translated_subject") or "").strip() or None
                    translated_body = str(parsed.get("translated_body") or "").strip() or None
        except Exception as exc:
            logger.warning("Gemini communication translation fallback: %s", type(exc).__name__)

    return {
        "subject": subject,
        "body": body,
        "translated_subject": translated_subject or "",
        "translated_body": translated_body or "",
        "channel_note": "Manual send / copy ready. WhatsApp sharing is copy-only unless an authorized WhatsApp Business API gateway is connected.",
    }
