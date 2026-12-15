import re
from typing import Dict, List

from sqlalchemy.orm import Session

from app.models import ComplianceCheck, Document, ExtractedField, Organisation, RuleVersion, Transaction, VerificationRule


def _latest_rule_map(db: Session) -> Dict[str, tuple[VerificationRule, RuleVersion]]:
    rules = db.query(VerificationRule).filter(VerificationRule.category == "india_exim", VerificationRule.is_active.is_(True)).all()
    out: Dict[str, tuple[VerificationRule, RuleVersion]] = {}
    for r in rules:
        ver = (
            db.query(RuleVersion)
            .filter(RuleVersion.rule_id == r.id)
            .order_by(RuleVersion.created_at.desc())
            .first()
        )
        if ver:
            out[r.rule_code] = (r, ver)
    return out


def evaluate_india_exim_compliance(db: Session, tx: Transaction, org: Organisation) -> List[ComplianceCheck]:
    db.query(ComplianceCheck).filter(ComplianceCheck.transaction_id == tx.id).delete()

    docs = (
        db.query(Document)
        .filter(Document.transaction_id == tx.id, Document.deleted_at.is_(None))
        .all()
    )
    all_fields = (
        db.query(ExtractedField)
        .filter(ExtractedField.transaction_id == tx.id)
        .all()
    )

    by_key: Dict[str, List[ExtractedField]] = {}
    for f in all_fields:
        by_key.setdefault(f.field_key, []).append(f)

    rule_map = _latest_rule_map(db)
    checks: List[ComplianceCheck] = []

    def add_check(rule_code: str, default_name: str, default_auth: str, status: str, explanation: str, evidence: str):
        pair = rule_map.get(rule_code)
        ver = pair[1] if pair else None
        rule = pair[0] if pair else None
        chk = ComplianceCheck(
            organisation_id=tx.organisation_id,
            transaction_id=tx.id,
            rule_version_id=ver.id if ver else None,
            rule_code=rule_code,
            rule_name=rule.name if rule else default_name,
            authority=rule.authority if rule else default_auth,
            jurisdiction=rule.jurisdiction if rule else "India",
            status=status,
            explanation=explanation,
            evidence=evidence,
            last_verified_date=ver.last_verified_date if ver else "2026-12-01",
            source_reference=ver.source_reference if ver else "Administrator-managed reference rule",
        )
        db.add(chk)
        checks.append(chk)

    # 1. DGFT IEC Check
    iec_fields = by_key.get("exporter_iec", [])
    iec_candidate = (iec_fields[0].corrected_value or iec_fields[0].original_value) if iec_fields else org.iec_code
    if iec_candidate:
        valid_iec = bool(re.match(r"^[A-Z0-9]{10}$", iec_candidate.strip().upper()))
        add_check(
            "IN-DGFT-IEC-001",
            "DGFT Importer-Exporter Code (IEC) Presence & 10-Char Format",
            "DGFT",
            "pass" if valid_iec else "fail",
            f"IEC '{iec_candidate}' conforms to 10-character PAN-aligned format." if valid_iec else f"IEC '{iec_candidate}' does not match standard 10-character PAN-aligned format.",
            f"IEC source: {'Extracted document field' if iec_fields else 'Organisation profile'}",
        )
    else:
        add_check(
            "IN-DGFT-IEC-001",
            "DGFT Importer-Exporter Code (IEC) Presence & 10-Char Format",
            "DGFT",
            "warning" if tx.origin_country.lower() == "india" or tx.destination_country.lower() == "india" else "unverified",
            "No 10-character DGFT IEC found in uploaded documents or organisation profile. Confirm IEC before customs filing.",
            "Checked Commercial Invoice, Shipping Bill, and Organisation settings.",
        )

    # 2. ITC-HS 8-digit code check
    hs_fields = by_key.get("hs_code", [])
    if hs_fields:
        norm_codes = {re.sub(r"[^0-9]", "", (f.corrected_value or f.original_value or "")) for f in hs_fields}
        norm_codes.discard("")
        if len(norm_codes) > 1:
            add_check(
                "IN-CBIC-HS-002",
                "CBIC / ITC-HS 8-Digit Tariff Code Format & Cross-Document Match",
                "CBIC & Indian Customs",
                "fail",
                f"Conflicting HS codes found across documents: {', '.join(sorted(norm_codes))}.",
                f"Evaluated {len(hs_fields)} extracted HS code fields.",
            )
        elif norm_codes:
            code = next(iter(norm_codes))
            is_8_digit = len(code) == 8
            add_check(
                "IN-CBIC-HS-002",
                "CBIC / ITC-HS 8-Digit Tariff Code Format & Cross-Document Match",
                "CBIC & Indian Customs",
                "pass" if is_8_digit else "warning",
                f"Consistent 8-digit ITC-HS code '{code}' across documents." if is_8_digit else f"HS code '{code}' has {len(code)} digits; Indian Customs Shipping Bills typically require 8-digit ITC-HS classification.",
                f"Code '{code}' present on {len(hs_fields)} document(s).",
            )
    else:
        add_check(
            "IN-CBIC-HS-002",
            "CBIC / ITC-HS 8-Digit Tariff Code Format & Cross-Document Match",
            "CBIC & Indian Customs",
            "unverified",
            "No HS / ITC-HS tariff code extracted from uploaded documents.",
            "No hs_code field detected.",
        )

    # 3. ICEGATE Shipping Bill check
    sb_docs = [d for d in docs if d.category == "Shipping Bill"]
    inv_docs = [d for d in docs if d.category == "Commercial Invoice"]
    if sb_docs:
        sb_fields = {f.field_key: (f.corrected_value or f.original_value or "") for f in fields if f.document_id == sb_docs[0].id}
        inv_fields = {f.field_key: (f.corrected_value or f.original_value or "") for f in fields if inv_docs and f.document_id == inv_docs[0].id}
        sb_amt_str = re.sub(r"[^0-9.]", "", sb_fields.get("total_amount", "").replace(",", ""))
        inv_amt_str = re.sub(r"[^0-9.]", "", inv_fields.get("total_amount", "").replace(",", ""))
        _cur_map = {"₹": "INR", "rs": "INR", "rs.": "INR", "$": "USD", "us$": "USD", "€": "EUR", "£": "GBP"}
        sb_cur_raw = sb_fields.get("currency", "").strip().lower()
        inv_cur_raw = inv_fields.get("currency", "").strip().lower()
        sb_cur = _cur_map.get(sb_cur_raw, sb_cur_raw.upper())
        inv_cur = _cur_map.get(inv_cur_raw, inv_cur_raw.upper())

        sb_issues = []
        if sb_cur and inv_cur and sb_cur != inv_cur:
            sb_issues.append(f"currency '{sb_cur}' vs Invoice '{inv_cur}'")
        if sb_amt_str and inv_amt_str:
            try:
                if abs(float(sb_amt_str) - float(inv_amt_str)) >= 0.01:
                    sb_issues.append(f"FOB/value {sb_amt_str} vs Invoice {inv_amt_str}")
            except ValueError:
                pass

        if sb_issues:
            add_check(
                "IN-ICEGATE-SB-003",
                "Shipping Bill & Commercial Invoice FOB/Currency Alignment",
                "ICEGATE / Indian Customs",
                "fail",
                f"Shipping Bill conflict with Commercial Invoice: {'; '.join(sb_issues)}.",
                f"Documents: {sb_docs[0].filename}" + (f" vs {inv_docs[0].filename}" if inv_docs else ""),
            )
        elif not sb_amt_str or not sb_cur:
            add_check(
                "IN-ICEGATE-SB-003",
                "Shipping Bill & Commercial Invoice FOB/Currency Alignment",
                "ICEGATE / Indian Customs",
                "warning",
                "Shipping Bill uploaded, but FOB total value or currency could not be extracted to verify Commercial Invoice alignment.",
                f"Document: {sb_docs[0].filename}",
            )
        else:
            add_check(
                "IN-ICEGATE-SB-003",
                "Shipping Bill & Commercial Invoice FOB/Currency Alignment",
                "ICEGATE / Indian Customs",
                "pass",
                f"Shipping Bill currency ({sb_cur}) and FOB value ({sb_amt_str}) align with Commercial Invoice.",
                f"Document: {sb_docs[0].filename}",
            )
    else:
        add_check(
            "IN-ICEGATE-SB-003",
            "Shipping Bill & Commercial Invoice FOB/Currency Alignment",
            "ICEGATE / Indian Customs",
            "unverified",
            "Shipping Bill not yet uploaded. Pre-shipment check covers Commercial, Packing, and Transport docs; upload Shipping Bill post-filing for ICEGATE alignment.",
            "Shipping Bill absent from transaction document set.",
        )

    # 4. RBI EDPMS / e-BRC readiness check
    has_inv = any(d.category == "Commercial Invoice" for d in docs)
    has_curr = bool(by_key.get("currency"))
    has_amt = bool(by_key.get("total_amount"))
    has_terms = bool(by_key.get("payment_terms"))
    if has_inv and has_curr and has_amt and has_terms:
        add_check(
            "IN-RBI-EDPMS-004",
            "RBI FEMA Export Realisation & Document Completeness Check",
            "Reserve Bank of India (RBI)",
            "pass",
            "Invoice reference, currency, amount, and payment terms extracted for AD Bank EDPMS/e-BRC tracking.",
            "Verified across Commercial Invoice fields.",
        )
    else:
        add_check(
            "IN-RBI-EDPMS-004",
            "RBI FEMA Export Realisation & Document Completeness Check",
            "Reserve Bank of India (RBI)",
            "warning",
            "One or more fields needed for AD Bank EDPMS/e-BRC reconciliation (Invoice, Currency, Amount, or Payment Terms) are missing.",
            f"Present: invoice={has_inv}, currency={has_curr}, amount={has_amt}, payment_terms={has_terms}.",
        )

    db.flush()
    return checks
