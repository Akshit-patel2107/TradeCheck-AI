import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import sanitize_prompt_fragment
from app.models import Document, DocumentPage, ExtractedField, LCAmendmentDraft, LCRecord, Transaction

logger = logging.getLogger("tradecheck.lc_engine")
settings = get_settings()


def _active_val(fields_by_key: Dict[str, ExtractedField], key: str) -> Optional[str]:
    f = fields_by_key.get(key)
    if not f:
        return None
    return f.corrected_value or f.original_value


def _parse_date(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d %b %Y", "%d %B %Y", "%y%m%d"):
        try:
            return datetime.strptime(val.strip(), fmt)
        except ValueError:
            continue
    return None


_CURRENCY_ALIASES = {
    "₹": "INR", "rs": "INR", "rs.": "INR", "inr": "INR",
    "$": "USD", "us$": "USD", "usd": "USD",
    "€": "EUR", "eur": "EUR",
    "£": "GBP", "gbp": "GBP",
}


def _norm_currency(val: Optional[str]) -> Optional[str]:
    if not val:
        return None
    cleaned = val.strip().lower()
    return _CURRENCY_ALIASES.get(cleaned, val.strip().upper())


def _ports_match(port_a: str, port_b: str) -> bool:
    generic = {"port", "of", "the", "terminal", "sea", "air"}
    ta = {t for t in re.sub(r"[^a-z0-9\s]", " ", port_a.lower()).split() if len(t) > 1 and t not in generic}
    tb = {t for t in re.sub(r"[^a-z0-9\s]", " ", port_b.lower()).split() if len(t) > 1 and t not in generic}
    if not ta or not tb:
        return port_a.strip().lower() == port_b.strip().lower()
    return bool(ta & tb)


def _parse_num(val: Optional[str]) -> Optional[float]:
    if not val:
        return None
    cleaned = re.sub(r"[^\d.]", "", val.replace(",", ""))
    try:
        return float(cleaned) if cleaned else None
    except ValueError:
        return None


def _extract_regex(pattern: str, text: str) -> Optional[str]:
    m = re.search(pattern, text, re.I)
    if not m:
        return None
    val = m.group(1).strip(" :-•\n\t")
    return val or None


def compute_lc_feasibility_findings(
    lc_rec: LCRecord,
    tx: Transaction,
    docs: List[Document],
    bl_fields: Dict[str, ExtractedField],
) -> List[Dict[str, Any]]:
    """
    Pre-Shipment Feasibility Analysis (Upgrade 1.2).
    Distinguishes operational pre-shipment risks ('pre_shipment_feasibility')
    from post-facto actual document discrepancies.
    """
    findings: List[Dict[str, Any]] = []
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    ship_dt = _parse_date(lc_rec.latest_shipment_date)
    exp_dt = _parse_date(lc_rec.expiry_date)
    bl_ship_dt = _parse_date(_active_val(bl_fields, "shipment_date"))

    # 1. Presentation window feasibility
    pres_days = lc_rec.presentation_period_days
    if pres_days is not None and pres_days <= 10:
        findings.append({
            "id": "FEAS-PRES-WINDOW",
            "risk_kind": "pre_shipment_feasibility",
            "issue_title": f"Compressed Presentation Period ({pres_days} days)",
            "severity": "HIGH" if pres_days <= 7 else "MEDIUM",
            "original_clause": f"Presentation Period: {pres_days} days after shipment date",
            "reason": f"Only {pres_days} calendar days are allowed after B/L date to assemble certificates, courier to bank, and lodge documents (standard UCP 600 default is 21 days).",
            "business_impact": "Courier delays, bank holidays, or late third-party certificate issuance can trigger an automatic Late Presentation discrepancy.",
            "recommended_action": "Request an LC amendment extending presentation period to 15-21 days or pre-prepare all non-transport certificates before vessel sailing.",
            "confidence": 0.92,
        })
    elif pres_days is None:
        findings.append({
            "id": "FEAS-PRES-MISSING",
            "risk_kind": "pre_shipment_feasibility",
            "issue_title": "Presentation Period Not Explicitly Stipulated in Extracted LC Text",
            "severity": "LOW",
            "original_clause": "Field 48 / Presentation Period not explicitly parsed",
            "reason": "When silent, UCP 600 Art. 14(c) defaults to 21 calendar days after shipment date (not later than expiry), unless the LC restricts otherwise.",
            "business_impact": "Operations team may assume 21 days when a special condition shortens presentation.",
            "recommended_action": "Verify SWIFT MT700 Field 48 and confirm the active presentation period in Deadlines.",
            "confidence": 0.78,
        })

    # 2. Gap between Latest Shipment Date and LC Expiry Date
    if ship_dt and exp_dt:
        gap_days = (exp_dt - ship_dt).days
        if gap_days < 0:
            findings.append({
                "id": "FEAS-EXPIRY-BEFORE-SHIP",
                "risk_kind": "pre_shipment_feasibility",
                "issue_title": "LC Expiry Date Precedes Latest Shipment Date",
                "severity": "CRITICAL",
                "original_clause": f"Latest Shipment: {lc_rec.latest_shipment_date}; Expiry: {lc_rec.expiry_date}",
                "reason": "The LC expires before the latest permitted shipment date, making timely negotiation mathematically impossible near the cutoff.",
                "business_impact": "Guaranteed bank refusal unless LC expiry is extended beyond shipment + presentation period.",
                "recommended_action": "Request immediate buyer LC amendment extending Expiry Date at least 15-21 days past Latest Shipment Date.",
                "confidence": 0.98,
            })
        elif gap_days < (pres_days or 14):
            findings.append({
                "id": "FEAS-TIGHT-EXPIRY-GAP",
                "risk_kind": "pre_shipment_feasibility",
                "issue_title": f"Tight Expiry Buffer After Latest Shipment ({gap_days} days)",
                "severity": "HIGH",
                "original_clause": f"Latest Shipment: {lc_rec.latest_shipment_date}; Expiry: {lc_rec.expiry_date}",
                "reason": f"Only {gap_days} days separate latest shipment from credit expiry, leaving insufficient time for document presentation if vessel sails near deadline.",
                "business_impact": "Presentation near latest shipment could miss LC expiry even within UCP 600 presentation days.",
                "recommended_action": "Book vessel sailing well before latest shipment or request a 15-day expiry extension.",
                "confidence": 0.9,
            })

    # 3. Upcoming Latest Shipment urgency (if BL not yet shipped or pre-shipment)
    if ship_dt and not bl_ship_dt:
        days_left = (ship_dt - now).days
        if days_left < 0:
            findings.append({
                "id": "FEAS-SHIPDATE-PASSED",
                "risk_kind": "pre_shipment_feasibility",
                "issue_title": f"LC Latest Shipment Date Passed ({abs(days_left)} days ago) With No B/L Uploaded",
                "severity": "CRITICAL",
                "original_clause": f"Latest Shipment Date: {lc_rec.latest_shipment_date}",
                "reason": "Credit shipment cutoff date has elapsed without a recorded on-board transport date.",
                "business_impact": "Any B/L issued now will be a stale/late shipment discrepancy under UCP 600.",
                "recommended_action": "Request buyer LC amendment extending Latest Shipment Date before vessel loading.",
                "confidence": 0.95,
            })
        elif days_left <= 10:
            findings.append({
                "id": "FEAS-SHIPDATE-SOON",
                "risk_kind": "pre_shipment_feasibility",
                "issue_title": f"Tight Pre-Shipment Window ({days_left} days until Latest Shipment)",
                "severity": "HIGH",
                "original_clause": f"Latest Shipment Date: {lc_rec.latest_shipment_date}",
                "reason": f"Cargo customs gate-in, container stuffing, and carrier on-board issuance must complete within {days_left} days.",
                "business_impact": "Vessel rollover or port congestion can breach latest shipment and require costly LC amendment.",
                "recommended_action": "Confirm carrier booking cutoff and prepare contingency LC extension request if vessel schedule is at risk.",
                "confidence": 0.89,
            })

    # 4. Partial Shipment & Transshipment restrictions
    if lc_rec.partial_shipment and "not" in lc_rec.partial_shipment.lower() or (lc_rec.partial_shipment and "prohibit" in lc_rec.partial_shipment.lower()):
        findings.append({
            "id": "FEAS-PARTIAL-PROHIBITED",
            "risk_kind": "pre_shipment_feasibility",
            "issue_title": "Partial Shipments Prohibited — Container & Factory Split Risk",
            "severity": "MEDIUM",
            "original_clause": f"Partial Shipments: {lc_rec.partial_shipment}",
            "reason": "100% of contracted goods must sail on one vessel/voyage unless UCP 600 Art. 31 conditions apply.",
            "business_impact": "Short-shipment due to production delay or split containers across vessels cannot be negotiated.",
            "recommended_action": "Confirm full production readiness or request LC amendment to Partial Shipments: Allowed.",
            "confidence": 0.9,
        })

    if lc_rec.transshipment and ("not" in lc_rec.transshipment.lower() or "prohibit" in lc_rec.transshipment.lower()):
        findings.append({
            "id": "FEAS-TRANS-PROHIBITED",
            "risk_kind": "pre_shipment_feasibility",
            "issue_title": "Transshipment Prohibited — Carrier Feeder Route Risk",
            "severity": "HIGH",
            "original_clause": f"Transshipment: {lc_rec.transshipment}",
            "reason": "Many maritime routes from Indian ports use hub transshipment (e.g. Colombo, Singapore, Jebel Ali). Only UCP 600 Art. 20(c)(ii) container exceptions apply when strictly B/L covered.",
            "business_impact": "If shipping line issues a feeder B/L indicating transshipment without direct ocean carriage, bank may reject presentation.",
            "recommended_action": "Confirm direct sailing with freight forwarder or amend LC to Transshipment: Allowed.",
            "confidence": 0.91,
        })

    # 5. Required certificates / third-party dependencies
    certs = lc_rec.required_certificates or []
    uploaded_cats = {d.category.lower() for d in docs}
    missing_certs = [c for c in certs if not any(c.lower() in cat or cat in c.lower() for cat in uploaded_cats)]
    if missing_certs:
        findings.append({
            "id": "FEAS-CERTS-PENDING",
            "risk_kind": "pre_shipment_feasibility",
            "issue_title": f"Third-Party / Special Certificates Not Yet Verified ({len(missing_certs)})",
            "severity": "HIGH" if len(missing_certs) >= 2 else "MEDIUM",
            "original_clause": f"Required Certificates / Docs: {', '.join(missing_certs)}",
            "reason": "Certificates from Chamber of Commerce, SGS/inspection agencies, or insurers require external lead time prior to presentation.",
            "business_impact": "Missing or wording-mismatched certificates are a top cause of first-presentation LC rejection.",
            "recommended_action": f"Schedule issuance immediately for: {', '.join(missing_certs)}.",
            "confidence": 0.87,
        })

    # 6. Insurance vs Incoterms check
    incoterm = (tx.incoterms or "").upper()
    if incoterm in {"CIF", "CIP"} and not lc_rec.insurance_requirements:
        findings.append({
            "id": "FEAS-INSURANCE-CLAUSE",
            "risk_kind": "pre_shipment_feasibility",
            "issue_title": f"Incoterm {incoterm} Without Explicit LC Insurance Clause Details",
            "severity": "MEDIUM",
            "original_clause": f"Transaction Incoterm: {incoterm}; Insurance clause not explicitly parsed",
            "reason": "Under UCP 600 Art. 28, CIF/CIP presentations typically require insurance coverage for 110% of CIF value unless LC states otherwise.",
            "business_impact": "Under-insured policy currency or wrong coverage clause risks documentary rejection.",
            "recommended_action": "Confirm exact Institute Cargo Clauses (A/B/C) and 110% insured value in SWIFT Field 46A.",
            "confidence": 0.84,
        })

    # 7. Special conditions / strict wording alert
    if lc_rec.special_conditions:
        findings.append({
            "id": "FEAS-SPECIAL-CONDITIONS",
            "risk_kind": "pre_shipment_feasibility",
            "issue_title": "Additional / Special LC Conditions Require Clause-by-Clause Sign-Off",
            "severity": "MEDIUM",
            "original_clause": lc_rec.special_conditions[:280],
            "reason": "SWIFT Field 47A special conditions often impose non-standard beneficiary declarations or legalization steps.",
            "business_impact": "Missing a verbatim declaration on Commercial Invoice or Packing List triggers bank discrepancy fee.",
            "recommended_action": "Verify each Field 47A clause manually against draft Invoice, Packing List, and B/L templates.",
            "confidence": 0.86,
        })

    return findings


def evaluate_lc_intelligence(db: Session, tx: Transaction, existing_record: Optional[LCRecord] = None) -> Optional[LCRecord]:
    docs = (
        db.query(Document)
        .filter(Document.transaction_id == tx.id, Document.deleted_at.is_(None))
        .all()
    )
    lc_doc = next((d for d in docs if d.category == "Letter of Credit"), None)
    if not lc_doc and not existing_record:
        return None

    lc_fields = (
        {f.field_key: f for f in db.query(ExtractedField).filter(ExtractedField.document_id == lc_doc.id).all()}
        if lc_doc
        else {}
    )
    pages = (
        db.query(DocumentPage).filter(DocumentPage.document_id == lc_doc.id).order_by(DocumentPage.page_number).all()
        if lc_doc
        else []
    )
    lc_text = "\n".join(p.raw_text for p in pages)

    pres_match = re.search(r"(?:Presentation\s*Period|Period\s*for\s*Presentation)\s*[:\-]?\s*([0-9]{1,3})\s*days", lc_text, re.I)
    tol_match = re.search(r"(?:Tolerance|39A)\s*[:\-]?\s*[+\-/]*\s*([0-9]{1,2}(?:\.[0-9]+)?)\s*%", lc_text, re.I)
    partial_match = re.search(r"(?:Partial\s*Shipments?|43P)\s*[:\-]?\s*(Allowed|Not\s*Allowed|Prohibited)", lc_text, re.I)
    trans_match = re.search(r"(?:Transshipment|Trans-shipment|43T)\s*[:\-]?\s*(Allowed|Not\s*Allowed|Prohibited)", lc_text, re.I)
    req_docs_match = re.search(r"(?:Required\s*Documents|Documents\s*Required|46A)\s*[:\-]\s*([^\n\r]+(?:\n(?![A-Z][A-Za-z\s]{2,}:)[^\n\r]+)*)", lc_text, re.I)

    advising_bank = (existing_record.advising_bank if existing_record and existing_record.advising_bank else None) or _extract_regex(r"(?:Advising\s*Bank|57A)\s*[:\-]\s*([^\n\r]+)", lc_text)
    expiry_place = (existing_record.expiry_place if existing_record and existing_record.expiry_place else None) or _extract_regex(r"(?:Expiry\s*Place|Place\s*of\s*Expiry)\s*[:\-]\s*([^\n\r]+)", lc_text)
    shipping_cond = (existing_record.shipping_conditions if existing_record and existing_record.shipping_conditions else None) or _extract_regex(r"(?:Shipping\s*Conditions|Shipment\s*Terms|44E|44F)\s*[:\-]\s*([^\n\r]+)", lc_text)
    insurance_req = (existing_record.insurance_requirements if existing_record and existing_record.insurance_requirements else None) or _extract_regex(r"(?:Insurance\s*(?:Requirements?|Clause|Conditions?))\s*[:\-]\s*([^\n\r]+)", lc_text)
    special_cond = (existing_record.special_conditions if existing_record and existing_record.special_conditions else None) or _extract_regex(r"(?:Special\s*Conditions|Additional\s*Conditions|47A)\s*[:\-]\s*([^\n\r]+(?:\n(?![A-Z][A-Za-z\s]{2,}:)[^\n\r]+)*)", lc_text)
    applicable_rules = (existing_record.applicable_rules if existing_record and existing_record.applicable_rules else None) or _extract_regex(r"(?:Applicable\s*Rules|40E)\s*[:\-]\s*([^\n\r]+)", lc_text) or "UCP 600 / ISBP 821 (Reference)"

    req_docs_list: List[str] = []
    if existing_record and existing_record.required_documents:
        req_docs_list = list(existing_record.required_documents)
    elif req_docs_match:
        raw_req = req_docs_match.group(1)
        req_docs_list = [x.strip(" -•;\n\t") for x in re.split(r"[,;\n]", raw_req) if x.strip()]
    if not req_docs_list:
        req_docs_list = ["Commercial Invoice", "Packing List", "Bill of Lading", "Certificate of Origin"]

    cert_keywords = ("certificate", "inspection", "phytosanitary", "halal", "quality", "insurance", "fumigation", "health", "weight")
    req_certs = (
        list(existing_record.required_certificates)
        if existing_record and existing_record.required_certificates
        else [d for d in req_docs_list if any(k in d.lower() for k in cert_keywords)]
    )

    max_amt = (existing_record.max_amount if existing_record and existing_record.max_amount is not None else None) or _parse_num(_active_val(lc_fields, "total_amount"))
    latest_ship = (existing_record.latest_shipment_date if existing_record and existing_record.latest_shipment_date else None) or _active_val(lc_fields, "latest_shipment_date")
    expiry = (existing_record.expiry_date if existing_record and existing_record.expiry_date else None) or _active_val(lc_fields, "lc_expiry_date")
    lc_currency = (existing_record.currency if existing_record and existing_record.currency else None) or _active_val(lc_fields, "currency") or tx.currency
    lc_pol = (existing_record.port_of_loading if existing_record and existing_record.port_of_loading else None) or _active_val(lc_fields, "port_of_loading")
    lc_pod = (existing_record.port_of_discharge if existing_record and existing_record.port_of_discharge else None) or _active_val(lc_fields, "port_of_discharge")
    pres_days = (existing_record.presentation_period_days if existing_record and existing_record.presentation_period_days is not None else None) or (int(pres_match.group(1)) if pres_match else None)
    tol_pct = (existing_record.tolerance_pct if existing_record and existing_record.tolerance_pct is not None else None) or (float(tol_match.group(1)) if tol_match else None)
    partial_ship = (existing_record.partial_shipment if existing_record and existing_record.partial_shipment else None) or (partial_match.group(1) if partial_match else None)
    transship = (existing_record.transshipment if existing_record and existing_record.transshipment else None) or (trans_match.group(1) if trans_match else None)

    inv_doc = next((d for d in docs if d.category == "Commercial Invoice"), None)
    bl_doc = next((d for d in docs if d.category in {"Bill of Lading", "Air Waybill"}), None)
    inv_fields = {f.field_key: f for f in db.query(ExtractedField).filter(ExtractedField.document_id == inv_doc.id).all()} if inv_doc else {}
    bl_fields = {f.field_key: f for f in db.query(ExtractedField).filter(ExtractedField.document_id == bl_doc.id).all()} if bl_doc else {}

    uploaded_cats = {d.category.lower() for d in docs}
    checklist: List[Dict[str, Any]] = []

    missing_req = [r for r in req_docs_list if not any(r.lower() in cat or cat in r.lower() for cat in uploaded_cats)]
    checklist.append({
        "check_id": "LC-CHK-DOCS",
        "title": "Required Documentary Set Completeness",
        "category_reference": "UCP 600 Presentation Completeness (General Consistency Check)",
        "status": "pass" if not missing_req else "warning",
        "detail": "All listed documentary categories uploaded." if not missing_req else f"Missing or unmapped required documents: {', '.join(missing_req)}.",
    })

    inv_amt = _parse_num(_active_val(inv_fields, "total_amount"))
    if max_amt is not None and inv_amt is not None:
        tol = float(tol_pct or 0.0)
        ceiling = max_amt * (1.0 + tol / 100.0)
        amt_ok = inv_amt <= ceiling
        checklist.append({
            "check_id": "LC-CHK-AMT",
            "title": "Commercial Invoice Amount vs LC Credit Limit",
            "category_reference": "UCP 600 Art. 18(b) / 30 Check Category (General Consistency Check)",
            "status": "pass" if amt_ok else "fail",
            "detail": f"Invoice {lc_currency} {inv_amt:,.2f} is within LC ceiling {lc_currency} {ceiling:,.2f}." if amt_ok else f"Invoice amount ({inv_amt:,.2f}) exceeds LC maximum ({ceiling:,.2f}).",
        })
    else:
        checklist.append({
            "check_id": "LC-CHK-AMT",
            "title": "Commercial Invoice Amount vs LC Credit Limit",
            "category_reference": "UCP 600 Art. 18(b) Check Category (General Consistency Check)",
            "status": "unverified",
            "detail": "Insufficient amount fields across LC and Commercial Invoice to compute ceiling check.",
        })

    raw_lc_cur = lc_currency
    raw_inv_cur = _active_val(inv_fields, "currency")
    norm_lc_cur = _norm_currency(raw_lc_cur)
    norm_inv_cur = _norm_currency(raw_inv_cur)
    if norm_lc_cur and norm_inv_cur:
        cur_ok = norm_lc_cur == norm_inv_cur
        checklist.append({
            "check_id": "LC-CHK-CURRENCY",
            "title": "LC Credit Currency vs Commercial Invoice Currency",
            "category_reference": "UCP 600 Art. 18(a)(iii) Currency Consistency (General Consistency Check)",
            "status": "pass" if cur_ok else "fail",
            "detail": f"Currency matches cleanly ({norm_inv_cur})." if cur_ok else f"LC currency '{raw_lc_cur}' ({norm_lc_cur}) conflicts with Commercial Invoice currency '{raw_inv_cur}' ({norm_inv_cur}).",
        })

    ship_dt = _parse_date(_active_val(bl_fields, "shipment_date"))
    latest_dt = _parse_date(latest_ship)
    if ship_dt and latest_dt:
        on_time = ship_dt <= latest_dt
        checklist.append({
            "check_id": "LC-CHK-SHIPDATE",
            "title": "On-Board Shipment Date vs LC Latest Shipment Date",
            "category_reference": "UCP 600 Art. 20 / Latest Shipment Check Category (General Consistency Check)",
            "status": "pass" if on_time else "fail",
            "detail": f"Shipment on {ship_dt.strftime('%Y-%m-%d')} satisfies latest date {latest_dt.strftime('%Y-%m-%d')}." if on_time else f"Shipment date {ship_dt.strftime('%Y-%m-%d')} is AFTER LC latest shipment date {latest_dt.strftime('%Y-%m-%d')}.",
        })
    else:
        checklist.append({
            "check_id": "LC-CHK-SHIPDATE",
            "title": "On-Board Shipment Date vs LC Latest Shipment Date",
            "category_reference": "UCP 600 Latest Shipment Check Category (General Consistency Check)",
            "status": "unverified",
            "detail": "Missing either transport on-board date or LC latest shipment date.",
        })

    expiry_dt = _parse_date(expiry)
    inv_dt = _parse_date(_active_val(inv_fields, "invoice_date"))
    if expiry_dt and (ship_dt or inv_dt):
        bad_reasons = []
        if ship_dt and ship_dt > expiry_dt:
            bad_reasons.append(f"shipment date {ship_dt.strftime('%Y-%m-%d')} exceeds LC expiry {expiry_dt.strftime('%Y-%m-%d')}")
        if inv_dt and inv_dt > expiry_dt:
            bad_reasons.append(f"invoice date {inv_dt.strftime('%Y-%m-%d')} exceeds LC expiry {expiry_dt.strftime('%Y-%m-%d')}")
        checklist.append({
            "check_id": "LC-CHK-EXPIRY",
            "title": "Document Dates vs LC Credit Expiry Date",
            "category_reference": "UCP 600 Art. 6(d) Expiry Validity (General Consistency Check)",
            "status": "fail" if bad_reasons else "pass",
            "detail": f"LC expiry violation: {'; '.join(bad_reasons)}." if bad_reasons else f"Shipment and invoice dates fall within LC expiry ({expiry_dt.strftime('%Y-%m-%d')}).",
        })

    bl_pol = _active_val(bl_fields, "port_of_loading")
    if lc_pol and bl_pol:
        pol_match = _ports_match(lc_pol, bl_pol)
        checklist.append({
            "check_id": "LC-CHK-POL",
            "title": "Port of Loading Alignment (LC vs Transport Doc)",
            "category_reference": "ISBP 821 Port Consistency Category (General Consistency Check)",
            "status": "pass" if pol_match else "fail",
            "detail": f"Loading port matches ('{bl_pol}')." if pol_match else f"LC stipulates loading port '{lc_pol}' whereas transport document states '{bl_pol}'.",
        })

    bl_pod = _active_val(bl_fields, "port_of_discharge")
    if lc_pod and bl_pod:
        pod_match = _ports_match(lc_pod, bl_pod)
        checklist.append({
            "check_id": "LC-CHK-POD",
            "title": "Port of Discharge Alignment (LC vs Transport Doc)",
            "category_reference": "ISBP 821 Port Consistency Category (General Consistency Check)",
            "status": "pass" if pod_match else "fail",
            "detail": f"Discharge port matches ('{bl_pod}')." if pod_match else f"LC stipulates '{lc_pod}' whereas transport document states '{bl_pod}'.",
        })

    if existing_record:
        record = existing_record
    else:
        db.query(LCRecord).filter(LCRecord.transaction_id == tx.id).delete()
        record = LCRecord(organisation_id=tx.organisation_id, transaction_id=tx.id)
        db.add(record)

    record.document_id = lc_doc.id if lc_doc else record.document_id
    record.lc_number = record.lc_number or _active_val(lc_fields, "lc_number")
    record.issuing_bank = record.issuing_bank or _active_val(lc_fields, "issuing_bank")
    record.advising_bank = advising_bank
    record.applicant = record.applicant or _active_val(lc_fields, "importer_name") or tx.buyer_name
    record.beneficiary = record.beneficiary or _active_val(lc_fields, "exporter_name") or tx.seller_name
    record.expiry_date = expiry
    record.expiry_place = expiry_place
    record.latest_shipment_date = latest_ship
    record.presentation_period_days = pres_days
    record.currency = lc_currency
    record.max_amount = max_amt
    record.tolerance_pct = tol_pct
    record.partial_shipment = partial_ship
    record.transshipment = transship
    record.port_of_loading = lc_pol
    record.port_of_discharge = lc_pod
    record.goods_description = record.goods_description or _active_val(lc_fields, "product_description")
    record.required_documents = req_docs_list
    record.required_certificates = req_certs
    record.shipping_conditions = shipping_cond
    record.insurance_requirements = insurance_req
    record.special_conditions = special_cond
    record.applicable_rules = applicable_rules
    record.checklist_results = checklist

    db.flush()
    record.feasibility_findings = compute_lc_feasibility_findings(record, tx, docs, bl_fields)
    db.flush()
    return record


def generate_lc_amendment_drafts(
    db: Session,
    tx: Transaction,
    lc_record: LCRecord,
    issues: List[Dict[str, str]],
    user_id: Optional[str] = None,
) -> List[LCAmendmentDraft]:
    """
    Upgrade 1.3: LC Amendment Intelligence.
    Generates proposed wording, alternative wording, reason, business justification,
    and buyer communication draft. Never auto-submits to bank or SWIFT.
    """
    created: List[LCAmendmentDraft] = []
    for item in issues:
        title = sanitize_prompt_fragment(item.get("title") or "LC Clause Amendment")[:240]
        source = sanitize_prompt_fragment(item.get("source") or "LC Feasibility / Discrepancy Check")[:240]
        clause = sanitize_prompt_fragment(item.get("original_clause") or "")[:400]
        context_note = sanitize_prompt_fragment(item.get("reason") or "")[:400]

        proposed = ""
        alt_wording = ""
        reason = context_note or f"Resolve conflict on '{title}' before bank presentation."
        justification = "Eliminates first-presentation UCP 600 documentary discrepancy risk and protects export payment settlement."
        buyer_msg = (
            f"Dear {tx.buyer_name} Team,\n\n"
            f"Reference: Shipment {tx.reference_code} | Letter of Credit {lc_record.lc_number or 'TBD'}.\n"
            f"During pre-shipment compliance verification on TradeCheck AI, we identified the following clause requiring alignment:\n"
            f"- Item: {title}\n"
            f"- Current LC Stipulation: {clause or 'See credit schedule'}\n\n"
            f"Kindly request your issuing bank ({lc_record.issuing_bank or 'Issuing Bank'}) to issue a SWIFT MT707 amendment as follows:\n"
        )

        # Optional Gemini enrichment for crisp trade-finance amendment drafting
        if settings.AI_DEFAULT_PROVIDER == "gemini" and settings.GEMINI_API_KEY:
            try:
                prompt = (
                    "You are an international trade-finance LC specialist. Draft a concise SWIFT MT707 style amendment proposal "
                    "for human review ONLY (never auto-submitted). Return valid JSON with keys: "
                    "proposed_wording, alternative_wording, amendment_reason, business_justification, buyer_communication.\n"
                    f"LC Number: {lc_record.lc_number or 'N/A'}\n"
                    f"Issuing Bank: {lc_record.issuing_bank or 'N/A'}\n"
                    f"Buyer: {tx.buyer_name}\n"
                    f"Issue: {title}\n"
                    f"Original Clause: {clause}\n"
                    f"Reason: {context_note}"
                )
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent"
                resp = httpx.post(
                    url,
                    headers={"x-goog-api-key": settings.GEMINI_API_KEY},
                    json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}},
                    timeout=12.0,
                )
                if resp.status_code == 200:
                    txt = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
                    parsed = json.loads(txt)
                    proposed = str(parsed.get("proposed_wording") or "").strip()
                    alt_wording = str(parsed.get("alternative_wording") or "").strip()
                    reason = str(parsed.get("amendment_reason") or reason).strip()
                    justification = str(parsed.get("business_justification") or justification).strip()
                    buyer_msg = str(parsed.get("buyer_communication") or "").strip()
            except Exception as exc:
                logger.warning("Gemini LC amendment fallback triggered: %s", type(exc).__name__)

        if not proposed:
            lower_t = title.lower()
            if "shipment date" in lower_t or "expiry" in lower_t:
                proposed = (
                    "Amend Field 44C (Latest Date of Shipment) and Field 31D (Date of Expiry) to extend shipment cutoff by 15 calendar days "
                    "and set LC Expiry Date at least 21 calendar days past the revised Latest Shipment Date."
                )
                alt_wording = (
                    "Alternatively, maintain current Latest Shipment Date and amend Field 48 (Presentation Period) to 21 days within overall extended Expiry."
                )
            elif "port" in lower_t:
                proposed = (
                    f"Amend Field 44E / 44F to permit port routing matching actual carrier booking "
                    f"(POL: {tx.port_of_loading or lc_record.port_of_loading or 'per shipping bill'}; "
                    f"POD: {tx.port_of_discharge or lc_record.port_of_discharge or 'per contract'})."
                )
                alt_wording = "Amend Field 44F to read 'Any European / Destination Port per Buyer Written Instruction'."
            elif "transshipment" in lower_t or "partial" in lower_t:
                proposed = "Amend Field 43P (Partial Shipments) and/or Field 43T (Transshipment) from NOT ALLOWED to ALLOWED."
                alt_wording = "Permit transshipment strictly under through-Bill of Lading containerised carriage per UCP 600 Art. 20(c)(ii)."
            else:
                proposed = f"Amend relevant SWIFT MT700 clause ({clause or title}) to match physical export dispatch and commercial contract terms."
                alt_wording = f"Issue written applicant waiver / bank tolerance confirmation covering '{title}'."

            buyer_msg += f"\"{proposed}\"\n\nPlease confirm once requested so we can coordinate vessel dispatch without bank discrepancy delays.\nRegards,\n{tx.seller_name}"

        draft = LCAmendmentDraft(
            organisation_id=tx.organisation_id,
            transaction_id=tx.id,
            lc_record_id=lc_record.id,
            title=title,
            discrepancy_source=source,
            proposed_wording=proposed,
            alternative_wording=alt_wording,
            amendment_reason=reason,
            business_justification=justification,
            buyer_communication=buyer_msg,
            status="draft",
            created_by=user_id,
        )
        db.add(draft)
        created.append(draft)

    db.flush()
    return created
