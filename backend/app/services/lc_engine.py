import re
from datetime import datetime
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.models import Document, DocumentPage, ExtractedField, LCRecord, Transaction


def _active_val(fields_by_key: Dict[str, ExtractedField], key: str) -> Optional[str]:
    f = fields_by_key.get(key)
    if not f:
        return None
    return f.corrected_value or f.original_value


def _parse_date(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d %b %Y", "%d %B %Y"):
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


def evaluate_lc_intelligence(db: Session, tx: Transaction) -> Optional[LCRecord]:
    docs = (
        db.query(Document)
        .filter(Document.transaction_id == tx.id, Document.deleted_at.is_(None))
        .all()
    )
    lc_doc = next((d for d in docs if d.category == "Letter of Credit"), None)
    if not lc_doc:
        return None

    lc_fields = {
        f.field_key: f
        for f in db.query(ExtractedField).filter(ExtractedField.document_id == lc_doc.id).all()
    }
    pages = db.query(DocumentPage).filter(DocumentPage.document_id == lc_doc.id).order_by(DocumentPage.page_number).all()
    lc_text = "\n".join(p.raw_text for p in pages)

    # Extract LC-specific clauses
    pres_match = re.search(r"(?:Presentation\s*Period)\s*[:\-]\s*([0-9]{1,3})\s*days", lc_text, re.I)
    tol_match = re.search(r"(?:Tolerance)\s*[:\-]\s*[+\-/]*\s*([0-9]{1,2}(?:\.[0-9]+)?)\s*%", lc_text, re.I)
    partial_match = re.search(r"(?:Partial\s*Shipments?)\s*[:\-]\s*(Allowed|Not\s*Allowed|Prohibited)", lc_text, re.I)
    trans_match = re.search(r"(?:Transshipment|Trans-shipment)\s*[:\-]\s*(Allowed|Not\s*Allowed|Prohibited)", lc_text, re.I)
    req_docs_match = re.search(r"(?:Required\s*Documents)\s*[:\-]\s*([^\n\r]+(?:\n(?![A-Z][A-Za-z\s]+:)[^\n\r]+)*)", lc_text, re.I)

    req_docs_list: List[str] = []
    if req_docs_match:
        raw_req = req_docs_match.group(1)
        req_docs_list = [x.strip(" -•;\n\t") for x in re.split(r"[,;\n]", raw_req) if x.strip()]
    if not req_docs_list:
        req_docs_list = ["Commercial Invoice", "Packing List", "Bill of Lading", "Certificate of Origin"]

    max_amt = _parse_num(_active_val(lc_fields, "total_amount"))
    latest_ship = _active_val(lc_fields, "latest_shipment_date")
    expiry = _active_val(lc_fields, "lc_expiry_date")
    lc_currency = _active_val(lc_fields, "currency") or tx.currency
    lc_pol = _active_val(lc_fields, "port_of_loading")
    lc_pod = _active_val(lc_fields, "port_of_discharge")

    # Compare against uploaded documents in the transaction
    inv_doc = next((d for d in docs if d.category == "Commercial Invoice"), None)
    bl_doc = next((d for d in docs if d.category in {"Bill of Lading", "Air Waybill"}), None)
    inv_fields = {f.field_key: f for f in db.query(ExtractedField).filter(ExtractedField.document_id == inv_doc.id).all()} if inv_doc else {}
    bl_fields = {f.field_key: f for f in db.query(ExtractedField).filter(ExtractedField.document_id == bl_doc.id).all()} if bl_doc else {}

    uploaded_cats = {d.category.lower() for d in docs}
    checklist: List[Dict[str, Any]] = []

    # 1. Required documents completeness
    missing_req = [r for r in req_docs_list if not any(r.lower() in cat or cat in r.lower() for cat in uploaded_cats)]
    checklist.append({
        "check_id": "LC-CHK-DOCS",
        "title": "Required Documentary Set Completeness",
        "category_reference": "UCP 600 Presentation Completeness (General Consistency Check)",
        "status": "pass" if not missing_req else "warning",
        "detail": "All listed documentary categories uploaded." if not missing_req else f"Missing or unmapped required documents: {', '.join(missing_req)}.",
    })

    # 2. Invoice amount ceiling
    inv_amt = _parse_num(_active_val(inv_fields, "total_amount"))
    if max_amt is not None and inv_amt is not None:
        tol = float(tol_match.group(1)) if tol_match else 0.0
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

    # 2b. LC Currency vs Commercial Invoice Currency
    raw_lc_cur = _active_val(lc_fields, "currency")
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

    # 3. Latest shipment date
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

    # 3b. LC Expiry Date vs Shipment / Invoice Dates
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

    # 4. Ports check (POL & POD using token matching)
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

    db.query(LCRecord).filter(LCRecord.transaction_id == tx.id).delete()
    record = LCRecord(
        organisation_id=tx.organisation_id,
        transaction_id=tx.id,
        document_id=lc_doc.id,
        lc_number=_active_val(lc_fields, "lc_number"),
        issuing_bank=_active_val(lc_fields, "issuing_bank"),
        applicant=_active_val(lc_fields, "importer_name"),
        beneficiary=_active_val(lc_fields, "exporter_name"),
        expiry_date=expiry,
        latest_shipment_date=latest_ship,
        presentation_period_days=int(pres_match.group(1)) if pres_match else None,
        currency=lc_currency,
        max_amount=max_amt,
        tolerance_pct=float(tol_match.group(1)) if tol_match else None,
        partial_shipment=partial_match.group(1) if partial_match else None,
        transshipment=trans_match.group(1) if trans_match else None,
        port_of_loading=lc_pol,
        port_of_discharge=lc_pod,
        goods_description=_active_val(lc_fields, "product_description"),
        required_documents=req_docs_list,
        checklist_results=checklist,
    )
    db.add(record)
    db.flush()
    return record
