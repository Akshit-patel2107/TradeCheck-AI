import difflib
import re
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.models import (
    CorrectionDraft,
    CorrectionTask,
    DiscrepancyFinding,
    Document,
    ExtractedField,
    LCRecord,
    Organisation,
    RuleVersion,
    Transaction,
    VerificationJob,
    VerificationRule,
)
from app.services.compliance_engine import evaluate_india_exim_compliance
from app.services.deadline_engine import sync_transaction_deadlines
from app.services.lc_engine import evaluate_lc_intelligence


def _active_value(f: ExtractedField) -> Optional[str]:
    return f.corrected_value if f.corrected_value is not None else f.original_value


def _clean_text(val: str) -> str:
    s = val.lower().strip()
    s = re.sub(r"\b(pvt\.?|private|ltd\.?|limited|inc\.?|gmbh|llc|co\.?)\b", "", s)
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _parse_float(val: str) -> Optional[float]:
    m = re.search(r"([0-9][0-9,]*\.?[0-9]*)", val)
    if not m:
        return None
    try:
        return float(m.group(1).replace(",", ""))
    except ValueError:
        return None


def _compare_numeric(field_key: str, val_a: str, val_b: str, norm_a: str, norm_b: str) -> Tuple[str, str]:
    na = _parse_float(norm_a or val_a)
    nb = _parse_float(norm_b or val_b)
    if na is None or nb is None:
        return "unable_to_verify", "One or both numeric values could not be parsed reliably."
    if abs(na - nb) < 0.01:
        return "exact_match", "Numeric values match exactly after unit/format normalization."
    if field_key in {"gross_weight", "net_weight"} and max(na, nb) > 0:
        pct = abs(na - nb) / max(na, nb)
        if pct <= 0.01:
            return "acceptable_variation", f"Weight variance of {pct*100:.2f}% is within 1% rounding tolerance."
    return "confirmed_mismatch", f"Normalized numeric values differ ({na:g} vs {nb:g})."


_CURRENCY_ALIASES = {
    "₹": "INR", "rs": "INR", "rs.": "INR", "inr": "INR",
    "$": "USD", "us$": "USD", "usd": "USD",
    "€": "EUR", "eur": "EUR",
    "£": "GBP", "gbp": "GBP",
}


def _norm_currency(val: str) -> str:
    cleaned = val.strip().lower()
    return _CURRENCY_ALIASES.get(cleaned, val.strip().upper())


def _compare_text(field_key: str, val_a: str, val_b: str, norm_a: str, norm_b: str) -> Tuple[str, str]:
    if field_key == "currency":
        ca_cur = _norm_currency(norm_a or val_a)
        cb_cur = _norm_currency(norm_b or val_b)
        if ca_cur == cb_cur:
            return "exact_match", f"Currencies match identically after normalization ({ca_cur})."
        return "confirmed_mismatch", f"Currency mismatch detected ('{val_a}' vs '{val_b}')."

    if val_a.strip().lower() == val_b.strip().lower() or (norm_a and norm_b and norm_a.lower() == norm_b.lower()):
        return "exact_match", "Normalized values match identically."

    ca, cb = _clean_text(val_a), _clean_text(val_b)
    if ca == cb:
        return "acceptable_variation", "Values match after normalizing corporate suffixes and punctuation."

    if field_key in {"port_of_loading", "port_of_discharge"}:
        # e.g. "Nhava Sheva, Mumbai" vs "INNSA - Nhava Sheva"
        tokens_a = set(ca.split())
        tokens_b = set(cb.split())
        if tokens_a & tokens_b and (len(tokens_a & tokens_b) >= 1 and (ca in cb or cb in ca)):
            return "acceptable_variation", "Port names share primary terminal/city identifier with formatting differences."
        return "confirmed_mismatch", f"Port mismatch detected ('{val_a}' vs '{val_b}')."

    ratio = difflib.SequenceMatcher(None, ca, cb).ratio()
    if ratio >= 0.86:
        return "acceptable_variation", f"Minor formatting/abbreviation variation ({ratio*100:.0f}% similarity)."
    if ratio >= 0.65:
        return "potential_mismatch", f"Partial textual similarity ({ratio*100:.0f}%) requires human confirmation."
    return "confirmed_mismatch", f"Substantive textual mismatch ('{val_a}' vs '{val_b}')."


def _rule_version_id(db: Session, rule_code: str) -> Optional[str]:
    r = db.query(VerificationRule).filter(VerificationRule.rule_code == rule_code).first()
    if not r:
        return None
    v = db.query(RuleVersion).filter(RuleVersion.rule_id == r.id).order_by(RuleVersion.created_at.desc()).first()
    return v.id if v else None


def run_transaction_verification(db: Session, tx: Transaction, org: Organisation, user_id: Optional[str] = None) -> VerificationJob:
    start = time.perf_counter()

    # Clear prior findings/tasks & pending auto-generated correction drafts for a clean snapshot
    db.query(CorrectionTask).filter(CorrectionTask.transaction_id == tx.id).delete()
    db.query(CorrectionDraft).filter(
        CorrectionDraft.transaction_id == tx.id,
        CorrectionDraft.status == "pending",
    ).delete()
    db.query(DiscrepancyFinding).filter(DiscrepancyFinding.transaction_id == tx.id).delete()

    job = VerificationJob(
        organisation_id=tx.organisation_id,
        transaction_id=tx.id,
        status="running",
        triggered_by=user_id,
    )
    db.add(job)
    db.flush()

    docs = (
        db.query(Document)
        .filter(Document.transaction_id == tx.id, Document.deleted_at.is_(None))
        .all()
    )
    docs_by_cat: Dict[str, Document] = {}
    docs_by_cat_list: Dict[str, List[Document]] = {}
    for d in docs:
        docs_by_cat.setdefault(d.category, d)
        docs_by_cat_list.setdefault(d.category, []).append(d)

    fields_by_doc: Dict[str, Dict[str, ExtractedField]] = {}
    for d in docs:
        flist = db.query(ExtractedField).filter(ExtractedField.document_id == d.id).all()
        fields_by_doc[d.id] = {f.field_key: f for f in flist}

    findings: List[DiscrepancyFinding] = []

    def create_finding(
        *,
        category: str,
        severity: str,
        match_status: str,
        title: str,
        field_name: str,
        doc_a: Optional[Document],
        doc_a_val: Optional[str],
        doc_b: Optional[Document],
        doc_b_val: Optional[str],
        reason: str,
        why_it_matters: str,
        evidence_location: str,
        recommended_action: str,
        rule_code: str,
        rule_reference: str,
        owner_party: str,
    ):
        code = f"TC-DISC-{len(findings) + 1:03d}"
        f = DiscrepancyFinding(
            organisation_id=tx.organisation_id,
            transaction_id=tx.id,
            verification_job_id=job.id,
            rule_version_id=_rule_version_id(db, rule_code),
            discrepancy_code=code,
            category=category,
            severity=severity,
            match_status=match_status,
            title=title,
            field_name=field_name,
            doc_a_id=doc_a.id if doc_a else None,
            doc_a_name=doc_a.category if doc_a else None,
            doc_a_value=doc_a_val,
            doc_b_id=doc_b.id if doc_b else None,
            doc_b_name=doc_b.category if doc_b else None,
            doc_b_value=doc_b_val,
            reason=reason,
            why_it_matters=why_it_matters,
            evidence_location=evidence_location,
            recommended_action=recommended_action,
            rule_reference=rule_reference,
            requires_human_review=True,
            is_demo=tx.is_demo,
        )
        db.add(f)
        db.flush()
        findings.append(f)

        if severity in {"CRITICAL", "HIGH", "MEDIUM", "UNVERIFIED"}:
            task = CorrectionTask(
                organisation_id=tx.organisation_id,
                transaction_id=tx.id,
                finding_id=f.id,
                status="open",
                owner_party=owner_party,
                suggested_resolution=recommended_action,
                checklist=[
                    {"step": f"Inspect source evidence ({evidence_location})", "done": False},
                    {"step": f"Confirm authoritative value with {owner_party}", "done": False},
                    {"step": "Upload amended document or record verified field correction", "done": False},
                ],
            )
            db.add(task)
            if doc_b_val and (doc_a or doc_b):
                target_doc = doc_b or doc_a
                draft = CorrectionDraft(
                    organisation_id=tx.organisation_id,
                    transaction_id=tx.id,
                    document_id=target_doc.id if target_doc else None,
                    finding_id=f.id,
                    field_key=re.sub(r"[^a-z0-9_]", "_", field_name.lower())[:60],
                    field_label=field_name,
                    original_value=doc_b_val if doc_b else doc_a_val,
                    expected_value=doc_a_val or doc_b_val,
                    suggested_value=doc_a_val or recommended_action,
                    edited_value=doc_a_val or recommended_action,
                    explanation=f"{reason} Recommended: {recommended_action}",
                    status="pending",
                )
                db.add(draft)

    # Pairwise cross-document comparison specification
    COMPARISONS = [
        ("Commercial Invoice", "Packing List", [
            ("quantity", "Total Quantity", "CRITICAL", "XDOC-QTY-001", "Customs and buyers reject shipments when invoiced quantities do not reconcile with packed quantities.", "Confirm physical dispatch count and re-issue the inaccurate Commercial Invoice or Packing List.", "Warehouse & Export Documentation Team"),
            ("package_count", "Package / Carton Count", "HIGH", "XDOC-QTY-001", "Package count discrepancy triggers customs examination holds at port of loading or discharge.", "Verify carton tally on Packing List against Commercial Invoice.", "Warehouse Supervisor"),
            ("gross_weight", "Gross Weight", "MEDIUM", "XDOC-QTY-001", "Weight variance affects freight calculation and VGM/customs manifest clearance.", "Verify certified weighbridge slip and align gross weights.", "Freight Forwarder / Packing Team"),
            ("hs_code", "HS Code", "HIGH", "IN-CBIC-HS-002", "Different HS classifications across documents create customs duty and export incentive disputes.", "Confirm 8-digit ITC-HS code with licensed customs broker.", "Customs Broker / Compliance Manager"),
            ("exporter_name", "Exporter / Shipper Name", "HIGH", "XDOC-PARTY-004", "Exporter entity discrepancy causes bank negotiation rejections.", "Align legal exporter name across both documents.", "Export Documentation Executive"),
        ]),
        ("Commercial Invoice", "Bill of Lading", [
            ("port_of_loading", "Port of Loading", "CRITICAL", "XDOC-PORT-003", "Port mismatch invalidates documentary presentation under letters of credit and customs manifests.", "Verify actual port of loading on Bill of Lading and amend invoice if misstated.", "Shipping Line / Documentation Team"),
            ("port_of_discharge", "Port of Discharge", "CRITICAL", "XDOC-PORT-003", "Discharge port discrepancy can misroute cargo or trigger bank refusal.", "Confirm destination port with buyer and request B/L or Invoice correction.", "Freight Forwarder & Export Lead"),
            ("exporter_name", "Shipper / Exporter", "HIGH", "XDOC-PARTY-004", "Shipper identity mismatch creates title and compliance issues.", "Align shipper name between Invoice and Bill of Lading.", "Export Documentation Executive"),
            ("importer_name", "Consignee / Buyer", "HIGH", "XDOC-PARTY-004", "Consignee mismatch delays cargo release at destination port.", "Verify consignee wording per buyer instructions / LC terms.", "Buyer / Documentation Lead"),
            ("package_count", "Package Count", "HIGH", "XDOC-QTY-001", "Manifested packages on B/L must match Commercial Invoice.", "Reconcile manifested package count with carrier.", "Freight Forwarder"),
        ]),
        ("Commercial Invoice", "Purchase Order", [
            ("currency", "Currency", "CRITICAL", "XDOC-VAL-002", "Currency mismatch alters settlement liability and foreign exchange reporting.", "Confirm contract currency with buyer and re-issue invoice if incorrect.", "Finance & Export Sales"),
            ("total_amount", "Total Amount", "CRITICAL", "XDOC-VAL-002", "Invoice total differs from Purchase Order value, risking short payment or buyer dispute.", "Verify unit prices, quantities, and freight/tax additions against PO.", "Finance & Commercial Lead"),
            ("quantity", "Quantity", "HIGH", "XDOC-QTY-001", "Invoiced quantity diverges from ordered quantity without documented partial-shipment amendment.", "Check if partial shipment was authorized by buyer.", "Export Sales / Operations"),
        ]),
        ("Shipping Bill", "Commercial Invoice", [
            ("currency", "FOB Currency", "CRITICAL", "IN-ICEGATE-SB-003", "Currency mismatch between ICEGATE Shipping Bill and Commercial Invoice blocks EDPMS/e-BRC closure.", "Align declared export currency between Shipping Bill and Commercial Invoice.", "Customs Broker & Export Finance"),
            ("total_amount", "FOB / Invoice Value", "CRITICAL", "IN-ICEGATE-SB-003", "Value discrepancy between Shipping Bill and Commercial Invoice triggers customs query and RBI EDPMS hold.", "Reconcile Shipping Bill FOB value with Commercial Invoice total before Let Export Order.", "Customs Broker / Compliance Manager"),
            ("port_of_loading", "Port of Loading", "HIGH", "IN-ICEGATE-SB-003", "Customs port code mismatch invalidates export manifest linkage.", "Verify Indian port code on Shipping Bill against Commercial Invoice.", "Customs Broker"),
            ("exporter_iec", "Exporter IEC", "HIGH", "IN-DGFT-IEC-001", "IEC discrepancy prevents DGFT/ICEGATE shipping bill validation.", "Confirm 10-character IEC matches across customs filing and invoice.", "Compliance Manager"),
            ("hs_code", "ITC-HS Tariff Code", "HIGH", "IN-CBIC-HS-002", "HS tariff mismatch between Shipping Bill and Commercial Invoice causes drawback/duty disputes.", "Verify 8-digit ITC-HS classification across both documents.", "Customs Broker"),
        ]),
        ("Commercial Invoice", "Certificate of Origin", [
            ("exporter_name", "Exporter / Shipper Name", "HIGH", "XDOC-PARTY-004", "Certificate of Origin exporter entity mismatch triggers preferential tariff denial at destination customs.", "Request Chamber of Commerce re-issuance matching Commercial Invoice exporter name.", "Export Documentation Executive"),
            ("importer_name", "Consignee / Buyer", "HIGH", "XDOC-PARTY-004", "Consignee divergence on Certificate of Origin causes customs clearance delays.", "Align consignee name with Commercial Invoice and Buyer details.", "Export Documentation Executive"),
            ("hs_code", "HS Code", "CRITICAL", "IN-CBIC-HS-002", "Origin certificate HS tariff divergence invalidates FTA/preferential duty exemption.", "Reconcile HS tariff heading between Commercial Invoice and Certificate of Origin.", "Compliance Manager"),
            ("quantity", "Quantity", "HIGH", "XDOC-QTY-001", "Quantity discrepancy on Certificate of Origin triggers destination customs inspection.", "Ensure Certificate of Origin reflects exact invoiced quantity.", "Export Documentation Executive"),
            ("port_of_loading", "Port of Loading", "MEDIUM", "XDOC-PORT-003", "Origin certificate port routing differs from Invoice.", "Align port of loading across Invoice and Certificate of Origin.", "Export Documentation Executive"),
        ]),
        ("Commercial Invoice", "Insurance Certificate", [
            ("currency", "Insured Currency", "CRITICAL", "XDOC-VAL-002", "UCP 600 Art. 28(f) requires insurance currency to match the LC / Commercial Invoice currency.", "Endorse Insurance Certificate to match Invoice/LC currency.", "Finance & Insurance Coordinator"),
            ("port_of_discharge", "Insured Destination Port", "HIGH", "XDOC-PORT-003", "Insurance transit coverage must cover at least the invoiced port of discharge.", "Request insurance endorsement covering exact destination port.", "Finance & Insurance Coordinator"),
            ("exporter_name", "Assured / Shipper", "MEDIUM", "XDOC-PARTY-004", "Beneficiary / Assured mismatch can delay bank negotiation.", "Verify assured/endorsement wording against LC & Commercial Invoice.", "Export Documentation Executive"),
        ]),
        ("Packing List", "Bill of Lading", [
            ("package_count", "Package / Carton Count", "CRITICAL", "XDOC-QTY-001", "Manifested carton count on Bill of Lading must match Packing List before customs EGM closure.", "Amend Packing List or request carrier manifest amendment.", "Warehouse & Freight Forwarder"),
            ("gross_weight", "Gross Weight", "HIGH", "XDOC-QTY-001", "SOLAS VGM and B/L gross weight divergence triggers port gate-in hold.", "Reconcile weighbridge VGM against Packing List and B/L gross weight.", "Freight Forwarder"),
            ("container_number", "Container Number", "HIGH", "XDOC-PORT-003", "Container identifier discrepancy blocks port release and customs matching.", "Verify seal & container numbers across Packing List and B/L.", "Shipping Line / Logistics"),
        ]),
    ]

    for cat_a, cat_b, field_specs in COMPARISONS:
        doc_a = docs_by_cat.get(cat_a)
        doc_b = docs_by_cat.get(cat_b)
        if not doc_a or not doc_b:
            continue
        fa_map = fields_by_doc.get(doc_a.id, {})
        fb_map = fields_by_doc.get(doc_b.id, {})
        for field_key, label, base_sev, rule_code, why, action, owner in field_specs:
            fa = fa_map.get(field_key)
            fb = fb_map.get(field_key)
            if not fa or not fb:
                continue
            va = _active_value(fa)
            vb = _active_value(fb)
            if not va or not vb:
                continue

            if field_key in {"quantity", "package_count", "total_amount", "unit_price", "gross_weight", "net_weight"}:
                m_status, reason = _compare_numeric(field_key, va, vb, fa.normalized_value or "", fb.normalized_value or "")
            else:
                m_status, reason = _compare_text(field_key, va, vb, fa.normalized_value or "", fb.normalized_value or "")

            if m_status in {"confirmed_mismatch", "potential_mismatch", "unable_to_verify"}:
                sev = base_sev if m_status == "confirmed_mismatch" else ("MEDIUM" if m_status == "potential_mismatch" else "UNVERIFIED")
                ev = f"{doc_a.filename} (Page {fa.page_number}) vs {doc_b.filename} (Page {fb.page_number})"
                create_finding(
                    category="Documentation inconsistency" if "PORT" not in rule_code else "Shipment information mismatch",
                    severity=sev,
                    match_status=m_status,
                    title=f"{label} Mismatch ({cat_a} vs {cat_b})",
                    field_name=label,
                    doc_a=doc_a,
                    doc_a_val=va,
                    doc_b=doc_b,
                    doc_b_val=vb,
                    reason=reason,
                    why_it_matters=why,
                    evidence_location=ev,
                    recommended_action=action,
                    rule_code=rule_code,
                    rule_reference=f"{rule_code} ({cat_a} vs {cat_b})",
                    owner_party=owner,
                )

    # Flag duplicate core document categories so second uploads are never silently ignored
    for cat_name in {"Commercial Invoice", "Packing List", "Bill of Lading", "Letter of Credit", "Shipping Bill"}:
        cat_docs = docs_by_cat_list.get(cat_name, [])
        if len(cat_docs) > 1:
            create_finding(
                category="Documentation inconsistency",
                severity="MEDIUM",
                match_status="potential_mismatch",
                title=f"Multiple {cat_name} Documents Uploaded ({len(cat_docs)} files)",
                field_name="Document Version Control",
                doc_a=cat_docs[0],
                doc_a_val=cat_docs[0].filename,
                doc_b=cat_docs[1],
                doc_b_val=cat_docs[1].filename,
                reason=f"{len(cat_docs)} documents share category '{cat_name}'. Cross-verification evaluated '{cat_docs[0].filename}' by default.",
                why_it_matters="Multiple versions of the same trade document in a single submission create ambiguity over which version banks and customs should rely on.",
                evidence_location=", ".join(cd.filename for cd in cat_docs),
                recommended_action=f"Remove superseded {cat_name} files or reclassify supporting schedules so only one authoritative {cat_name} remains active.",
                rule_code="XDOC-QTY-001",
                rule_reference="TradeCheck Authoritative Document Uniqueness Check",
                owner_party="Export Documentation Executive",
            )

    # Guard against unreadable / OCR-failed / empty scans falsely achieving verified_ready
    for d in docs:
        doc_field_count = len(fields_by_doc.get(d.id, {}))
        if d.processing_status in {"failed", "needs_ocr_review"} or doc_field_count == 0:
            create_finding(
                category="Unreadable or incomplete scan",
                severity="UNVERIFIED",
                match_status="unable_to_verify",
                title=f"Human Review Required — Unreadable Extraction ({d.filename})",
                field_name="Extraction Readiness",
                doc_a=d,
                doc_a_val=f"status={d.processing_status}, fields={doc_field_count}",
                doc_b=None,
                doc_b_val="Readable trade fields required for automated clearance",
                reason=f"Document '{d.filename}' produced {doc_field_count} extracted fields (status: {d.processing_status}).",
                why_it_matters="Blank, encrypted, or poor-quality scans cannot be cross-checked reliably and must never be marked verified without human review.",
                evidence_location=d.filename,
                recommended_action="Upload a clearer scan/text PDF or enter missing fields manually in the document review workspace.",
                rule_code="XDOC-QTY-001",
                rule_reference="TradeCheck Minimum Extraction Completeness Guard",
                owner_party="Documentation Executive",
            )

    # Check missing core documents
    expected_core = ["Commercial Invoice", "Packing List"]
    if tx.shipment_mode == "sea":
        expected_core.append("Bill of Lading")
    for req_cat in expected_core:
        if req_cat not in docs_by_cat:
            create_finding(
                category="Missing document",
                severity="HIGH",
                match_status="unable_to_verify",
                title=f"Missing Core Trade Document: {req_cat}",
                field_name="Document Completeness",
                doc_a=None,
                doc_a_val="Missing",
                doc_b=None,
                doc_b_val="Required for pre-shipment cross-verification",
                reason=f"No uploaded document was classified as '{req_cat}'.",
                why_it_matters="Cross-document verification cannot confirm quantity, packing, or routing consistency without the complete core document set.",
                evidence_location="Transaction document repository",
                recommended_action=f"Upload the {req_cat} (PDF/image) or manually update an existing document's classification if misclassified.",
                rule_code="XDOC-QTY-001",
                rule_reference="TradeCheck Core Documentary Completeness Check",
                owner_party="Export Documentation Executive",
            )

    # Run LC Intelligence & convert failed LC checks into findings
    lc_record = evaluate_lc_intelligence(db, tx)
    if lc_record and lc_record.checklist_results:
        lc_doc = docs_by_cat.get("Letter of Credit")
        inv_doc = docs_by_cat.get("Commercial Invoice")
        bl_doc = docs_by_cat.get("Bill of Lading") or docs_by_cat.get("Air Waybill")
        for chk in lc_record.checklist_results:
            chk_status = chk.get("status")
            if chk_status in {"fail", "warning"}:
                is_ship = "SHIPDATE" in chk["check_id"] or "POD" in chk["check_id"] or "POL" in chk["check_id"]
                is_warning = chk_status == "warning"
                create_finding(
                    category="Missing document" if chk["check_id"] == "LC-CHK-DOCS" else "LC condition mismatch",
                    severity="HIGH" if is_warning else "CRITICAL",
                    match_status="unable_to_verify" if is_warning else "confirmed_mismatch",
                    title=chk["title"],
                    field_name=chk["title"],
                    doc_a=lc_doc,
                    doc_a_val=lc_record.latest_shipment_date if "SHIPDATE" in chk["check_id"] else (lc_record.expiry_date if "EXPIRY" in chk["check_id"] else (lc_record.port_of_discharge if "POD" in chk["check_id"] else f"{lc_record.currency} {lc_record.max_amount}")),
                    doc_b=bl_doc if is_ship else inv_doc,
                    doc_b_val=chk["detail"],
                    reason=chk["detail"],
                    why_it_matters="Bank documentary examination will raise an LC discrepancy fee or refuse payment unless amended or reconciled prior to presentation.",
                    evidence_location=f"Letter of Credit ({lc_doc.filename if lc_doc else 'LC'}) vs {'Transport Document' if is_ship else 'Commercial Invoice'}",
                    recommended_action="Request LC amendment from applicant/issuing bank or rectify the commercial/shipping document before bank presentation.",
                    rule_code="LC-GEN-001",
                    rule_reference=chk.get("category_reference", "LC Consistency Check (Non-certified general check)"),
                    owner_party="Trade Finance & Compliance Lead",
                )

    # Run India EXIM compliance checks
    exim_checks = evaluate_india_exim_compliance(db, tx, org)

    # Synchronize LC & Shipment deadlines cleanly
    sync_transaction_deadlines(db, tx, user_id=user_id)

    # Check if any prompt injection was flagged on uploaded documents
    for d in docs:
        if d.prompt_injection_flagged:
            create_finding(
                category="Suspicious party information",
                severity="HIGH",
                match_status="potential_mismatch",
                title=f"Untrusted Instruction Pattern Neutralized in {d.filename}",
                field_name="Document Security Sanitization",
                doc_a=d,
                doc_a_val="Sanitized directive pattern detected",
                doc_b=None,
                doc_b_val=None,
                reason="Embedded text matched a prompt-injection pattern and was isolated from AI processing.",
                why_it_matters="Documents containing hidden instruction-like text require manual human inspection.",
                evidence_location=f"{d.filename}",
                recommended_action="Inspect the original document visually to confirm authenticity.",
                rule_code="XDOC-PARTY-004",
                rule_reference="TradeCheck Untrusted Document Security Control",
                owner_party="Compliance Manager",
            )

    # Compute deterministic overall risk & transaction status
    sev_counts = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0, "UNVERIFIED": 0}
    for f in findings:
        sev_counts[f.severity] = sev_counts.get(f.severity, 0) + 1

    if sev_counts["CRITICAL"] > 0:
        tx.risk_level = "CRITICAL"
        tx.verification_status = "action_required"
    elif sev_counts["HIGH"] > 0:
        tx.risk_level = "HIGH"
        tx.verification_status = "review_required"
    elif sev_counts["MEDIUM"] > 0 or sev_counts["UNVERIFIED"] > 0:
        tx.risk_level = "MEDIUM"
        tx.verification_status = "review_required"
    else:
        tx.risk_level = "LOW"
        tx.verification_status = "verified_ready"

    tx.status = "verified" if tx.verification_status == "verified_ready" else "in_review"

    job.status = "completed"
    job.duration_ms = int((time.perf_counter() - start) * 1000)
    job.summary_payload = {
        "documents_evaluated": len(docs),
        "total_findings": len(findings),
        "severity_breakdown": sev_counts,
        "exim_checks_count": len(exim_checks),
        "overall_risk": tx.risk_level,
    }
    db.commit()
    return job


SIDE_BY_SIDE_FIELDS = [
    ("exporter_name", "Exporter / Beneficiary"),
    ("importer_name", "Importer / Applicant / Consignee"),
    ("currency", "Currency"),
    ("total_amount", "Amount / LC Limit"),
    ("quantity", "Quantity"),
    ("package_count", "Package / Carton Count"),
    ("gross_weight", "Gross Weight"),
    ("hs_code", "HS Tariff Code"),
    ("port_of_loading", "Port of Loading"),
    ("port_of_discharge", "Port of Discharge"),
    ("shipment_date", "Shipment / On-Board Date"),
    ("latest_shipment_date", "LC Latest Shipment Date"),
    ("lc_expiry_date", "LC Expiry Date"),
    ("incoterms", "Incoterms"),
    ("lc_number", "LC Reference"),
    ("exporter_iec", "Exporter IEC"),
]


def build_side_by_side_matrix(db: Session, tx_id: str) -> Dict[str, Any]:
    """
    Upgrade 2: Interactive Side-by-Side Comparison Matrix across LC & all uploaded documents.
    Returns strictly observed extracted values, page numbers, and evidence snippets — never invented data.
    """
    docs = (
        db.query(Document)
        .filter(Document.transaction_id == tx_id, Document.deleted_at.is_(None))
        .order_by(Document.created_at.asc())
        .all()
    )
    lc_rec = db.query(LCRecord).filter(LCRecord.transaction_id == tx_id).first()

    doc_field_map: Dict[str, Dict[str, ExtractedField]] = {}
    for d in docs:
        flist = db.query(ExtractedField).filter(ExtractedField.document_id == d.id).all()
        doc_field_map[d.id] = {f.field_key: f for f in flist}

    lc_ref_values: Dict[str, Optional[str]] = {}
    if lc_rec:
        lc_ref_values = {
            "exporter_name": lc_rec.beneficiary,
            "importer_name": lc_rec.applicant,
            "currency": lc_rec.currency,
            "total_amount": f"{lc_rec.max_amount}" if lc_rec.max_amount is not None else None,
            "port_of_loading": lc_rec.port_of_loading,
            "port_of_discharge": lc_rec.port_of_discharge,
            "latest_shipment_date": lc_rec.latest_shipment_date,
            "lc_expiry_date": lc_rec.expiry_date,
            "lc_number": lc_rec.lc_number,
        }

    findings = db.query(DiscrepancyFinding).filter(DiscrepancyFinding.transaction_id == tx_id).all()
    rows: List[Dict[str, Any]] = []

    for field_key, label in SIDE_BY_SIDE_FIELDS:
        cells = []
        values_seen: List[str] = []
        for d in docs:
            f = doc_field_map.get(d.id, {}).get(field_key)
            val = _active_value(f) if f else None
            if val:
                values_seen.append(val)
            cells.append({
                "document_id": d.id,
                "category": d.category,
                "filename": d.filename,
                "value": val,
                "normalized_value": f.normalized_value if f else None,
                "page_number": f.page_number if f else None,
                "confidence_tier": f.confidence_tier if f else None,
                "evidence_snippet": f.evidence_snippet if f else None,
                "corrected": bool(f and f.corrected_value is not None),
            })

        lc_val = lc_ref_values.get(field_key)
        matching_findings = [
            {"id": fn.id, "code": fn.discrepancy_code, "severity": fn.severity, "title": fn.title}
            for fn in findings
            if label.lower() in (fn.field_name or "").lower() or field_key.replace("_", " ") in (fn.title or "").lower()
        ]
        if not values_seen and not lc_val:
            continue

        row_status = "consistent"
        if matching_findings:
            row_status = "mismatch"
        elif len({_clean_text(v) for v in values_seen if v}) > 1:
            row_status = "review"

        rows.append({
            "field_key": field_key,
            "field_label": label,
            "lc_requirement": lc_val,
            "status": row_status,
            "cells": cells,
            "linked_findings": matching_findings,
        })

    return {
        "documents": [
            {"id": d.id, "category": d.category, "filename": d.filename, "page_count": d.page_count}
            for d in docs
        ],
        "rows": rows,
    }
