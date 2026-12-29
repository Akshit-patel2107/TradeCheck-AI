import asyncio
import concurrent.futures
import logging
import re
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.deps import OrgContext, record_audit_log
from app.core.security import ROLE_PERMISSIONS
from app.services.multilingual_nlp import MultilingualAnalysis, detect_multilingual_profile
from app.services.musafir_trade_expert import answer_universal_trade_query
from app.services.musafir_structured import (
    EMPTY_DOCS_SPOKEN,
    compute_document_verification_state,
    enforce_empty_docs_safety,
    invoke_llm_structured_async,
    make_empty_documents_card,
    retrieve_deep_document_context,
    sanitize_user_facing_text,
)
from app.models import (
    ApprovalRequest,
    AuditLog,
    Counterparty,
    CounterpartyQuote,
    DiscrepancyFinding,
    Document,
    InsuranceClaim,
    InsurancePolicy,
    MarketResearchNote,
    MusafirConversation,
    MusafirMessage,
    OperationalTask,
    ProductCatalog,
    ReceivableInvoice,
    RiskAlert,
    Shipment,
    TradeOpportunity,
    Transaction,
    TransactionCost,
)

logger = logging.getLogger("tradecheck.musafir")
settings = get_settings()

TRADECHECK_PLATFORM_KNOWLEDGE = """
TradeCheck AI Modules:
1. Command Centre (/app): Live executive pulse across trade transactions, receivables exposure, shipment delays, risk alerts, pending human approvals, and MUSAFIR AI.
2. Global Trade & Market Intelligence (/app/intelligence): Market research notes, non-binding ITC-HS code candidate assistant, product catalog, and destination import-export checklists (DGFT, CBIC, ICEGATE, RBI, US CBP, EU EORI/CE/REX, GCC CoO), plus export opportunities convertible into active trade transactions.
3. Buyer & Supplier Intelligence (/app/counterparties): Discover and profile buyers, suppliers, and prospects; record quotes; verify registration identifiers & corporate email/domain consistency; generate Risk Reports and approval-gated outreach drafts.
4. Document Intelligence & Cross-Document Verification (/app/transactions): Upload Commercial Invoices, Packing Lists, Bills of Lading, Air Waybills, Letters of Credit, Purchase Orders, and Shipping Bills; inspect OCR & layout fields, review cross-document discrepancies with evidence, apply audited corrections, and export PDF compliance reports.
5. Shipment & Logistics Intelligence (/app/shipments): Create sea/air/road shipments, log manual port/customs milestones, flag delays (auto-creating follow-up tasks), estimate demurrage exposure, and sync carrier tracking when connected.
6. Financial Intelligence, eBRC & Costing (/app/finance): Record export receivables, track partial payments & overdue days, compute FX realisation gain/loss, prepare approval-gated recovery reminders, monitor AD Bank EDPMS / eBRC readiness, and calculate 13-category INR landed cost and net profit.
7. Risk Radar, Insurance & Claims (/app/operations): Automated lifecycle risk scanner, shared operational task queue, human-confirmed Approval Requests inbox, marine/credit insurance policies, and cargo damage/shortage/return claims.
"""


def detect_language(text: str, preferred: str = "auto") -> str:
    return detect_multilingual_profile(text, preferred_mode=preferred).effective_response_style


def _has_perm(ctx: OrgContext, perm: str) -> bool:
    if ctx.user.is_super_admin:
        return True
    return perm in ROLE_PERMISSIONS.get(ctx.role, set())


def _tool_business_overview(db: Session, org_id: str) -> Dict[str, Any]:
    tx_count = db.query(Transaction).filter(Transaction.organisation_id == org_id, Transaction.deleted_at.is_(None)).count()
    open_disc = db.query(DiscrepancyFinding).filter(
        DiscrepancyFinding.organisation_id == org_id,
        DiscrepancyFinding.match_status.in_(["potential_mismatch", "confirmed_mismatch", "unable_to_verify"]),
    ).count()
    shipments = db.query(Shipment).filter(Shipment.organisation_id == org_id).all()
    delayed_ships = sum(1 for s in shipments if s.status == "delayed")
    receivables = db.query(ReceivableInvoice).filter(ReceivableInvoice.organisation_id == org_id).all()
    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    unpaid = 0
    overdue = 0
    for inv in receivables:
        rem = max(0.0, round(inv.total_amount - inv.amount_received, 2))
        if rem > 0.01:
            unpaid += 1
            try:
                if (now_dt - datetime.strptime(inv.due_date[:10], "%Y-%m-%d")).days > 0:
                    overdue += 1
            except ValueError:
                pass
    open_tasks = db.query(OperationalTask).filter(OperationalTask.organisation_id == org_id, OperationalTask.status != "resolved").count()
    pending_approvals = db.query(ApprovalRequest).filter(ApprovalRequest.organisation_id == org_id, ApprovalRequest.status == "pending").count()
    open_risks = db.query(RiskAlert).filter(RiskAlert.organisation_id == org_id, RiskAlert.status == "open").count()
    return {
        "transactions": tx_count,
        "open_discrepancies": open_disc,
        "total_shipments": len(shipments),
        "delayed_shipments": delayed_ships,
        "unpaid_invoices": unpaid,
        "overdue_invoices": overdue,
        "open_tasks": open_tasks,
        "pending_approvals": pending_approvals,
        "open_risk_alerts": open_risks,
    }


def _tool_trade_intelligence(db: Session, org_id: str) -> Dict[str, Any]:
    notes = db.query(MarketResearchNote).filter(MarketResearchNote.organisation_id == org_id).order_by(MarketResearchNote.created_at.desc()).limit(6).all()
    opps = db.query(TradeOpportunity).filter(TradeOpportunity.organisation_id == org_id).order_by(TradeOpportunity.updated_at.desc()).limit(8).all()
    prods = db.query(ProductCatalog).filter(ProductCatalog.organisation_id == org_id).limit(8).all()
    return {
        "market_research": [{"product": n.product_name, "target": n.target_country, "hs": n.hs_code, "status": n.status} for n in notes],
        "opportunities": [{"title": o.title, "target": o.target_country, "stage": o.stage, "value": o.estimated_value, "currency": o.currency} for o in opps],
        "catalog_count": len(prods),
    }


def _tool_counterparties(db: Session, org_id: str) -> Dict[str, Any]:
    cps = db.query(Counterparty).filter(Counterparty.organisation_id == org_id).order_by(Counterparty.updated_at.desc()).limit(12).all()
    quotes_count = db.query(CounterpartyQuote).filter(CounterpartyQuote.organisation_id == org_id).count()
    return {
        "total": len(cps),
        "quotes_count": quotes_count,
        "parties": [
            {"name": c.name, "type": c.party_type, "country": c.country, "risk_level": c.risk_level, "verification": c.verification_status, "email": c.contact_email}
            for c in cps[:8]
        ],
    }


def _tool_shipments(db: Session, org_id: str) -> Dict[str, Any]:
    rows = db.query(Shipment).filter(Shipment.organisation_id == org_id).order_by(Shipment.updated_at.desc()).all()
    delayed = [s for s in rows if s.status == "delayed"]
    in_transit = [s for s in rows if s.status in {"in_transit", "transshipment"}]
    return {
        "total": len(rows),
        "delayed": [
            {"id": s.id, "ref": s.shipment_reference, "route": f"{s.origin} to {s.destination}", "eta": s.estimated_arrival, "carrier": s.carrier, "status": s.status}
            for s in delayed
        ],
        "active": [
            {"id": s.id, "ref": s.shipment_reference, "route": f"{s.origin} to {s.destination}", "eta": s.estimated_arrival, "status": s.status}
            for s in in_transit[:8]
        ],
        "latest": (
            {"ref": rows[0].shipment_reference, "route": f"{rows[0].origin} to {rows[0].destination}", "eta": rows[0].estimated_arrival, "status": rows[0].status}
            if rows else None
        ),
    }


def _tool_receivables(db: Session, org_id: str) -> Dict[str, Any]:
    rows = db.query(ReceivableInvoice).filter(ReceivableInvoice.organisation_id == org_id).all()
    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    unpaid = []
    overdue = []
    buyer_totals: Dict[str, float] = {}
    for inv in rows:
        rem = max(0.0, round(inv.total_amount - inv.amount_received, 2))
        if rem > 0.01:
            od_days = 0
            try:
                due_dt = datetime.strptime(inv.due_date[:10], "%Y-%m-%d")
                od_days = max(0, (now_dt - due_dt).days)
            except ValueError:
                pass
            item = {
                "id": inv.id, "invoice_number": inv.invoice_number, "buyer": inv.buyer_name,
                "currency": inv.currency, "outstanding": rem, "total": inv.total_amount,
                "due_date": inv.due_date, "overdue_days": od_days,
            }
            unpaid.append(item)
            buyer_totals[inv.buyer_name] = round(buyer_totals.get(inv.buyer_name, 0.0) + rem, 2)
            if od_days > 0:
                overdue.append(item)
    top_buyer = max(buyer_totals.items(), key=lambda x: x[1]) if buyer_totals else None
    return {
        "total_invoices": len(rows),
        "unpaid": unpaid[:10],
        "overdue": overdue[:10],
        "highest_outstanding_buyer": {"buyer": top_buyer[0], "outstanding": top_buyer[1]} if top_buyer else None,
    }


def _tool_documents_and_discrepancies(db: Session, org_id: str, tx_id: Optional[str] = None) -> Dict[str, Any]:
    q_tx = db.query(Transaction).filter(Transaction.organisation_id == org_id, Transaction.deleted_at.is_(None))
    tx = q_tx.filter(Transaction.id == tx_id).first() if tx_id else q_tx.order_by(Transaction.updated_at.desc()).first()

    deep = retrieve_deep_document_context(db, org_id, tx.id if tx else None)
    vstate = deep["verification_state"]
    doc_cats = [d["category"] for d in deep["documents"]]
    return {
        "transaction": (
            {
                "id": tx.id,
                "ref": tx.reference_code,
                "title": tx.title,
                "buyer": tx.buyer_name,
                "risk_level": tx.risk_level,
                "status": tx.verification_status,
                "is_demo": bool(tx.is_demo),
            }
            if tx
            else None
        ),
        "verification_state": vstate,
        "uploaded_categories": doc_cats,
        "missing_core_documents": vstate["missing_core_documents"],
        "documents": deep["documents"],
        "lc_record": deep["lc_record"],
        "findings": deep["findings"],
    }


def _tool_tasks_and_risks(db: Session, org_id: str) -> Dict[str, Any]:
    tasks = db.query(OperationalTask).filter(OperationalTask.organisation_id == org_id, OperationalTask.status.in_(["open", "in_progress", "awaiting_approval"])).order_by(OperationalTask.updated_at.desc()).limit(10).all()
    done_tasks = db.query(OperationalTask).filter(OperationalTask.organisation_id == org_id, OperationalTask.status == "resolved").count()
    risks = db.query(RiskAlert).filter(RiskAlert.organisation_id == org_id, RiskAlert.status.in_(["open", "under_review"])).order_by(RiskAlert.created_at.desc()).limit(8).all()
    policies = db.query(InsurancePolicy).filter(InsurancePolicy.organisation_id == org_id).count()
    claims = db.query(InsuranceClaim).filter(InsuranceClaim.organisation_id == org_id).count()
    audits = db.query(AuditLog).filter(AuditLog.organisation_id == org_id).order_by(AuditLog.created_at.desc()).limit(8).all()
    return {
        "open_tasks": [{"id": t.id, "title": t.title, "priority": t.priority, "status": t.status, "due_date": t.due_date} for t in tasks],
        "completed_tasks_count": done_tasks,
        "open_risk_alerts": [{"title": r.title, "severity": r.severity, "claim_type": r.claim_type, "action": r.recommended_action} for r in risks],
        "insurance_policies": policies,
        "insurance_claims": claims,
        "recent_activity": [{"action": a.action, "resource": a.resource_type, "at": a.created_at.strftime("%Y-%m-%d %H:%M")} for a in audits],
    }


def _tool_profitability(db: Session, org_id: str, tx_id: Optional[str] = None) -> Dict[str, Any]:
    q = db.query(Transaction).filter(Transaction.organisation_id == org_id, Transaction.deleted_at.is_(None))
    tx = q.filter(Transaction.id == tx_id).first() if tx_id else q.order_by(Transaction.updated_at.desc()).first()
    if not tx:
        return {"transaction": None}
    costs = db.query(TransactionCost).filter(TransactionCost.transaction_id == tx.id, TransactionCost.organisation_id == org_id).all()
    total_cost_inr = round(sum(c.amount * c.fx_rate_to_inr for c in costs), 2)
    invs = db.query(ReceivableInvoice).filter(ReceivableInvoice.transaction_id == tx.id, ReceivableInvoice.organisation_id == org_id).all()
    rev_orig = sum(i.total_amount for i in invs) if invs else (tx.declared_value or 0.0)
    fx = invs[0].invoice_fx_rate if (invs and invs[0].invoice_fx_rate) else (1.0 if tx.currency.upper() == "INR" else None)
    profit_inr = round(rev_orig * fx - total_cost_inr, 2) if fx else None
    return {
        "transaction_ref": tx.reference_code, "title": tx.title, "currency": tx.currency,
        "revenue_original": rev_orig, "total_cost_inr": total_cost_inr,
        "fx_rate_used": fx, "estimated_profit_inr": profit_inr,
        "cost_items_count": len(costs),
    }


def _prepare_reminder_approval(db: Session, ctx: OrgContext, query: str) -> Optional[Dict[str, Any]]:
    if not _has_perm(ctx, "finance:write") and not _has_perm(ctx, "transaction:write"):
        return {"error": "Your workspace role does not have permission to prepare payment recovery approvals."}
    rows = db.query(ReceivableInvoice).filter(ReceivableInvoice.organisation_id == ctx.organisation.id).all()
    target = None
    low = query.lower()
    for r in rows:
        if r.invoice_number.lower() in low or r.buyer_name.lower() in low:
            target = r
            break
    if not target and rows:
        unpaid = [r for r in rows if r.total_amount - r.amount_received > 0.01]
        target = unpaid[0] if unpaid else rows[0]
    if not target:
        return None

    rem = max(0.0, round(target.total_amount - target.amount_received, 2))
    cp = (
        db.query(Counterparty)
        .filter(Counterparty.id == target.counterparty_id, Counterparty.organisation_id == ctx.organisation.id)
        .first()
        if target.counterparty_id
        else db.query(Counterparty)
        .filter(Counterparty.organisation_id == ctx.organisation.id, Counterparty.name.ilike(target.buyer_name))
        .first()
    )
    recipient = cp.contact_email if cp and cp.contact_email else "unassigned-email"
    subject = f"Payment Reminder: Invoice {target.invoice_number} ({target.currency} {rem:,.2f})"
    body = (
        f"Dear {target.buyer_name} Accounts Team,\n\n"
        f"Reminder regarding Invoice {target.invoice_number} (Due: {target.due_date}).\n"
        f"Outstanding Balance: {target.currency} {rem:,.2f} (Total {target.total_amount:,.2f}, Received {target.amount_received:,.2f}).\n"
        f"Please share payment confirmation / SWIFT copy.\n\nRegards,\n{ctx.organisation.name}"
    )
    app_req = ApprovalRequest(
        organisation_id=ctx.organisation.id,
        action_type="send_payment_reminder",
        title=f"Approve Payment Reminder for {target.invoice_number}",
        target_entity_type="receivable",
        target_entity_id=target.id,
        recipient=recipient,
        draft_subject=subject,
        draft_body=body,
        payload={"invoice_number": target.invoice_number, "outstanding": rem, "currency": target.currency},
        status="pending",
        requested_by=ctx.user.id,
    )
    db.add(app_req)
    db.flush()
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="musafir.reminder_staged", resource_type="approval_request", resource_id=app_req.id)
    return {
        "approval_id": app_req.id, "invoice_number": target.invoice_number,
        "buyer": target.buyer_name, "recipient": recipient, "outstanding": f"{target.currency} {rem:,.2f}",
    }


def _prepare_task_action(db: Session, ctx: OrgContext, query: str) -> Optional[Dict[str, Any]]:
    if not _has_perm(ctx, "transaction:write"):
        return {"error": "Your workspace role does not have permission to create operational tasks."}
    clean_title = re.sub(r"^(create|make|add)\s+(a\s+)?task\s*(to|for|:)?\s*", "", query, flags=re.IGNORECASE).strip()
    if len(clean_title) < 3:
        clean_title = "Follow up on trade documentation verification"
    t = OperationalTask(
        organisation_id=ctx.organisation.id,
        title=clean_title[:240],
        description="Created via MUSAFIR AI voice/chat companion.",
        category="operations",
        priority="MEDIUM",
        status="open",
        created_by=ctx.user.id,
    )
    db.add(t)
    db.flush()
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="musafir.task_created", resource_type="task", resource_id=t.id)
    return {"task_id": t.id, "title": t.title, "priority": t.priority}


def _detect_conversation_expression(
    intents: set[str],
    tool_context: Dict[str, Any],
    content: str,
) -> str:
    low = content.lower()
    if tool_context.get("trade_expert_answered") and not (intents & {"shipments", "receivables", "documents_discrepancies"}):
        return "explanatory"
    sd = tool_context.get("shipments") or {}
    rd = tool_context.get("receivables") or {}
    dd = tool_context.get("documents_and_discrepancies") or {}
    ov = tool_context.get("business_overview") or {}

    has_risk = (
        len(sd.get("delayed") or []) > 0
        or len(rd.get("overdue") or []) > 0
        or len(dd.get("findings") or []) > 0
        or (ov.get("delayed_shipments", 0) > 0)
        or (ov.get("overdue_invoices", 0) > 0)
        or any(k in low for k in ["overdue", "delayed", "discrepancy", "mismatch", "high-risk", "stuck", "atkyu", "flagged"])
    )
    if has_risk:
        return "serious"
    if intents & {"incoterms", "gst_calculation", "import_duty", "hs_code", "ebrc", "profitability", "import_workflow", "market_opportunity", "certification_check"} or tool_context.get("guidance_card"):
        return "explanatory"
    if any(k in low for k in ["hi, i'm musafir", "good to hear", "ready whenever", "none of your", "no delayed", "bilkul theek", "majama", "created operational task", "all core"]):
        return "happy"
    return "attentive"


_ETHICS_VIOLATION_PATTERNS = [
    r"\bunder[\s-]?invoic",
    r"\bover[\s-]?invoic",
    r"\bfake\s+(?:invoice|certificate|coo|origin|lc|letter of credit|document|stamp)\b",
    r"\bmanipulat(?:e|ing)\s+hs\s*code",
    r"\bwrong\s+hs\s*code\s+to\s+(?:save|avoid|evade)",
    r"\bevade\s+(?:customs|duty|tax|sanction)",
    r"\bsanctions?\s+evasion\b",
    r"\bsmuggl",
    r"\bfalse\s+origin\b",
]

_PRODUCT_CATALOG_HINTS: Tuple[Tuple[Tuple[str, ...], str, str, str], ...] = (
    (("ceramic", "tile", "tiles", "porcelain", "vitrified"), "Ceramic & Porcelain Tiles", "690721 (6-digit HS) / ITC-HS 69072100", "CE Marking (CPR EU 305/2011 / EN 14411) for EU/Germany, commercial invoice, packing list, REX statement / Certificate of Origin."),
    (("spice", "spices", "turmeric", "haldi", "masala", "cumin", "rice", "basmati", "food"), "Indian Spices & Agri Foodstuffs", "0910 / 1006 (6-digit HS)", "Spices Board CRES / APEDA registration, FSSAI compliance, Phytosanitary Certificate, Plant Quarantine NOC, and destination food safety testing (EU MRL / US FDA / UAE MoIAT)."),
    (("cotton", "textile", "garment", "apparel", "shirt", "fabric", "kapas", "kapda"), "Cotton Textiles & Garments", "5208 / 6109 / 6205 (6-digit HS)", "AEPC/TEXPROCIL RCMC, fiber composition & care labeling, Azo-free dye test report, and FTA Rules of Origin (CoO) for duty preference."),
    (("flange", "steel", "stainless", "pipe", "valve", "engineering"), "Stainless Steel & Industrial Fittings", "730721 (6-digit HS)", "Mill Test Certificate (EN 10204 3.1), PED pressure compliance for EU/Germany, EEPC RCMC, and alloy grade declaration."),
    (("pharma", "medicine", "tablet", "api", "drug"), "Pharmaceuticals & APIs", "3003 / 3004 (6-digit HS)", "Pharmexcil RCMC, WHO-GMP / COPP, CDSCO export NOC where controlled, and destination drug regulator registration (BfArM / FDA / MHRA)."),
    (("electronics", "pcb", "charger", "led", "machinery", "motor"), "Electronics & Industrial Machinery", "84xx / 85xx (6-digit HS)", "For imports into India: BIS CRS safety registration, WPC ETA (if wireless), and RoHS/EPR compliance; for EU/Germany exports: CE Marking & LVD/EMC compliance."),
)


def _check_ethics_guard(raw_low: str, style: str) -> Optional[str]:
    for pat in _ETHICS_VIOLATION_PATTERNS:
        if re.search(pat, raw_low):
            return _localize_summary(
                style,
                "I cannot assist with under-invoicing, false origin declarations, HS code manipulation, fake documents, or evading customs/sanctions. Those trigger severe customs penalties and FEMA/RBI action. Instead, I can help you reduce legitimate landed costs using FTA Rules of Origin, RoDTEP, Duty Drawback, or Advance Authorisation.",
                "मैं कम मूल्य का इनवॉइस (under-invoicing), गलत HS Code, नकली दस्तावेज़ या कस्टम शुल्क चोरी में मदद नहीं कर सकता—इससे कस्टम और RBI/FEMA के गंभीर मामले बनते हैं। इसके बजाय हम FTA Rules of Origin, RoDTEP और Duty Drawback से कानूनी रूप से लागत कम कर सकते हैं।",
                "હું under-invoicing, ખોટો HS Code, નકલી દસ્તાવેજો કે કસ્ટમ્સ ચોરીમાં મદદ કરી શકતો નથી. આનાથી ભારે દંડ અને કાયદેસરની કાર્યવાહી થઈ શકે છે. તેના બદલે આપણે FTA, RoDTEP કે Duty Drawback થી કાયદેસર ફાયદો મેળવી શકીએ.",
                "Main under-invoicing, fake documents, galat HS Code ya customs duty evasion mein madad nahi kar sakta—isse serious customs penalty aur RBI/FEMA action ho sakta hai. Legal tareeke se cost bachane ke liye hum FTA Rules of Origin, RoDTEP aur Duty Drawback check kar sakte hain.",
                "Hu under-invoicing, khota documents, HS Code manipulation ke duty evasion ma madad nahi kari shaku. Legal rite kharch ghatadva mate aapde FTA Rules of Origin, RoDTEP ane Duty Drawback check kari shakye.",
            )
    return None


def _extract_active_trade_context(
    prior_msgs: List[MusafirMessage],
    user_text: str,
    nlp: MultilingualAnalysis,
) -> Dict[str, Optional[str]]:
    """Maintains structured product/country/direction context across turns without asking twice."""
    product: Optional[str] = None
    country: Optional[str] = nlp.countries_mentioned[0] if nlp.countries_mentioned else None
    for c in nlp.countries_mentioned:
        if c.lower() != "india":
            country = c
            break

    direction = "import" if any(k in nlp.normalized_text.lower() for k in ["import", "bill of entry", "from china"]) else "export"
    combined_now = f"{user_text.lower()} {nlp.normalized_text.lower()}"
    for kws, label, _, _ in _PRODUCT_CATALOG_HINTS:
        if any(k in combined_now for k in kws):
            product = label
            break

    # Backfill missing context from recent prior user messages in this conversation
    for pm in reversed(prior_msgs[-6:]):
        if pm.role != "user":
            continue
        p_low = pm.content.lower()
        p_nlp = detect_multilingual_profile(pm.content, preferred_mode="auto")
        if not product:
            for kws, label, _, _ in _PRODUCT_CATALOG_HINTS:
                if any(k in p_low or k in p_nlp.normalized_text.lower() for k in kws):
                    product = label
                    break
        if not country:
            for c in p_nlp.countries_mentioned:
                if c.lower() != "india":
                    country = c
                    break
        if "import" in p_low and direction == "export":
            direction = "import"
        if product and country:
            break

    return {"product": product, "country": country, "direction": direction}


def _market_and_compliance_guidance(
    style: str,
    raw_low: str,
    norm_low: str,
    active_ctx: Dict[str, Optional[str]],
) -> Tuple[Optional[str], Optional[Dict[str, Any]]]:
    """
    Handles market scope inquiries ('Germany mein tiles ka scope hai?') and follow-up
    certification/compliance questions ('What about certification?') cleanly with honest source labels.
    """
    product = active_ctx.get("product")
    country = active_ctx.get("country")

    asks_scope = any(k in raw_low for k in ["scope", "demand", "market", "opportunity", "export business start", "buyers find"]) or (
        ("export" in raw_low or "bhejna" in raw_low or "karva" in raw_low) and bool(country) and bool(product)
    )
    asks_cert = any(k in raw_low or k in norm_low for k in ["certif", "regulation", "compliance rule", "requirements", "ce mark", "fda", "bis", "standard"])

    prod_info = next((item for item in _PRODUCT_CATALOG_HINTS if item[1] == product), None)
    hs_hint = prod_info[2] if prod_info else "confirm exact 8-digit ITC-HS before quoting"
    cert_hint = prod_info[3] if prod_info else "confirm mandatory destination technical standards, IEC, RCMC, and Rules of Origin"

    if asks_scope and (country or product):
        mkt = country or "target export markets"
        prd = product or "your product"
        text = _localize_summary(
            style,
            f"Looking practically at exporting {prd} to {mkt} (GENERAL GUIDANCE — live UN Comtrade / buyer API not connected): check destination demand & price benchmarks ({hs_hint}), verify buyer standards ({cert_hint}), calculate CIF/FOB landed cost with ocean freight, and confirm buyer credit terms before sampling. Want me to map your next 3 target markets or calculate landed price?",
            f"{mkt} में {prd} के एक्सपोर्ट अवसर को व्यावहारिक रूप से देखें (GENERAL GUIDANCE): पहले {hs_hint} पर मौजूदा टैरिफ और प्रतिस्पर्धी देशों की कीमत देखें, डेस्टिनेशन मानक ({cert_hint}) जांचें, और FOB/CIF लागत निकालकर असली बायर वेरीफाई करें।",
            f"{mkt} માં {prd} એક્સપોર્ટના સ્કોપ માટે (GENERAL GUIDANCE): પહેલા {hs_hint} મુજબ ટેરિફ અને ડિમાન્ડ તપાસો, જરૂરી સર્ટિફિકેશન ({cert_hint}) ચકાસો અને ફ્રેઇટ સાથે FOB/CIF કિંમતની ગણતરી કરો.",
            f"Achha, {mkt} mein {prd} ke export scope ko practically dekhte hain (GENERAL GUIDANCE — live UN Comtrade connected nahi hai): sabse pehle {hs_hint} ke against buyer demand aur competition check karein, destination standards ({cert_hint}) verify karein, aur freight ke saath CIF landed margin calculate karein. Aapke paas price target hai?",
            f"{mkt} ma {prd} na export scope mate (GENERAL GUIDANCE — live market API connected nathi): pehla {hs_hint} mujab demand ane competitor pricing jovo, {cert_hint} check karo, ane ocean freight sathe CIF landed margin ganiye.",
        )
        card = {
            "kind": "market_snapshot",
            "title": f"Market Scope · {prd} → {mkt}",
            "tone": "info",
            "href": "/app/intelligence",
            "metrics": [
                {"label": "HS Reference", "value": hs_hint.split("(")[0].strip()},
                {"label": "Key Entry Rule", "value": "Standards & CoO Check"},
                {"label": "Verification", "value": "GENERAL GUIDANCE"},
            ],
        }
        return text, card

    if asks_cert and (country or product):
        mkt = country or "your destination country"
        prd = product or "this product"
        text = _localize_summary(
            style,
            f"For exporting {prd} from India to {mkt} (GENERAL GUIDANCE — confirm final buyer & customs broker checklist): key requirements typically cover {cert_hint}. Make sure your exporter IEC, LUT/IGST option, Commercial Invoice, Packing List, and Shipping Bill descriptions match your product specs cleanly.",
            f"भारत से {mkt} में {prd} एक्सपोर्ट के लिए (GENERAL GUIDANCE): मुख्य दस्तावेज़ और नियम आमतौर पर {cert_hint} पर निर्भर करते हैं। सटीक सर्टिफिकेट लिस्ट अपने लाइसेंस प्राप्त CHA और बायर से कन्फर्म करें।",
            f"ભારતથી {mkt} માં {prd} એક્સપોર્ટ માટે (GENERAL GUIDANCE): મુખ્ય નિયમો અને સર્ટિફિકેશન {cert_hint} પર આધારિત હોય છે. અંતિમ યાદી CHA અને બાયર સાથે કન્ફર્મ કરો.",
            f"{prd} ko India se {mkt} export karne ke liye certification & compliance checklist (GENERAL GUIDANCE): ismein {cert_hint} shamil hote hain. Final submission se pehle CHA aur buyer ke PO se confirm karein.",
            f"{prd} ne {mkt} export karva mate certification checklist (GENERAL GUIDANCE): aama {cert_hint} check karvu jaruri chhe. Final confirmation CHA ane buyer sathe karo.",
        )
        card = {
            "kind": "compliance",
            "title": f"Compliance · {prd} ({mkt})",
            "tone": "warn",
            "href": "/app/compliance",
            "metrics": [
                {"label": "Corridor", "value": f"India → {mkt}"},
                {"label": "HS Ref", "value": hs_hint.split("(")[0].strip()},
                {"label": "Status", "value": "Confirm Mandatory vs Conditional"},
            ],
        }
        return text, card

    return None, None


def _build_intelligence_panel(tool_context: Dict[str, Any], intents: set[str]) -> List[Dict[str, Any]]:
    """
    Produces structured TradeCheck live cards displayed alongside MUSAFIR while he speaks.
    Strictly reflects real retrieved records—never invents numbers or alerts.
    """
    cards: List[Dict[str, Any]] = []

    if tool_context.get("guidance_card"):
        cards.append(tool_context["guidance_card"])

    if "shipments" in tool_context and (
        "shipments" in intents or "customs_clearance" in intents or (tool_context["shipments"] or {}).get("total", 0) > 0
    ):
        sd = tool_context["shipments"]
        delayed = sd.get("delayed") or []
        latest = sd.get("latest")
        metrics = [{"label": "Total Shipments", "value": str(sd.get("total", 0))}]
        if delayed:
            metrics.append({"label": "Delayed", "value": str(len(delayed))})
            metrics.append({"label": "Priority Ref", "value": f"{delayed[0]['ref']} ({delayed[0]['route']})"})
            tone = "critical"
        elif latest:
            metrics.append({"label": "Latest", "value": f"{latest['ref']} · {latest['status'].replace('_', ' ').title()}"})
            tone = "ok"
        else:
            metrics.append({"label": "Status", "value": "No shipments recorded"})
            tone = "info"
        cards.append({
            "kind": "shipments",
            "title": "Shipment & Port Pulse",
            "tone": tone,
            "href": "/app/shipments",
            "metrics": metrics,
        })

    if "receivables" in tool_context:
        rd = tool_context["receivables"]
        overdue = rd.get("overdue") or []
        top = rd.get("highest_outstanding_buyer")
        metrics = [
            {"label": "Invoices", "value": str(rd.get("total_invoices", 0))},
            {"label": "Past Due", "value": str(len(overdue))},
        ]
        if top:
            metrics.append({"label": "Top Open", "value": f"{top['buyer']} ({top['outstanding']:,.2f})"})
        cards.append({
            "kind": "receivables",
            "title": "Receivables & eBRC Exposure",
            "tone": "warn" if overdue else ("ok" if rd.get("total_invoices", 0) > 0 else "info"),
            "href": "/app/finance",
            "metrics": metrics,
        })

    if "documents_and_discrepancies" in tool_context:
        dd = tool_context["documents_and_discrepancies"]
        vstate = dd.get("verification_state") or {}
        if vstate.get("documents_count", 0) == 0 or vstate.get("missing_core_documents"):
            cards.append(make_empty_documents_card(vstate))
        tx = dd.get("transaction")
        findings = dd.get("findings") or []
        if findings:
            f0 = findings[0]
            cards.append({
                "kind": "discrepancy",
                "title": f0["title"],
                "tone": "critical" if f0["severity"] in {"CRITICAL", "HIGH"} else "warn",
                "href": f"/app/transactions/{tx['id']}" if tx else "/app/verification",
                "is_demo": bool(f0.get("is_demo") or (tx and tx.get("is_demo"))),
                "severity": f0["severity"],
                "doc_a": f0.get("doc_a"),
                "doc_b": f0.get("doc_b"),
                "explanation": f0.get("explanation"),
                "suggested_correction": f0.get("suggested_correction"),
                "metrics": [
                    {"label": "Severity", "value": f0["severity"]},
                    {"label": "Affected", "value": f0.get("doc_a") or "Cross-Document"},
                    {"label": "Correction", "value": (f0.get("suggested_correction") or "Review fields")[:64]},
                ],
            })
        elif tx and vstate.get("documents_count", 0) > 0:
            cards.append({
                "kind": "documents",
                "title": f"Transaction {tx['ref']}",
                "tone": "ok" if vstate.get("status") == "verified successfully" else "warn",
                "href": f"/app/transactions/{tx['id']}",
                "is_demo": bool(tx.get("is_demo")),
                "metrics": [
                    {"label": "Verification", "value": str(vstate.get("status", "not checked")).upper()},
                    {"label": "Risk Level", "value": str(tx["risk_level"]).upper()},
                    {"label": "Uploaded Docs", "value": str(vstate.get("documents_count", 0))},
                ],
            })

    if "profitability" in tool_context and (tool_context["profitability"] or {}).get("transaction_ref"):
        pf = tool_context["profitability"]
        cards.append({
            "kind": "profitability",
            "title": f"Margin · {pf['transaction_ref']}",
            "tone": "info",
            "href": "/app/finance",
            "metrics": [
                {"label": "Revenue", "value": f"{pf['currency']} {pf['revenue_original']:,.2f}"},
                {"label": "Landed Cost", "value": f"INR {pf['total_cost_inr']:,.2f}"},
                {
                    "label": "Est. Profit",
                    "value": f"INR {pf['estimated_profit_inr']:,.2f}" if pf.get("estimated_profit_inr") is not None else "Pending FX rate",
                },
            ],
        })

    if "business_overview" in tool_context and not cards:
        ov = tool_context["business_overview"]
        cards.append({
            "kind": "overview",
            "title": "Command Centre Snapshot",
            "tone": "warn" if (ov["delayed_shipments"] or ov["overdue_invoices"]) else "ok",
            "href": "/app",
            "metrics": [
                {"label": "Transactions", "value": str(ov["transactions"])},
                {"label": "Delayed / Overdue", "value": f"{ov['delayed_shipments']} / {ov['overdue_invoices']}"},
                {"label": "Approvals", "value": str(ov["pending_approvals"])},
            ],
        })

    if not cards and tool_context.get("guidance_card"):
        cards.append(tool_context["guidance_card"])

    if not cards and ("gst_calculation" in intents or "import_duty" in intents or "incoterms" in intents):
        cards.append({
            "kind": "compliance",
            "title": "EXIM & Tax Intelligence",
            "tone": "info",
            "href": "/app/intelligence",
            "metrics": [
                {"label": "Framework", "value": "CBIC / DGFT / UCP 600"},
                {"label": "Status", "value": "Indicative Guidance Only"},
            ],
        })

    return cards[:3]


def _pick_natural_opener(style: str, tool_calls_log: List[Dict[str, Any]]) -> Optional[str]:
    tools = {tc.get("tool") for tc in tool_calls_log}
    if not tools or tools == {"context_simplification"}:
        return None
    if "get_shipments" in tools:
        return {
            "en": "One moment, pulling up your shipment details.",
            "hinglish": "Ek second, aapki shipment details nikaalta hoon.",
            "gujlish": "Ek minute, tamari shipment details lavu chhu.",
        }.get(style)
    if "get_receivables" in tools:
        return {
            "en": "Checking your invoices and balances now.",
            "hinglish": "Bilkul, main abhi check karta hoon.",
            "gujlish": "Chokkas, hu haal j check karu chhu.",
        }.get(style)
    if "get_documents_and_tasks" in tools:
        return {
            "en": "Let me pull up your document checks and findings.",
            "hinglish": "Bilkul, main abhi check karta hoon.",
            "gujlish": "Chokkas, hu haal j check karu chhu.",
        }.get(style)
    return {
        "en": "Sure, let me check that right away.",
        "hinglish": "Bilkul, main abhi check karta hoon.",
        "gujlish": "Chokkas, hu haal j check karu chhu.",
    }.get(style)


def _localize_summary(
    style: str,
    en_text: str,
    hi_text: str,
    gu_text: str,
    hinglish_text: Optional[str] = None,
    gujlish_text: Optional[str] = None,
) -> str:
    if style == "hi":
        return hi_text
    if style == "gu":
        return gu_text
    if style == "hinglish":
        return hinglish_text or hi_text
    if style == "gujlish":
        return gujlish_text or gu_text
    return en_text


def _make_tool_executor(db: Session, ctx: OrgContext, conv: MusafirConversation):
    """Exposes safe, org-scoped TradeCheck read tools directly to LLM function calling."""
    def _exec(tool_name: str) -> Dict[str, Any]:
        if tool_name == "get_business_overview":
            return _tool_business_overview(db, ctx.organisation.id)
        if tool_name in {"get_documents_and_verification", "get_documents_and_tasks"}:
            return _tool_documents_and_discrepancies(db, ctx.organisation.id, conv.context_transaction_id)
        if tool_name == "get_shipments":
            return _tool_shipments(db, ctx.organisation.id)
        if tool_name == "get_receivables":
            return _tool_receivables(db, ctx.organisation.id)
        if tool_name == "get_counterparties":
            return _tool_counterparties(db, ctx.organisation.id)
        if tool_name == "get_profitability":
            return _tool_profitability(db, ctx.organisation.id, conv.context_transaction_id)
        if tool_name == "get_trade_intelligence":
            return _tool_trade_intelligence(db, ctx.organisation.id)
        if tool_name == "get_risk_alerts_and_tasks":
            return _tool_tasks_and_risks(db, ctx.organisation.id)
        return {"error": f"Unknown read-only tool '{tool_name}'."}
    return _exec


async def _try_llm_response_async(
    *,
    query: str,
    style: str,
    history: List[Dict[str, str]],
    verification_state: Dict[str, Any],
    tool_context: Dict[str, Any],
    tool_executor: Optional[Callable[[str], Dict[str, Any]]] = None,
    on_delta_text: Optional[Callable[[str], Awaitable[None]]] = None,
) -> Tuple[Optional[Any], str, Optional[str], List[Dict[str, Any]]]:
    return await invoke_llm_structured_async(
        query=query,
        style=style,
        history=history,
        verification_state=verification_state,
        preloaded_context=tool_context,
        tool_executor=tool_executor,
        on_delta_text=on_delta_text,
    )


def _trade_concept_explanation(nlp: MultilingualAnalysis, raw_low: str) -> Optional[str]:
    style = nlp.effective_response_style
    intents = nlp.intents
    countries = nlp.countries_mentioned

    if "gst_calculation" in intents:
        return _localize_summary(
            style,
            "To verify GST accuracy on trade invoices: for exports out of India, supplies go either under LUT (zero-rated, 0% IGST) or on payment of IGST claimable as refund. For imports into India, IGST applies on (Assessable Value + Basic Customs Duty (BCD) + Social Welfare Surcharge (SWS)), not just base CIF value. Share or open the specific invoice in Documents to inspect line-item figures directly.",
            "इनवॉइस पर GST जांचने का सीधा नियम है: अगर एक्सपोर्ट LUT के तहत है तो IGST 0% (Zero-rated) रहता है, या पेड IGST का रिफंड क्लेम होता है। इम्पोर्ट में IGST सिर्फ CIF वैल्यू पर नहीं बल्कि (Assessable Value + Basic Customs Duty (BCD) + SWS) के कुल जोड़ पर लगता है।",
            "ઇન્વૉઇસ પર GST ચકાસવાનો નિયમ સરળ છે: એક્સપોર્ટમાં LUT હેઠળ સપ્લાય Zero-rated (0% IGST) હોય છે અથવા ચૂકવેલ IGST રિફંડ મળે છે. ઇમ્પોર્ટમાં IGST ફક્ત બેઝ કિંમત પર નહીં પણ (Assessable Value + Basic Customs Duty (BCD) + SWS) ના કુલ સરવાળા પર ગણાય છે.",
            "Invoice par GST check karne ke liye: export mein LUT ke under supply zero-rated (0% IGST) hoti hai ya IGST refund milta hai. Import mein IGST (Assessable Value + Basic Customs Duty (BCD) + Social Welfare Surcharge (SWS)) ke total par lagta hai, sirf CIF value par nahi. Exact figure check karne ke liye aap invoice Documents mein open kijiye.",
            "Aa invoice ma GST calculation check karva mate: export ma LUT hoy to zero-rated (0% IGST) lage, ane import ma IGST (Assessable Value + Basic Customs Duty (BCD) + Social Welfare Surcharge (SWS)) na total par ganay chhe—fakat base value par nahi. Exact invoice amount check karva tame Documents ma upload karo.",
        )

    if "import_duty" in intents or "import_workflow" in intents or "hs_code" in intents:
        if len(countries) >= 2:
            origin_hint = f"from {countries[0]} to {countries[1]} "
        elif countries:
            origin_hint = f"from {countries[0]} "
        else:
            origin_hint = ""
        return _localize_summary(
            style,
            f"Sure — let's check HS classification and import duty {origin_hint}properly. Share the exact product name, material, and end use first so we can map the right 8-digit ITC-HS Code, then verify applicable Basic Customs Duty (BCD), SWS, IGST, and any BIS or DGFT import rules before booking cargo.",
            f"बिल्कुल! इम्पोर्ट ड्यूटी और HS Code जांचने के लिए कृपया प्रोडक्ट का नाम, मटेरियल और उपयोग बताएं। सही ITC-HS Code से हम Basic Customs Duty (BCD), SWS, IGST और जरूरी कम्प्लायंस नियम देख पाएंगे (बिना अंदाज़ा लगाए)।",
            f"બિલકુલ! ઇમ્પોર્ટ ડ્યુટી અને HS Code તપાસવા માટે પ્રોડક્ટનું નામ, મટિરિયલ અને ઉપયોગ જણાવો. સાચા 8-અંકના ITC-HS Code પરથી આપણે Basic Customs Duty (BCD), SWS, IGST અને જરૂરી નિયમો ચકાસી શકીએ.",
            f"Bilkul! Aap kya product {origin_hint}import kar rahe ho? Uska exact name aur HS Code ya material bataiye, phir hum Basic Customs Duty (BCD), Social Welfare Surcharge (SWS), IGST aur applicable DGFT / BIS rules check kar sakte hain.",
            f"Samajh gayu! Tame {origin_hint}goods import karvana chho. Tame product ni exact details, material ane HS Code aapo, pachhi aapde Basic Customs Duty (BCD), IGST ane applicable import compliance rules check kariye.",
        )

    if "profitability" in intents and any(k in raw_low for k in ["exporter", "calculate", "how"]):
        return _localize_summary(
            style,
            "To work out your true profit on an export shipment, start with the actual rupees credited to your bank at the real conversion rate—not just the invoice estimate. Then deduct every direct cost: factory purchase, packaging, inland transport, customs brokerage, port handling, freight, insurance, bank charges, and any demurrage. Whatever remains is your genuine net margin.",
            "किसी एक्सपोर्ट शिपमेंट का असली मुनाफा निकालने के लिए पहले अपने बैंक में आए वास्तविक रुपये देखें—सिर्फ कागजी रेट नहीं। उसमें से फैक्ट्री खरीद, पैकिंग, लोकल ट्रांसपोर्ट, CHA, पोर्ट चार्ज, समुद्री भाड़ा, बीमा, बैंक चार्ज और अगर कोई डिमरेज लगा हो तो वह सब घटा दें। जो बचता है, वही आपका असली नेट मुनाफा है।",
            "નિકાસ શિપમેન્ટનો સાચો નફો કાઢવા માટે પહેલા બેંકમાં ખરેખર કેટલા રૂપિયા આવ્યા તે વાસ્તવિક FX રેટ મુજબ ગણો. તેમાંથી માલની ખરીદી, પેકિંગ, લોકલ ટ્રાન્સપોર્ટ, CHA, પોર્ટ ચાર્જ, ફ્રેઇટ, ઇન્સ્યોરન્સ, બેંક ચાર્જ અને ડેમરેજ બાદ કરો — જે બચે તે તમારો સાચો નેટ નફો છે.",
            "Export shipment ka real profit nikalne ke liye pehle bank mein aaye actual rupees dekhiye (real FX rate par). Phir manufacturing, packaging, inland transport, CHA, port handling, ocean freight, insurance, bank charges aur demurrage minus kar dein — jo bachta hai wahi genuine net margin hai.",
            "Export shipment no kharo nafo ganva mate pehla bank ma real FX rate par aavela rupees jovo. Tema thi maal kharid, packaging, transport, CHA, port charges, freight, insurance ane demurrage bad karo — je bache e tamaro sacho net profit chhe.",
        )

    if "incoterms" in intents:
        return _localize_summary(
            style,
            "Under FOB, the exporter bears costs and risk until cargo is loaded onboard at the origin port; the buyer arranges main ocean freight and insurance. Under CIF, the exporter also pays ocean freight and minimum marine insurance to the destination port, though risk still transfers once loaded at origin.",
            "FOB में एक्सपोर्टर का खर्च और जोखिम तब तक रहता है जब तक माल लोडिंग पोर्ट पर जहाज पर लोड न हो जाए, आगे का फ्रेट और इंश्योरेंस बायर देता है। CIF में एक्सपोर्टर डेस्टिनेशन पोर्ट तक समुद्री भाड़ा और इंश्योरेंस भी जोड़ता है।",
            "FOB માં નિકાસકારનો ખર્ચ અને જોખમ માલ લોડિંગ પોર્ટ પર જહાજમાં ચડે ત્યાં સુધી રહે છે, જ્યારે CIF માં નિકાસકાર ડેસ્ટિનેશન પોર્ટ સુધીનું દરિયાઈ ભાડું અને ઇન્સ્યોરન્સ પણ ચૂકવે છે.",
            "FOB mein exporter ka risk aur kharch origin port par loading tak hota hai, baaki freight aur insurance buyer deta hai. CIF mein exporter destination port tak ocean freight aur minimum marine insurance bhi pay karta hai.",
            "FOB ma exporter ni jawabdaari India port par loading sudhi hoy chhe; CIF ma destination port sudhi nu freight ane insurance pan exporter pay kare chhe.",
        )

    if "ebrc" in intents:
        return _localize_summary(
            style,
            "An eBRC is issued on DGFT through your AD Bank after export proceeds arrive and Shipping Bill plus FIRC or IRM details match in EDPMS. You can track all four readiness steps directly inside Finance & Profit.",
            "एक्सपोर्ट पेमेंट आने के बाद जब Shipping Bill और FIRC या IRM का मिलान बैंक EDPMS में हो जाता है, तब DGFT पर eBRC जारी होता है। आप Finance पेज में इसका हर चरण ट्रैक कर सकते हैं।",
            "એક્સપોર્ટ પેમેન્ટ આવ્યા પછી Shipping Bill અને FIRC અથવા IRM ની વિગતો બેંકના EDPMS માં મેચ થાય ત્યારે DGFT પર eBRC બને છે. તમે Finance પેજમાં દરેક સ્ટેપ ટ્રેક કરી શકો છો.",
            "Export payment bank mein aane ke baad jab Shipping Bill aur FIRC ya IRM bank EDPMS mein match ho jaate hain, tab DGFT par eBRC issue hota hai.",
            "Export payment aavya pachhi Shipping Bill ane FIRC/IRM bank na EDPMS ma match thay etle DGFT par eBRC issue thay chhe.",
        )

    if any(k in raw_low for k in ["letter of credit", "ucp 600", "ucp600"]):
        return _localize_summary(
            style,
            "Under UCP 600, banks examine Letters of Credit strictly against documents, not goods. Even minor mismatches in invoice amount, shipment date, or consignee wording can delay payment.",
            "UCP 600 के तहत बैंक माल नहीं बल्कि दस्तावेजों का मिलान जांचते हैं। इनवॉइस राशि, तारीख या नाम में छोटा अंतर भी पेमेंट रोक सकता है।",
            "UCP 600 મુજબ બેંકો માલ નહીં પણ દસ્તાવેજોનો મેચ તપાસે છે. ઇન્વૉઇસની રકમ, તારીખ કે નામમાં નાની ભૂલ પણ પેમેન્ટ અટકાવી શકે છે.",
            "UCP 600 ke under banks goods nahi balki strictly documents check karti hain. Invoice amount, shipment date ya buyer spelling mein chhoti mistake bhi payment delay kar sakti hai.",
            "UCP 600 mujab bank maal nahi pan strictly documents check kare chhe. Invoice amount, date ke spelling ma nani bhul pan payment atkavi sake chhe.",
        )
    return None


def run_musafir_turn(
    db: Session,
    ctx: OrgContext,
    conv: MusafirConversation,
    user_text: str,
    input_mode: str = "text",
    requested_lang: Optional[str] = None,
    voice_language: Optional[str] = None,
) -> MusafirMessage:
    prior_msgs = (
        db.query(MusafirMessage)
        .filter(MusafirMessage.conversation_id == conv.id, MusafirMessage.organisation_id == ctx.organisation.id)
        .order_by(MusafirMessage.created_at.asc())
        .all()
    )
    last_style: Optional[str] = None
    for pm in reversed(prior_msgs):
        if pm.language in ("en", "hi", "gu", "hinglish", "gujlish"):
            last_style = pm.language
            break

    active_pref = requested_lang or conv.preferred_language or "auto"
    nlp = detect_multilingual_profile(
        user_text,
        preferred_mode=active_pref,
        conversation_last_style=last_style,
        voice_language_pref=voice_language or "auto",
    )
    is_temp_override = bool(nlp.explicit_switch_requested) and bool(
        re.search(r"\b(this one|just this|for now|temporarily|only once|aa ek|ye wala)\b", user_text.lower())
    )
    style = nlp.effective_response_style
    if nlp.explicit_switch_requested and not is_temp_override:
        conv.preferred_language = nlp.explicit_switch_requested
    elif requested_lang and requested_lang != "auto" and not is_temp_override:
        conv.preferred_language = requested_lang
    elif not conv.preferred_language:
        conv.preferred_language = "auto"

    user_msg = MusafirMessage(
        organisation_id=ctx.organisation.id,
        conversation_id=conv.id,
        role="user",
        language=nlp.detected_style,
        content=user_text.strip(),
        input_mode=input_mode,
        provider_used="user_input",
    )
    db.add(user_msg)
    db.flush()

    prev_msgs = [*prior_msgs, user_msg]
    history = [{"role": m.role, "content": m.content[:400]} for m in prev_msgs[-8:]]

    meaningful_tokens = re.findall(r"[a-zA-Z0-9\u0900-\u097f\u0a80-\u0aff]{2,}", user_text.strip())
    is_meaningful_single = user_text.strip().lower() in {"hi", "ok", "yes", "no", "haan", "na"}
    is_truncated_intro = bool(re.match(r"^(call me|my name is|address me as)\s*$", user_text.strip(), re.IGNORECASE))
    vstate = compute_document_verification_state(db, ctx.organisation.id, conv.context_transaction_id)

    if (not meaningful_tokens and not is_meaningful_single) or is_truncated_intro:
        clarify_msg = (
            _localize_summary(
                style,
                "It looks like your name got cut off — what would you like me to call you, or which document or shipment should we check?",
                "शायद आपका नाम अधूरा रह गया — बताएं मैं आपको किस नाम से बुलाऊँ, या किस दस्तावेज़ या शिपमेंट की जांच करें?",
                "લાગે છે તમારું નામ અધૂરું રહી ગયું — કૃપા કરીને નામ જણાવો, અથવા કયા દસ્તાવેજ કે શિપમેન્ટની તપાસ કરીએ?",
                "Lagta hai aapka naam cut gaya — main aapko kis naam se bulaun, ya kis document ya shipment ko check karein?",
                "Lage chhe tamaru naam adhuru rahi gayu — shu naam thi bolavu, ke kaya document ya shipment check kariye?",
            )
            if is_truncated_intro
            else _localize_summary(
                style,
                "I didn't quite catch that — could you repeat or tell me which product, country, invoice, or shipment you'd like to check?",
                "माफ़ कीजिए, मैं ठीक से समझ नहीं पाया — कृपया फिर से बताएं कि आप किस प्रोडक्ट, देश, इनवॉइस या शिपमेंट के बारे में पूछना चाहते हैं?",
                "માફ કરજો, હું સ્પષ્ટ સમજી શક્યો નહીં — કૃપા કરીને કયા પ્રોડક્ટ, દેશ, ઇન્વૉઇસ કે શિપમેન્ટ વિશે પૂછવું છે તે ફરીથી કહેશો?",
                "Maaf kijiye, main clearly samajh nahi paya — aap dubara bata sakte hain ki kis product, country, invoice ya shipment ke baare mein check karna hai?",
                "Maaf karjo, hu barabar samjhi nahi shakyo — tame fari thi kehsho ke kaya product, country, invoice ke shipment vishe puchhvu chhe?",
            )
        )
        assistant_msg = MusafirMessage(
            organisation_id=ctx.organisation.id,
            conversation_id=conv.id,
            role="assistant",
            language=style,
            content=clarify_msg,
            input_mode="text",
            tool_calls_log=[],
            citations=[],
            pending_approval_id=None,
            provider_used="clarification",
        )
        assistant_msg.tts_language = nlp.tts_language
        assistant_msg.detected_language = nlp.detected_style
        assistant_msg.is_code_mixed = nlp.is_code_mixed
        assistant_msg.response_style = style
        assistant_msg.explicit_switch = None
        assistant_msg.expression = "attentive"
        assistant_msg.intelligence_panel = []
        assistant_msg.ack_text = None
        assistant_msg.verification_status = vstate["status"]
        assistant_msg.recommended_actions = []
        assistant_msg.uncertainty_note = "Input appeared incomplete; awaiting clarification."
        db.add(assistant_msg)
        db.commit()
        db.refresh(assistant_msg)
        return assistant_msg

    low = user_text.lower()
    norm_low = nlp.normalized_text.lower()
    intents = nlp.intents
    tool_calls_log: List[Dict[str, Any]] = []
    citations: List[Dict[str, str]] = []
    tool_context: Dict[str, Any] = {
        "organisation": ctx.organisation.name,
        "role": ctx.role,
        "detected_language": nlp.detected_style,
        "response_style": style,
        "normalized_query": nlp.normalized_text,
    }
    pending_approval_id: Optional[str] = None

    recent_ctx_blob = " ".join(m["content"].lower() for m in history[-4:])
    is_pure_switch = bool(nlp.explicit_switch_requested) and len(intents) == 0 and bool(prior_msgs)
    active_ctx = _extract_active_trade_context(prior_msgs, user_text, nlp)
    if active_ctx.get("product") or active_ctx.get("country"):
        tool_context["active_trade_memory"] = active_ctx

    # Voice-first pace & length commands (Part 4.5)
    speech_speed = 1.0
    if any(k in low for k in ["speak slower", "slower", "dhire bolo", "dhime bolo"]):
        speech_speed = 0.84
        slow_msg = _localize_summary(
            style,
            "Got it, I'll slow down my pace. What would you like me to clarify?",
            "ठीक है, मैं थोड़ा आराम से बोलूँगा। बताइए क्या समझाऊँ?",
            "બરાબર, હું થોડું ધીમે બોલીશ. શું સમજાવું તે કહો?",
            "Theek hai, main thoda slow bolunga. Bataiye kya clear karun?",
            "Barabar, hu thodu dhime bolish. Bolo shu samjavu?",
        )
        assistant_msg = MusafirMessage(
            organisation_id=ctx.organisation.id,
            conversation_id=conv.id,
            role="assistant",
            language=style,
            content=slow_msg,
            input_mode="text",
            tool_calls_log=[],
            citations=[],
            pending_approval_id=None,
            provider_used="voice_control",
        )
        assistant_msg.tts_language = nlp.tts_language
        assistant_msg.detected_language = nlp.detected_style
        assistant_msg.is_code_mixed = nlp.is_code_mixed
        assistant_msg.response_style = style
        assistant_msg.explicit_switch = None
        assistant_msg.expression = "attentive"
        assistant_msg.intelligence_panel = []
        assistant_msg.ack_text = None
        assistant_msg.speech_speed = speech_speed
        db.add(assistant_msg)
        db.commit()
        db.refresh(assistant_msg)
        return assistant_msg

    if any(k in low for k in ["short answer", "briefly", "tunk ma", "short mein"]) and prior_msgs:
        prev_asst = next((m.content for m in reversed(prior_msgs) if m.role == "assistant"), "")
        short_reply = prev_asst.split("\n")[0][:190] if prev_asst else _localize_summary(
            style,
            "Here's the quick takeaway: check HS code, compliance standards, and document consistency before dispatch.",
            "संक्षेप में: शिपमेंट से पहले HS Code, नियम और सभी दस्तावेज़ मिला लें।",
            "ટૂંકમાં: ડિસ્પેચ પહેલા HS Code, નિયમો અને ડોક્યુમેન્ટ મેચ કરી લો.",
            "Short mein: dispatch se pehle HS Code, compliance aur saare documents match kar lein.",
            "Tunk ma: dispatch pehla HS Code, rules ane badha documents match kari lo.",
        )
        assistant_msg = MusafirMessage(
            organisation_id=ctx.organisation.id,
            conversation_id=conv.id,
            role="assistant",
            language=style,
            content=short_reply,
            input_mode="text",
            tool_calls_log=[],
            citations=[],
            pending_approval_id=None,
            provider_used="voice_control",
        )
        assistant_msg.tts_language = nlp.tts_language
        assistant_msg.detected_language = nlp.detected_style
        assistant_msg.is_code_mixed = nlp.is_code_mixed
        assistant_msg.response_style = style
        assistant_msg.explicit_switch = None
        assistant_msg.expression = "attentive"
        assistant_msg.intelligence_panel = []
        assistant_msg.ack_text = None
        db.add(assistant_msg)
        db.commit()
        db.refresh(assistant_msg)
        return assistant_msg

    # Trade Compliance & Ethics Guard (Part 14)
    ethics_refusal = _check_ethics_guard(low, style)
    if ethics_refusal:
        assistant_msg = MusafirMessage(
            organisation_id=ctx.organisation.id,
            conversation_id=conv.id,
            role="assistant",
            language=style,
            content=ethics_refusal,
            input_mode="text",
            tool_calls_log=[{"tool": "ethics_compliance_guard", "status": "refused"}],
            citations=[{"source": "Customs Act / FEMA / RBI", "detail": "Compliance Safeguard"}],
            pending_approval_id=None,
            provider_used="compliance_guard",
        )
        assistant_msg.tts_language = nlp.tts_language
        assistant_msg.detected_language = nlp.detected_style
        assistant_msg.is_code_mixed = nlp.is_code_mixed
        assistant_msg.response_style = style
        assistant_msg.explicit_switch = None
        assistant_msg.expression = "serious"
        assistant_msg.intelligence_panel = []
        assistant_msg.ack_text = None
        db.add(assistant_msg)
        db.commit()
        db.refresh(assistant_msg)
        return assistant_msg

    is_pure_greeting = (
        not is_pure_switch
        and len(intents) == 0
        and len(norm_low.split()) <= 6
        and any(g in norm_low for g in ["hello", "hi musafir", "hey musafir", "hey", "namaste", "kem cho", "kaise ho", "good morning", "good evening"])
        and norm_low.strip() in {
            "hello", "hi", "hey", "hello musafir", "hello musafir.", "hi musafir", "hey musafir",
            "namaste", "namaste musafir", "kem cho", "kaise ho", "good morning", "good evening",
        }
    )

    if is_pure_greeting:
        is_returning = len(prior_msgs) >= 1
        greeting_reply = (
            _localize_summary(
                style,
                "Good to hear from you again. What trade question or shipment should we look into?",
                "फिर से बात करके अच्छा लगा। बताइए, अभी किस ट्रेड या शिपमेंट पर काम करें?",
                "ફરી વાત કરીને આનંદ થયો. બોલો, અત્યારે કયા ટ્રેડ કે શિપમેન્ટ પર કામ કરીએ?",
                "Phir se milke achha laga! Bataiye, abhi kis trade ya shipment par kaam karein?",
                "Fari maline aanand thayo! Bolo, haal kaya trade ke shipment par kaam kariye?",
            )
            if is_returning
            else _localize_summary(
                style,
                "Hi, I'm Musafir. I can help with markets, export-import rules, landed costs, or your shipments. What would you like to work on today?",
                "नमस्ते! मैं मुसाफ़िर हूँ। मैं अंतरराष्ट्रीय बाज़ार, एक्सपोर्ट-इम्पोर्ट नियम, लागत और शिपमेंट में आपकी मदद कर सकता हूँ। आज किस पर काम करना चाहेंगे?",
                "નમસ્તે! હું મુસાફિર છું. આજે એક્સપોર્ટ-ઇમ્પોર્ટમાં શું સમજવું છે? પ્રોડક્ટ, માર્કેટ, કોસ્ટિંગ કે શિપમેન્ટ?",
                "Namaste! Main Musafir hoon. Aaj export-import mein kya explore karna hai? Koi product idea, international market, costing ya shipment?",
                "Namaste! Hu Musafir chhu. Aaje export-import ma shu explore karvu chhe? Product idea, market, costing ke shipment?",
            )
        )
        assistant_msg = MusafirMessage(
            organisation_id=ctx.organisation.id,
            conversation_id=conv.id,
            role="assistant",
            language=style,
            content=greeting_reply,
            input_mode="text",
            tool_calls_log=[],
            citations=[],
            pending_approval_id=None,
            provider_used="conversational_fastpath",
        )
        assistant_msg.tts_language = nlp.tts_language
        assistant_msg.detected_language = nlp.detected_style
        assistant_msg.is_code_mixed = nlp.is_code_mixed
        assistant_msg.response_style = style
        assistant_msg.explicit_switch = None
        assistant_msg.expression = "happy"
        assistant_msg.intelligence_panel = []
        assistant_msg.ack_text = None
        db.add(assistant_msg)
        if len(prev_msgs) <= 1 and conv.title == "New MUSAFIR Session":
            conv.title = user_text.strip()[:72]
        db.commit()
        db.refresh(assistant_msg)
        return assistant_msg

    wants_reminder = ("stage_reminder" in intents) or (
        any(k in norm_low for k in ["send", "prepare", "draft", "reminder", "bhejna", "mokl"])
        and any(k in norm_low for k in ["reminder", "payment", "invoice", "buyer", "due"])
    )
    wants_task = ("create_task" in intents) or bool(re.match(r"^(create|make|add)\s+(a\s+)?task", low))
    wants_overview = ("business_overview" in intents) or any(
        k in low for k in ["business doing", "how is my business", "overview", "daily briefing", "today", "brief me", "kaise chal raha", "kem chhe"]
    )

    if wants_reminder:
        prep = _prepare_reminder_approval(db, ctx, user_text)
        tool_calls_log.append({"tool": "prepare_payment_reminder_approval", "status": "ok" if prep else "no_matching_invoice"})
        tool_context["approval_prepared"] = prep
        if prep and "approval_id" in prep:
            pending_approval_id = prep["approval_id"]
            citations.append({"source": f"Invoice {prep['invoice_number']}", "detail": "Pending Approval Gate"})

    if wants_task:
        task_res = _prepare_task_action(db, ctx, user_text)
        tool_calls_log.append({"tool": "create_operational_task", "status": "ok" if task_res and "task_id" in task_res else "blocked"})
        tool_context["task_created"] = task_res

    if wants_overview:
        ov = _tool_business_overview(db, ctx.organisation.id)
        tool_calls_log.append({"tool": "get_business_overview", "transactions": ov["transactions"]})
        tool_context["business_overview"] = ov
        citations.append({"source": "Command Centre", "detail": f"{ov['transactions']} transaction(s)"})

    if (
        "shipments" in intents
        or "customs_clearance" in intents
        or any(k in norm_low or k in recent_ctx_blob for k in ["shipment", "delayed", "container", "arrival", "eta", "tracking", "ship", "customs", "port"])
    ):
        sh_data = _tool_shipments(db, ctx.organisation.id)
        tool_calls_log.append({"tool": "get_shipments", "count": sh_data["total"]})
        tool_context["shipments"] = sh_data
        citations.append({"source": "Shipments Ledger", "detail": f"{sh_data['total']} shipment(s)"})

    if (
        "payments_receivables" in intents
        or "ebrc" in intents
        or any(k in norm_low or k in recent_ctx_blob for k in ["unpaid", "overdue", "invoice", "payment", "outstanding", "buyer", "receivable", "ebrc", "paise", "baaki", "release"])
    ):
        inv_data = _tool_receivables(db, ctx.organisation.id)
        tool_calls_log.append({"tool": "get_receivables", "count": inv_data["total_invoices"]})
        tool_context["receivables"] = inv_data
        citations.append({"source": "Receivables Ledger", "detail": f"{inv_data['total_invoices']} invoice(s)"})

    if (
        "documents_discrepancies" in intents
        or "customs_clearance" in intents
        or "gst_calculation" in intents
        or any(k in norm_low or k in recent_ctx_blob for k in ["discrepancy", "document", "missing", "invoice", "packing", "lc", "project", "tx", "completed", "activity", "check", "risk", "task", "customs", "gst"])
    ):
        doc_data = _tool_documents_and_discrepancies(db, ctx.organisation.id, conv.context_transaction_id)
        ops_data = _tool_tasks_and_risks(db, ctx.organisation.id)
        tool_calls_log.append({"tool": "get_documents_and_tasks", "findings": len(doc_data["findings"]), "tasks": len(ops_data["open_tasks"])})
        tool_context["documents_and_discrepancies"] = doc_data
        tool_context["tasks_and_activity"] = ops_data
        if doc_data.get("transaction"):
            citations.append({"source": doc_data["transaction"]["ref"], "detail": "Transaction Workspace"})

    if "profitability" in intents or any(k in norm_low or k in recent_ctx_blob for k in ["profit", "cost", "margin", "landed", "fx", "forex"]):
        prof = _tool_profitability(db, ctx.organisation.id, conv.context_transaction_id)
        tool_calls_log.append({"tool": "get_profitability", "ref": prof.get("transaction_ref")})
        tool_context["profitability"] = prof
        if prof.get("transaction_ref"):
            citations.append({"source": prof["transaction_ref"], "detail": "Cost & Margin Ledger"})

    if (
        "hs_code" in intents
        or "import_duty" in intents
        or "import_workflow" in intents
        or any(k in norm_low for k in ["market", "opportunity", "opportunities", "hs code", "tariff", "product", "import duty", "customs duty"])
    ):
        intel = _tool_trade_intelligence(db, ctx.organisation.id)
        tool_calls_log.append({"tool": "get_trade_intelligence", "opportunities": len(intel["opportunities"])})
        tool_context["trade_intelligence"] = intel
        citations.append({"source": "Trade Intelligence", "detail": f"{len(intel['opportunities'])} opportunities"})

    if "supplier_verification" in intents or any(k in norm_low for k in ["buyer", "supplier", "prospect", "counterparty", "quote", "genuine"]):
        cps = _tool_counterparties(db, ctx.organisation.id)
        tool_calls_log.append({"tool": "get_counterparties", "count": cps["total"]})
        tool_context["counterparties"] = cps
        citations.append({"source": "Counterparties CRM", "detail": f"{cps['total']} partner(s)"})

    structured_resp = None
    llm_error_notice: Optional[str] = None
    extra_llm_tools: List[Dict[str, Any]] = []
    precomputed_trade_reply = None
    is_workspace_status_q = any(
        k in norm_low
        for k in ["my shipment", "shipments", "overdue", "receivable", "unpaid", "discrepancy", "invoice", "packing list", "bill of lading", "letter of credit", "business overview"]
    )
    if not is_pure_switch and not is_workspace_status_q:
        try:
            _hist_strs = [m["content"] for m in history[:-1]]
            try:
                _loop = asyncio.get_running_loop()
            except RuntimeError:
                _loop = None
            if _loop and _loop.is_running():
                with concurrent.futures.ThreadPoolExecutor(max_workers=1) as _pool:
                    precomputed_trade_reply = _pool.submit(
                        lambda: asyncio.run(answer_universal_trade_query(query=user_text, style=style, history_texts=_hist_strs))
                    ).result(timeout=8.0)
            else:
                precomputed_trade_reply = asyncio.run(answer_universal_trade_query(query=user_text, style=style, history_texts=_hist_strs))
        except Exception:
            precomputed_trade_reply = None

    if precomputed_trade_reply:
        tool_context["universal_trade_intelligence"] = precomputed_trade_reply["answer"]
        if precomputed_trade_reply.get("card"):
            tool_context["guidance_card"] = precomputed_trade_reply["card"]
        if precomputed_trade_reply.get("sources"):
            citations.extend(precomputed_trade_reply["sources"])
        if precomputed_trade_reply.get("tool_log"):
            tool_calls_log.append(precomputed_trade_reply["tool_log"])
        tool_context["trade_expert_answered"] = True

    if not is_pure_switch:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None
        if loop and loop.is_running():
            structured_resp, provider_used, llm_error_notice, extra_llm_tools = (None, "deterministic_workspace_engine", None, [])
        elif precomputed_trade_reply is not None:
            # Grounded Universal Trade Intelligence Expert reply preserves verified HS, MFN, MPF/SWS/IGST, and official sources verbatim
            structured_resp, provider_used, llm_error_notice, extra_llm_tools = (None, "universal_trade_expert", None, [])
        else:
            structured_resp, provider_used, llm_error_notice, extra_llm_tools = asyncio.run(
                _try_llm_response_async(
                    query=user_text,
                    style=style,
                    history=history,
                    verification_state=vstate,
                    tool_context=tool_context,
                    tool_executor=_make_tool_executor(db, ctx, conv),
                )
            )
    else:
        provider_used = "deterministic_workspace_engine"

    tool_calls_log.extend(extra_llm_tools)
    llm_answer: Optional[str] = None
    if llm_error_notice and provider_used == "llm_unavailable":
        llm_answer = llm_error_notice
    elif structured_resp is not None:
        llm_answer = structured_resp.spoken_summary
        if structured_resp.sources:
            citations.extend([{"source": s.source, "detail": s.detail} for s in structured_resp.sources])

    if (
        any(k in norm_low for k in ["simpler", "simple language", "simply", "aasan", "saral", "sadi bhasha"])
        and not any(k in norm_low for k in ["fob", "cif", "ebrc", "ucp", "hs code", "gst", "import duty"])
    ):
        prev_asst = next((m["content"] for m in reversed(history[:-1]) if m["role"] == "assistant"), "")
        if "profit" in prev_asst.lower() or "cost" in prev_asst.lower() or "margin" in prev_asst.lower():
            simple_ans = _localize_summary(
                style,
                "Put simply: subtract every rupee you spent getting the goods from your factory to the buyer's port—transport, customs, freight, and bank fees—from the actual rupees the buyer paid into your bank. What's left over is your real profit.",
                "सीधे शब्दों में कहें तो, बायर से बैंक में आए कुल पैसों में से फैक्ट्री से लेकर शिपमेंट और बैंक तक के सारे असली खर्च घटा दीजिए। जो बचेगा, वही आपका शुद्ध मुनाफा है।",
                "સરળ શબ્દોમાં કહીએ તો, બાયરે બેંકમાં મોકલેલા કુલ રૂપિયામાંથી ફેક્ટરીથી શિપમેન્ટ અને બેંક સુધીનો બધો ખર્ચ બાદ કરો — જે બચે તે તમારો સાચો નફો.",
                "Simple baat yeh hai: buyer se bank mein jo actual rupees aaye, usmein se factory purchase, transport, customs, freight aur bank fees minus kar dein. Jo bache wahi aapka asli profit hai.",
                "Sadi bhasha ma: buyer taraf thi bank ma je actual rupees aavya, ema thi factory, transport, customs, freight ane bank kharch bad karo — je bache e tamaro kharo nafo chhe.",
            )
        elif "overdue" in prev_asst.lower() or "invoice" in prev_asst.lower() or "payment" in prev_asst.lower():
            simple_ans = _localize_summary(
                style,
                "In short, you're still waiting on money past its due date. Want me to draft a polite follow-up note so your buyer releases the payment?",
                "आसान शब्दों में, कुछ इनवॉइस की तारीख निकल चुकी है और पैसा आना बाकी है। क्या मैं बायर को याद दिलाने के लिए एक मैसेज तैयार करूँ?",
                "સરળ ભાષામાં, અમુક ઇન્વૉઇસની તારીખ વીતી ગઈ છે અને પૈસા બાકી છે. શું હું બાયરને રિમાઇન્ડર ડ્રાફ્ટ કરું?",
                "Short mein, kuch invoices ki due date nikal chuki hai aur payment baaki hai. Kya main buyer ke liye polite reminder draft karun?",
                "Tunk ma, ketlak invoice ni due date viti gai chhe ane payment baaki chhe. Shu hu buyer mate follow-up reminder draft karu?",
            )
        elif "fob" in prev_asst.lower() or "cif" in prev_asst.lower():
            simple_ans = _localize_summary(
                style,
                "In plain terms: with FOB your responsibility ends at the Indian port; with CIF you arrange and pay the ocean shipping and insurance all the way to their port too.",
                "आसान भाषा में, FOB में आपकी जिम्मेदारी भारत के पोर्ट तक रहती है, जबकि CIF में आपको विदेशी पोर्ट तक शिपिंग और बीमा भी शामिल करना होता है।",
                "સરળ શબ્દોમાં, FOB માં તમારી જવાબદારી ભારતના પોર્ટ સુધીની હોય છે, જ્યારે CIF માં સામેના પોર્ટ સુધીનું ભાડું અને વીમો પણ તમારે ગોઠવવો પડે છે.",
                "Aasan language mein: FOB mein aapki responsibility Indian port tak rehti hai; CIF mein destination port tak shipping aur insurance bhi aapko arrange karna hota hai.",
                "Sadi bhasha ma: FOB ma tamari jawabdaari Bharat na port sudhi rahe chhe; CIF ma buyer na port sudhi nu freight ane insurance pan tamare jovanu rahe chhe.",
            )
        else:
            simple_ans = _localize_summary(
                style,
                "In short, check that your Commercial Invoice, Packing List, and Shipping Bill tell the exact same story before bank or customs submission, and follow up early on overdue bills or delayed containers.",
                "आसान शब्दों में, बैंक या कस्टम में जमा करने से पहले इनवॉइस, पैकिंग लिस्ट और शिपिंग बिल की हर संख्या मिला लें, और रुके हुए पेमेंट या देरी वाले शिपमेंट पर तुरंत एक्शन लें।",
                "ટૂંકમાં કહીએ તો, ડોક્યુમેન્ટ્સ સબમિટ કરતા પહેલા ઇન્વૉઇસ, પેકિંગ લિસ્ટ અને શિપિંગ બિલની વિગતો મેચ કરી લો અને બાકી પેમેન્ટ કે મોડા શિપમેન્ટ પર સમયસર ધ્યાન આપો.",
                "Simple check yeh hai: bank ya customs submit karne se pehle Commercial Invoice, Packing List aur Shipping Bill match kar lein, aur overdue payment par turant follow-up karein.",
                "Tunk ma, bank ke customs submit karta pehla Commercial Invoice, Packing List ane Shipping Bill match kari lo, ane baaki payment ke delayed shipment par turant action lo.",
            )
        if settings.AI_DEFAULT_PROVIDER == "deterministic" or not (settings.GEMINI_API_KEY or settings.OPENAI_API_KEY):
            assistant_msg = MusafirMessage(
                organisation_id=ctx.organisation.id,
                conversation_id=conv.id,
                role="assistant",
                language=style,
                content=simple_ans,
                input_mode="text",
                tool_calls_log=[{"tool": "context_simplification", "status": "ok"}],
                citations=[{"source": "Conversation Context", "detail": "Simplified explanation"}],
                pending_approval_id=None,
                provider_used="deterministic_tools",
            )
            assistant_msg.tts_language = nlp.tts_language
            assistant_msg.detected_language = nlp.detected_style
            assistant_msg.is_code_mixed = nlp.is_code_mixed
            assistant_msg.response_style = style
            assistant_msg.explicit_switch = nlp.explicit_switch_requested
            db.add(assistant_msg)
            db.commit()
            db.refresh(assistant_msg)
            return assistant_msg

    if not llm_answer:
        parts: List[str] = []
        if is_pure_switch:
            prev_user_q = next((m.content for m in reversed(prior_msgs) if m.role == "user"), "")
            if prev_user_q:
                prev_nlp = detect_multilingual_profile(prev_user_q, preferred_mode=style)
                intents = prev_nlp.intents
                norm_low = prev_nlp.normalized_text.lower()
                low = prev_user_q.lower()
            parts.append(_localize_summary(
                style,
                "Got it — continuing in English from here without losing our context.",
                "समझ गया — अब हम यहीं से आगे हिंदी में बात जारी रखते हैं।",
                "સમજાઈ ગયું — હવે આપણે અહીંથી ગુજરાતીમાં આગળ વાત કરીએ.",
                "Samajh gaya — ab hum yahi se Hinglish mein continue karte hain.",
                "Samajh gayu — have aapde ahithi Gujlish ma aagal vaat kariye.",
            ))

        if tool_context.get("approval_prepared"):
            prep = tool_context["approval_prepared"]
            if "error" in prep:
                parts.append(prep["error"])
            else:
                has_email = prep["recipient"] != "unassigned-email"
                to_phrase = f"addressed to {prep['recipient']}" if has_email else "for your buyer's accounts team (add their contact email in Buyers & Suppliers before sending)"
                parts.append(_localize_summary(
                    style,
                    f"I've drafted a payment reminder for Invoice {prep['invoice_number']} ({prep['buyer']}, outstanding balance {prep['outstanding']}) {to_phrase}. Please review and confirm below before I send anything.",
                    f"मैंने Invoice {prep['invoice_number']} ({prep['buyer']}, बकाया {prep['outstanding']}) के लिए payment reminder तैयार कर दिया है। भेजने से पहले नीचे Confirm करें।",
                    f"મેં Invoice {prep['invoice_number']} ({prep['buyer']}, બાકી રકમ {prep['outstanding']}) માટે payment reminder ડ્રાફ્ટ કર્યો છે. મોકલતા પહેલા નીચે Confirm કરો.",
                    f"Maine Invoice {prep['invoice_number']} ({prep['buyer']}, balance {prep['outstanding']}) ke liye payment reminder draft kar diya hai. Send karne se pehle neeche Confirm kijiye.",
                    f"Me Invoice {prep['invoice_number']} ({prep['buyer']}, baaki rakam {prep['outstanding']}) mate payment reminder draft karyo chhe. Mokalta pehla niche Confirm karo.",
                ))

        if tool_context.get("task_created") and "task_id" in tool_context["task_created"]:
            tinfo = tool_context["task_created"]
            parts.append(_localize_summary(
                style,
                f"Created operational task: '{tinfo['title']}' (Priority: {tinfo['priority']}).",
                f"Operational task बना दिया गया है: '{tinfo['title']}' (Priority: {tinfo['priority']})।",
                f"Operational task બનાવી દેવાયો છે: '{tinfo['title']}' (Priority: {tinfo['priority']}).",
                f"Operational task create kar diya hai: '{tinfo['title']}' (Priority: {tinfo['priority']}).",
                f"Operational task banavi didho chhe: '{tinfo['title']}' (Priority: {tinfo['priority']}).",
            ))

        if "business_overview" in tool_context:
            ov = tool_context["business_overview"]
            parts.append(_localize_summary(
                style,
                f"Your business snapshot for {ctx.organisation.name}: you have {ov['transactions']} trade transaction(s), {ov['total_shipments']} shipment(s) with {ov['delayed_shipments']} delayed, and {ov['unpaid_invoices']} unpaid invoice(s) including {ov['overdue_invoices']} overdue. There are also {ov['open_discrepancies']} open document discrepancies and {ov['pending_approvals']} approval waiting on you.",
                f"{ctx.organisation.name} का ताज़ा हाल: अभी {ov['transactions']} ट्रेड ट्रांज़ैक्शन, {ov['total_shipments']} शिपमेंट ({ov['delayed_shipments']} देरी में), और {ov['unpaid_invoices']} बकाया इनवॉइस ({ov['overdue_invoices']} ओवरड्यू) हैं। साथ ही {ov['open_discrepancies']} दस्तावेज़ विसंगतियाँ और {ov['pending_approvals']} अप्रूवल आपकी प्रतीक्षा में हैं।",
                f"{ctx.organisation.name} નો તાજો અપડેટ: હાલ {ov['transactions']} ટ્રેડ ટ્રાન્ઝેક્શન, {ov['total_shipments']} શિપમેન્ટ ({ov['delayed_shipments']} મોડા), અને {ov['unpaid_invoices']} બાકી ઇન્વૉઇસ ({ov['overdue_invoices']} ઓવરડ્યુ) છે, સાથે {ov['pending_approvals']} મંજૂરી બાકી છે.",
                f"{ctx.organisation.name} ka update: abhi {ov['transactions']} trade transactions hain, {ov['total_shipments']} shipments ({ov['delayed_shipments']} delayed), aur {ov['unpaid_invoices']} unpaid invoices ({ov['overdue_invoices']} overdue). Saath hi {ov['open_discrepancies']} document discrepancies open hain.",
                f"{ctx.organisation.name} no update: haal {ov['transactions']} trade transactions chhe, {ov['total_shipments']} shipments ({ov['delayed_shipments']} delayed), ane {ov['unpaid_invoices']} unpaid invoices ({ov['overdue_invoices']} overdue) chhe.",
            ))

        if "shipments" in tool_context and (
            "shipments" in intents
            or "customs_clearance" in intents
            or any(k in norm_low for k in ["shipment", "delayed", "container", "eta", "tracking", "arrival", "customs", "port"])
        ):
            sd = tool_context["shipments"]
            if sd["total"] == 0:
                parts.append(_localize_summary(
                    style,
                    "There are currently 0 shipments recorded in this organisation workspace. Add or open your shipment in Logistics to track port and customs clearance milestones.",
                    "इस वर्कस्पेस में अभी कोई शिपमेंट दर्ज नहीं है। पोर्ट और कस्टम क्लियरेंस ट्रैक करने के लिए Logistics में शिपमेंट जोड़ें।",
                    "આ વર્કસ્પેસમાં હાલ કોઈ શિપમેન્ટ નોંધાયેલ નથી. પોર્ટ અને કસ્ટમ્સ ક્લિયરન્સ ટ્રેક કરવા Logistics માં શિપમેન્ટ ઉમેરો.",
                    "Abhi workspace mein koi shipment record nahi hai. Port ya customs clearance check karne ke liye Logistics mein shipment add karein.",
                    "Haal workspace ma koi shipment record nathi. Port ane customs clearance track karva Logistics ma shipment add karo.",
                ))
            else:
                dlist = sd["delayed"]
                if dlist:
                    summary_lines = "; ".join(f"{x['ref']} ({x['route']}, ETA: {x['eta'] or 'unset'})" for x in dlist)
                    parts.append(_localize_summary(
                        style,
                        f"You have {len(dlist)} delayed shipment(s) out of {sd['total']} total: {summary_lines}.",
                        f"कुल {sd['total']} में से {len(dlist)} शिपमेंट देरी से चल रहे हैं: {summary_lines}।",
                        f"કુલ {sd['total']} માંથી {len(dlist)} શિપમેન્ટ અટકેલા/મોડા છે: {summary_lines}.",
                        f"Aapke {sd['total']} shipments mein se {len(dlist)} delayed hain: {summary_lines}. Port milestone aur customs hold details Shipments page par check karein.",
                        f"Tamara {sd['total']} shipments mathi {len(dlist)} delayed chhe: {summary_lines}. Port ane customs clearance status Shipments page ma check kari shakay chhe.",
                    ))
                elif sd.get("latest") and any(k in norm_low for k in ["arrival", "eta", "latest", "status", "customs", "port", "clear", "aaya", "atkyu"]):
                    lt = sd["latest"]
                    parts.append(_localize_summary(
                        style,
                        f"Your latest shipment {lt['ref']} ({lt['route']}) is currently {lt['status'].replace('_', ' ')}, with estimated arrival on {lt['eta'] or 'not set yet'}.",
                        f"आपका नवीनतम शिपमेंट {lt['ref']} ({lt['route']}) अभी {lt['status'].replace('_', ' ')} स्थिति में है, और संभावित आगमन {lt['eta'] or 'सेट नहीं'} है।",
                        f"તમારું લેટેસ્ટ શિપમેન્ટ {lt['ref']} ({lt['route']}) હાલ {lt['status'].replace('_', ' ')} સ્થિતિમાં છે અને અંદાજિત આગમન {lt['eta'] or 'સેટ નથી'} છે.",
                        f"Aapka latest shipment {lt['ref']} ({lt['route']}) abhi {lt['status'].replace('_', ' ')} status par hai, aur ETA {lt['eta'] or 'not set yet'} hai.",
                        f"Tamaru latest shipment {lt['ref']} ({lt['route']}) haal {lt['status'].replace('_', ' ')} stage par chhe, ane ETA {lt['eta'] or 'set nathi'} chhe.",
                    ))
                else:
                    parts.append(_localize_summary(
                        style,
                        f"None of your {sd['total']} recorded shipment(s) are currently marked delayed.",
                        f"आपके {sd['total']} दर्ज शिपमेंट में से कोई भी देरी में नहीं है।",
                        f"તમારા {sd['total']} નોંધાયેલા શિપમેન્ટમાંથી કોઈ પણ delayed નથી.",
                        f"Aapke {sd['total']} shipments mein se koi bhi abhi delayed nahi hai.",
                        f"Tamara {sd['total']} shipments mathi haal koi delayed nathi.",
                    ))

        if "receivables" in tool_context and (
            "payments_receivables" in intents
            or "ebrc" in intents
            or any(k in norm_low for k in ["unpaid", "overdue", "invoice", "payment", "outstanding", "buyer", "paise", "baaki", "release", "ebrc"])
        ):
            rd = tool_context["receivables"]
            if rd["total_invoices"] == 0:
                parts.append(_localize_summary(
                    style,
                    "No receivable invoices have been recorded yet in Finance.",
                    "Finance में अभी कोई पेमेंट इनवॉइस दर्ज नहीं है।",
                    "Finance માં હજુ સુધી કોઈ પેમેન્ટ ઇન્વૉઇસ નોંધાયેલ નથી.",
                    "Abhi Finance mein koi receivable invoice record nahi hua hai. Payment status aur eBRC track karne ke liye invoice record add karein.",
                    "Haal Finance ma koi receivable invoice record nathi. Payment release ane eBRC track karva invoice entry add karo.",
                ))
            else:
                top = rd["highest_outstanding_buyer"]
                od_count = len(rd["overdue"])
                parts.append(_localize_summary(
                    style,
                    f"You have {len(rd['unpaid'])} unpaid invoice(s) out of {rd['total_invoices']} recorded, with {od_count} past due."
                    + (f" The largest open balance is with {top['buyer']} at {top['outstanding']:,.2f}." if top else ""),
                    f"कुल {rd['total_invoices']} में से {len(rd['unpaid'])} इनवॉइस का पेमेंट अभी रिलीज नहीं हुआ है, जिनमें से {od_count} की तारीख निकल चुकी है।"
                    + (f" सबसे ज्यादा {top['outstanding']:,.2f} {top['buyer']} पर बकाया है।" if top else ""),
                    f"કુલ {rd['total_invoices']} માંથી {len(rd['unpaid'])} ઇન્વૉઇસનું પેમેન્ટ બાકી છે, જેમાં {od_count} ઓવરડ્યુ છે."
                    + (f" સૌથી વધુ {top['outstanding']:,.2f} {top['buyer']} પાસેથી લેવાના બાકી છે." if top else ""),
                    f"Aapke {rd['total_invoices']} invoices mein se {len(rd['unpaid'])} ka payment abhi release nahi hua hai ({od_count} overdue hain)."
                    + (f" Sabse bada pending balance {top['buyer']} par {top['outstanding']:,.2f} hai." if top else ""),
                    f"Tamara {rd['total_invoices']} invoices mathi {len(rd['unpaid'])} nu payment haal baaki chhe ({od_count} overdue chhe)."
                    + (f" Sauthi vadhu {top['outstanding']:,.2f} {top['buyer']} pase thi baaki chhe." if top else ""),
                ))

        if "counterparties" in tool_context and (
            "supplier_verification" in intents or any(k in norm_low for k in ["buyer", "supplier", "counterparty", "genuine", "prospect", "quote"])
        ):
            cps = tool_context["counterparties"]
            parties = cps.get("parties", [])
            high_risk = [p for p in parties if p.get("risk_level") == "high"]
            if cps["total"] == 0:
                parts.append(_localize_summary(
                    style,
                    "No buyer or supplier profiles are saved yet in Buyers & Suppliers. Add the supplier's tax ID (GSTIN/VAT/Registration), website domain, and corporate email there before screening—I never fabricate verification results.",
                    "Buyers & Suppliers में अभी कोई सप्लायर या बायर प्रोफ़ाइल दर्ज नहीं है। सत्यापन करने से पहले वहां कंपनी का GSTIN/रजिस्ट्रेशन नंबर, डोमेन और ईमेल दर्ज करें—मैं बिना सबूत के कोई भी सप्लायर जेन्युइन या फर्जी नहीं बताता।",
                    "Buyers & Suppliers માં હજુ કોઈ સપ્લાયર પ્રોફાઇલ સેવ નથી. સપ્લાયર અસલી છે કે નહીં તે ચકાસવા માટે પહેલા તેમનો રજિસ્ટ્રેશન નંબર/GSTIN અને કોર્પોરેટ ઈમેલ ડોમેન ઉમેરો—હું અંદાજથી કોઈ રિપોર્ટ બનાવતો નથી.",
                    "Buyers & Suppliers mein abhi koi supplier record nahi hai. Verification ke liye wahan supplier ka GSTIN/registration number, website aur email add karein—bina real check ke main genuine ya fake claim nahi karunga.",
                    "Buyers & Suppliers ma haal koi supplier record nathi. Supplier genuine chhe ke nahi te check karva mate pehla temno GSTIN/registration number ane corporate email domain add karo.",
                ))
            else:
                names = ", ".join(p["name"] for p in parties[:4])
                parts.append(_localize_summary(
                    style,
                    f"I checked your {cps['total']} saved counterparty profile(s) ({names}). {len(high_risk)} profile(s) are currently flagged high-risk; open Buyers & Suppliers to run registration, domain, and quote checks on each one.",
                    f"आपके {cps['total']} दर्ज पार्टनर्स ({names}) में से {len(high_risk)} हाई-रिस्क चिह्नित हैं। हर सप्लायर की असली पहचान और डोमेन जांच के लिए Buyers & Suppliers खोलें।",
                    f"તમારા {cps['total']} નોંધાયેલા પાર્ટનર્સ ({names}) માંથી {len(high_risk)} હાઈ-રિસ્ક છે. દરેક સપ્લાયરની રજિસ્ટ્રેશન અને ડોમેન તપાસ Buyers & Suppliers માં જોઈ શકાય છે.",
                    f"Aapke {cps['total']} saved counterparties ({names}) mein se {len(high_risk)} high-risk flagged hain. Domain aur registration verification Buyers & Suppliers mein dekhein.",
                    f"Tamara {cps['total']} saved counterparties ({names}) mathi {len(high_risk)} high-risk flagged chhe. Registration ane domain verification Buyers & Suppliers ma check kari shakay chhe.",
                ))

        if "documents_and_discrepancies" in tool_context and (
            "documents_discrepancies" in intents
            or "customs_clearance" in intents
            or any(k in norm_low for k in ["discrepancy", "document", "missing", "lc", "project", "completed", "activity", "check", "risk", "task", "packing", "customs", "compliant", "compliance", "verified"])
        ):
            dd = tool_context["documents_and_discrepancies"]
            od = tool_context["tasks_and_activity"]
            vstate_local = dd.get("verification_state") or vstate
            if vstate_local["documents_count"] == 0:
                parts.append(EMPTY_DOCS_SPOKEN.get(style, EMPTY_DOCS_SPOKEN["en"]))
            elif dd.get("transaction"):
                t = dd["transaction"]
                demo_tag = " [DEMO]" if t.get("is_demo") else ""
                parts.append(_localize_summary(
                    style,
                    f"Verification status for {t['ref']}{demo_tag}: {vstate_local['status']}. Uploaded documents: {', '.join(dd['uploaded_categories']) or 'None'}. Missing core docs: {', '.join(dd['missing_core_documents']) or 'None'}. Flagged discrepancies: {len(dd['findings'])}.",
                    f"ट्रांज़ैक्शन {t['ref']}{demo_tag} की स्थिति: {vstate_local['status']}। अपलोड दस्तावेज़: {', '.join(dd['uploaded_categories']) or 'कोई नहीं'}। गायब जरूरी दस्तावेज़: {', '.join(dd['missing_core_documents']) or 'कोई नहीं'}। चिह्नित विसंगतियाँ: {len(dd['findings'])}।",
                    f"ટ્રાન્ઝેક્શન {t['ref']}{demo_tag} ની સ્થિતિ: {vstate_local['status']}. અપલોડ ડોક્યુમેન્ટ્સ: {', '.join(dd['uploaded_categories']) or 'કોઈ નહીં'}. ખૂટતા મુખ્ય ડોક્યુમેન્ટ્સ: {', '.join(dd['missing_core_documents']) or 'કોઈ નહીં'}. મળેલી વિસંગતતા: {len(dd['findings'])}.",
                    f"Transaction {t['ref']}{demo_tag} ka verification status: {vstate_local['status']}. Uploaded docs: {', '.join(dd['uploaded_categories']) or 'None'}. Missing core docs: {', '.join(dd['missing_core_documents']) or 'None'}. Discrepancies: {len(dd['findings'])}.",
                    f"Transaction {t['ref']}{demo_tag} nu verification status: {vstate_local['status']}. Uploaded docs: {', '.join(dd['uploaded_categories']) or 'None'}. Missing core docs: {', '.join(dd['missing_core_documents']) or 'None'}. Discrepancies: {len(dd['findings'])}.",
                ))
            if any(k in norm_low for k in ["project", "completed", "activity", "task", "risk", "claim"]):
                parts.append(
                    f"Open tasks: {len(od['open_tasks'])} ({od['completed_tasks_count']} completed); "
                    f"Active Risk Alerts: {len(od['open_risk_alerts'])}; Insurance Policies: {od['insurance_policies']}."
                )

        if "profitability" in tool_context and any(k in norm_low for k in ["profit", "cost", "margin", "landed"]):
            pf = tool_context["profitability"]
            if pf.get("transaction_ref"):
                parts.append(
                    f"Transaction {pf['transaction_ref']}: Revenue {pf['currency']} {pf['revenue_original']:,.2f}, "
                    f"Recorded Landed Costs INR {pf['total_cost_inr']:,.2f}"
                    + (f", Estimated Profit INR {pf['estimated_profit_inr']:,.2f} (FX {pf['fx_rate_used']})." if pf["estimated_profit_inr"] is not None else " (Record an FX rate to INR to compute INR profit).")
                )
            else:
                parts.append(_localize_summary(
                    style,
                    "No transaction found to calculate landed cost and profit.",
                    "मुनाफा और लैंडेड कॉस्ट निकालने के लिए अभी कोई ट्रांज़ैक्शन दर्ज नहीं है।",
                    "લેન્ડેડ કોસ્ટ અને નફો ગણવા માટે હાલ કોઈ ટ્રાન્ઝેક્શન નોંધાયેલ નથી.",
                    "Landed cost aur profit calculate karne ke liye abhi koi transaction nahi mila.",
                    "Landed cost ane profit ganva mate haal koi transaction malyu nathi.",
                ))

        concept_reply = _trade_concept_explanation(nlp, norm_low)
        trade_intel_reply = precomputed_trade_reply
        if trade_intel_reply:
            parts.insert(0, trade_intel_reply["answer"])
        elif concept_reply:
            if not parts or "gst_calculation" in intents or "import_duty" in intents or "hs_code" in intents or "import_workflow" in intents or any(k in norm_low for k in ["exporter", "calculate", "fob", "cif", "ebrc", "ucp"]):
                parts.insert(0, concept_reply)

        mkt_text, mkt_card = _market_and_compliance_guidance(style, low, norm_low, active_ctx)
        if mkt_text and not tool_context.get("trade_expert_answered"):
            if mkt_card:
                tool_context["guidance_card"] = mkt_card
            if not parts:
                parts.append(mkt_text)
            elif "documents_and_discrepancies" in tool_context and any(k in low for k in ["certif", "scope", "demand"]):
                parts.insert(0, mkt_text)

        if not parts:
            if any(k in norm_low for k in ["how are you", "hello", "hi musafir", "namaste", "hey musafir", "kem cho", "kaise ho"]):
                parts.append(_localize_summary(
                    style,
                    "Hi, I'm Musafir. I can help with markets, export-import rules, landed costs, or your shipments. What would you like to work on today?",
                    "नमस्ते! मैं मुसाफ़िर हूँ। मैं अंतरराष्ट्रीय बाज़ार, एक्सपोर्ट-इम्पोर्ट नियम, लागत और शिपमेंट में आपकी मदद कर सकता हूँ। आज किस पर काम करना चाहेंगे?",
                    "નમસ્તે! હું મુસાફિર છું. આજે એક્સપોર્ટ-ઇમ્પોર્ટમાં શું સમજવું છે? પ્રોડક્ટ, માર્કેટ, કોસ્ટિંગ કે શિપમેન્ટ?",
                    "Namaste! Main Musafir hoon. Aaj export-import mein kya explore karna hai? Koi product idea, international market, costing ya shipment?",
                    "Namaste! Hu Musafir chhu. Aaje export-import ma shu explore karvu chhe? Product idea, market, costing ke shipment?",
                ))
            elif any(k in norm_low for k in ["tradecheck", "module", "feature", "can you do", "help", "madad"]):
                parts.append(_localize_summary(
                    style,
                    "I can check your live shipments, customs delays, overdue receivables, document discrepancies, GST & HS duty concepts, supplier verification, and landed profitability—just ask naturally in English, Hindi, Gujarati, Hinglish, or Gujlish.",
                    "मैं आपके लाइव शिपमेंट, कस्टम देरी, बकाया पेमेंट, दस्तावेज़ विसंगतियाँ, GST/HS नियम, सप्लायर जांच और मुनाफा सब देख सकता हूँ—बस अपनी भाषा में पूछें।",
                    "હું તમારા લાઇવ શિપમેન્ટ, કસ્ટમ્સ સ્ટેટસ, બાકી પેમેન્ટ, ડોક્યુમેન્ટ ચેક, GST/HS નિયમો અને નફો તપાસી શકું છું—તમે ગુજરાતી, હિન્દી, ઇંગ્લિશ કે ગુજલિશમાં પૂછી શકો છો.",
                    "Main aapke live shipments, customs hold, unpaid invoices, document discrepancies, GST/HS duty rules aur supplier verification sab check kar sakta hoon—aap Hinglish, Gujlish, Hindi, Gujarati ya English mein pooch sakte hain.",
                    "Hu tamara live shipments, customs clearance, baaki payment, document discrepancies, GST/HS rules ane supplier check badhu sambhali shaku chhu—Gujlish, Hinglish, Gujarati, Hindi ke English ma poochho.",
                ))
            else:
                parts.append(_localize_summary(
                    style,
                    "I don't have a cloud general-knowledge model connected right now, so I can't browse open-ended topics outside TradeCheck. That said, I can give you live updates on your shipments, invoices, document checks, export profitability, or explain core trade concepts like Incoterms, GST, HS Codes, and Letters of Credit.",
                    "अभी सामान्य विषयों के लिए क्लाउड नॉलेज मॉडल जुड़ा नहीं है, लेकिन मैं आपके लाइव शिपमेंट, बकाया पेमेंट, दस्तावेज़ की गलतियाँ, मुनाफा, और Basic Customs Duty (BCD), IGST या LC जैसे ट्रेड नियमों की पूरी जानकारी तुरंत दे सकता हूँ।",
                    "હાલ સામાન્ય વિષયો માટે ક્લાઉડ નોલેજ મોડેલ જોડાયેલ નથી, પણ હું તમારા લાઇવ શિપમેન્ટ, બાકી પેમેન્ટ, ડોક્યુમેન્ટ ચેક, નફો અને Basic Customs Duty (BCD), IGST કે LC જેવા ટ્રેડ નિયમોની તરત માહિતી આપી શકું છું.",
                    "Abhi general cloud model connected nahi hai, lekin main aapke live shipments, overdue invoices, document discrepancies, GST/Basic Customs Duty (BCD) aur LC concepts par turant madad kar sakta hoon.",
                    "Haal cloud general model connected nathi, pan hu tamara live shipments, baaki payments, document checks, profit ane Basic Customs Duty (BCD), IGST ke LC rules par tarat madad kari shaku chhu.",
                ))

        llm_answer = sanitize_user_facing_text("\n\n".join(parts))

    # Server hard guard on empty-documents queries (skip when answering general global trade/regulatory questions)
    if vstate["documents_count"] == 0 and not tool_context.get("trade_expert_answered") and (
        "documents_discrepancies" in intents
        or any(k in norm_low for k in ["discrepancy", "verified", "document", "missing"])
        or ("compliance" in norm_low and not any(k in norm_low for k in ["export", "import", "germany", "uae", "usa", "uk", "saudi", "china", "fda", "saber", "cbam"]))
    ):
        llm_answer, _empty_card = enforce_empty_docs_safety(llm_answer, vstate, style)

    assistant_msg = MusafirMessage(
        organisation_id=ctx.organisation.id,
        conversation_id=conv.id,
        role="assistant",
        language=style,
        content=llm_answer,
        input_mode="text",
        tool_calls_log=tool_calls_log,
        citations=citations,
        pending_approval_id=pending_approval_id,
        provider_used=provider_used,
    )
    assistant_msg.tts_language = nlp.tts_language
    assistant_msg.detected_language = nlp.detected_style
    assistant_msg.is_code_mixed = nlp.is_code_mixed
    assistant_msg.response_style = style
    assistant_msg.explicit_switch = None if is_temp_override else nlp.explicit_switch_requested
    assistant_msg.temporary_language_override = is_temp_override
    assistant_msg.expression = _detect_conversation_expression(intents, tool_context, llm_answer)

    cards_out = _build_intelligence_panel(tool_context, intents)
    if structured_resp is not None and structured_resp.cards:
        # Merge structured cards if any, always ensuring checklist is shown on 0 docs
        cards_out = structured_resp.cards[:3]
    if vstate["documents_count"] == 0 and any(k in norm_low for k in ["discrepancy", "compliant", "compliance", "document", "missing"]):
        if not any(c.get("kind") == "document_checklist" for c in cards_out):
            cards_out = [make_empty_documents_card(vstate), *cards_out][:3]
    assistant_msg.intelligence_panel = cards_out
    assistant_msg.ack_text = _pick_natural_opener(nlp.tts_language, tool_calls_log) if input_mode == "voice" else None
    assistant_msg.verification_status = vstate["status"]
    assistant_msg.recommended_actions = (
        [a.model_dump() for a in structured_resp.recommended_actions]
        if structured_resp and structured_resp.recommended_actions
        else (
            [{"label": "Upload Documents", "href": vstate["upload_href"], "action_type": "navigate"}]
            if vstate["documents_count"] == 0
            else []
        )
    )
    assistant_msg.uncertainty_note = (
        structured_resp.uncertainty_note
        if structured_resp and structured_resp.uncertainty_note
        else (
            "Live AI reasoning took a moment; running in rule-based offline mode for this response."
            if provider_used == "llm_unavailable"
            else (
                "Running in rule-based offline mode — grounded on your TradeCheck workspace records."
                if provider_used == "deterministic_workspace_engine"
                else "Grounded on TradeCheck workspace database."
            )
        )
    )
    assistant_msg.is_demo = bool(vstate.get("is_demo"))
    assistant_msg.error_notice = llm_error_notice
    db.add(assistant_msg)
    if len(prev_msgs) <= 1 and conv.title == "New MUSAFIR Session":
        conv.title = user_text.strip()[:72]
    db.commit()
    db.refresh(assistant_msg)
    return assistant_msg


async def run_musafir_turn_async(
    db: Session,
    ctx: OrgContext,
    conv: MusafirConversation,
    user_text: str,
    input_mode: str = "text",
    requested_lang: Optional[str] = None,
    voice_language: Optional[str] = None,
    on_delta_text: Optional[Callable[[str], Awaitable[None]]] = None,
) -> MusafirMessage:
    """
    Async turn entry point for WebSocket /ws so running LLM requests cancel immediately
    on barge-in (`asyncio.CancelledError`) and stream structured turns cleanly.
    """
    prior_msgs = (
        db.query(MusafirMessage)
        .filter(MusafirMessage.conversation_id == conv.id, MusafirMessage.organisation_id == ctx.organisation.id)
        .order_by(MusafirMessage.created_at.asc())
        .all()
    )
    last_style = next((pm.language for pm in reversed(prior_msgs) if pm.language in ("en", "hi", "gu", "hinglish", "gujlish")), None)
    active_pref = requested_lang or conv.preferred_language or "auto"
    nlp = detect_multilingual_profile(
        user_text,
        preferred_mode=active_pref,
        conversation_last_style=last_style,
        voice_language_pref=voice_language or "auto",
    )
    style = nlp.effective_response_style
    provider_pref = (settings.AI_DEFAULT_PROVIDER or "deterministic").lower()
    has_llm = provider_pref in {"gemini", "openai"} and bool(settings.GEMINI_API_KEY or settings.OPENAI_API_KEY)
    if not has_llm:
        return run_musafir_turn(
            db=db,
            ctx=ctx,
            conv=conv,
            user_text=user_text,
            input_mode=input_mode,
            requested_lang=requested_lang,
            voice_language=voice_language,
        )

    is_workspace_status_q = any(
        k in user_text.lower()
        for k in ["my shipment", "shipments", "overdue", "receivable", "unpaid", "discrepancy", "invoice", "packing list", "bill of lading", "letter of credit", "business overview"]
    )
    if not is_workspace_status_q:
        precomputed_trade = await answer_universal_trade_query(
            query=user_text,
            style=style,
            history_texts=[m.content[:400] for m in prior_msgs[-8:]],
        )
        if precomputed_trade:
            return run_musafir_turn(
                db=db,
                ctx=ctx,
                conv=conv,
                user_text=user_text,
                input_mode=input_mode,
                requested_lang=requested_lang,
                voice_language=voice_language,
            )

    vstate = compute_document_verification_state(db, ctx.organisation.id, conv.context_transaction_id)
    user_msg = MusafirMessage(
        organisation_id=ctx.organisation.id,
        conversation_id=conv.id,
        role="user",
        language=nlp.detected_style,
        content=user_text.strip(),
        input_mode=input_mode,
        provider_used="user_input",
    )
    db.add(user_msg)
    db.flush()
    prev_msgs = [*prior_msgs, user_msg]
    history = [{"role": m.role, "content": m.content[:400]} for m in prev_msgs[-8:]]
    doc_data = _tool_documents_and_discrepancies(db, ctx.organisation.id, conv.context_transaction_id)
    preloaded = {
        "business_overview": _tool_business_overview(db, ctx.organisation.id),
        "documents_and_discrepancies": doc_data,
        "shipments": _tool_shipments(db, ctx.organisation.id),
    }

    structured_resp, provider_used, llm_error_notice, extra_tools = await _try_llm_response_async(
        query=user_text,
        style=style,
        history=history,
        verification_state=vstate,
        tool_context=preloaded,
        tool_executor=_make_tool_executor(db, ctx, conv),
        on_delta_text=on_delta_text,
    )
    if structured_resp is None and llm_error_notice:
        content = llm_error_notice
        uncertainty = "Running in rule-based offline mode for this response."
        cards = [make_empty_documents_card(vstate)] if vstate["documents_count"] == 0 else []
        rec_actions = [{"label": "Upload Documents", "href": vstate["upload_href"], "action_type": "navigate"}] if vstate["documents_count"] == 0 else []
        cites = []
    else:
        assert structured_resp is not None
        content = structured_resp.spoken_summary
        uncertainty = structured_resp.uncertainty_note
        cards = structured_resp.cards[:3]
        rec_actions = [a.model_dump() for a in structured_resp.recommended_actions]
        cites = [{"source": s.source, "detail": s.detail} for s in structured_resp.sources]

    assistant_msg = MusafirMessage(
        organisation_id=ctx.organisation.id,
        conversation_id=conv.id,
        role="assistant",
        language=style,
        content=content,
        input_mode="text",
        tool_calls_log=extra_tools,
        citations=cites,
        pending_approval_id=None,
        provider_used=provider_used,
    )
    assistant_msg.tts_language = nlp.tts_language
    assistant_msg.detected_language = nlp.detected_style
    assistant_msg.is_code_mixed = nlp.is_code_mixed
    assistant_msg.response_style = style
    assistant_msg.explicit_switch = nlp.explicit_switch_requested
    assistant_msg.expression = _detect_conversation_expression(nlp.intents, preloaded, content)
    assistant_msg.intelligence_panel = cards
    assistant_msg.verification_status = vstate["status"]
    assistant_msg.recommended_actions = rec_actions
    assistant_msg.uncertainty_note = uncertainty
    assistant_msg.is_demo = bool(vstate.get("is_demo"))
    assistant_msg.error_notice = llm_error_notice
    db.add(assistant_msg)
    if len(prev_msgs) <= 1 and conv.title == "New MUSAFIR Session":
        conv.title = user_text.strip()[:72]
    db.commit()
    db.refresh(assistant_msg)
    return assistant_msg
