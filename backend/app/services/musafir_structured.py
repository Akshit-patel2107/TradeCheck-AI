import asyncio
import json
import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Literal, Optional, Tuple

import httpx
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import sanitize_prompt_fragment
from app.models import (
    AuditLog,
    DiscrepancyFinding,
    Document,
    ExtractedField,
    LCRecord,
    OperationalTask,
    RiskAlert,
    Shipment,
    Transaction,
    VerificationJob,
)

logger = logging.getLogger("tradecheck.musafir.structured")
settings = get_settings()

VerificationState = Literal[
    "not checked",
    "documents pending",
    "verification in progress",
    "verified successfully",
    "discrepancies detected",
    "verification failed",
]

CORE_CHECKLIST_DOCS = ("Commercial Invoice", "Packing List", "Bill of Lading")

EMPTY_DOCS_SPOKEN = {
    "en": "I don't see any documents uploaded yet, so I can't verify discrepancies. Let's start by checking which documents are pending.",
    "hi": "मुझे अभी कोई अपलोड किया गया दस्तावेज़ नहीं दिख रहा है, इसलिए मैं विसंगतियाँ नहीं जांच सकता। आइए पहले देखें कि कौन से ज़रूरी दस्तावेज़ अपलोड करने बाकी हैं।",
    "gu": "હજુ સુધી કોઈ દસ્તાવેજો અપલોડ થયા નથી, એટલે હું વિસંગતતા ચકાસી શકતો નથી. ચાલો પહેલા જોઈએ કે કયા મુખ્ય દસ્તાવેજો અપલોડ કરવાના બાકી છે.",
    "hinglish": "Abhi koi documents uploaded nahi dikh rahe, isliye main discrepancies verify nahi kar sakta. Chaliye pehle check karte hain kaun se documents pending hain.",
    "gujlish": "Haju koi documents uploaded nathi dekhata, etle hu discrepancies verify nahi kari shaku. Chalo pehla check kariye kaya documents pending chhe.",
}

_FORBIDDEN_EMPTY_CLAIMS = (
    "zero discrepancies",
    "0 discrepancies",
    "no discrepancies",
    "everything is compliant",
    "fully compliant",
    "verified successfully",
    "no risks detected",
    "0 risks",
)


class RecommendedActionItem(BaseModel):
    label: str
    href: str
    action_type: str = "navigate"


class SourceCitationItem(BaseModel):
    source: str
    detail: str
    last_updated: Optional[str] = None


class MusafirStructuredResponse(BaseModel):
    spoken_summary: str = Field(min_length=1, max_length=1500)
    detected_language: str = "en"
    verification_status: VerificationState = "not checked"
    cards: List[Dict[str, Any]] = Field(default_factory=list)
    recommended_actions: List[RecommendedActionItem] = Field(default_factory=list)
    sources: List[SourceCitationItem] = Field(default_factory=list)
    uncertainty_note: str = ""


def load_musafir_system_prompt() -> str:
    """Loads prompts/musafir.system.md cleanly from disk on every LLM call."""
    candidates = [
        Path(__file__).resolve().parents[3] / "prompts" / "musafir.system.md",
        Path("prompts/musafir.system.md"),
        Path("../prompts/musafir.system.md"),
    ]
    for path in candidates:
        if path.is_file():
            return path.read_text(encoding="utf-8").strip()
    logger.warning("prompts/musafir.system.md not found on disk; using inline fallback specification.")
    return (
        "You are Musafir, an experienced international trade documentation consultant inside TradeCheck AI. "
        "Keep spoken_summary 1-3 clear sentences, respect server-computed verification_status strictly, "
        "never claim verified/zero discrepancies when 0 documents are uploaded, never fabricate data, "
        "and return strictly valid JSON."
    )


def sanitize_user_facing_text(text: str) -> str:
    """
    Guarantees raw JSON, markdown syntax, stack traces, internal prompt tokens,
    UUIDs, and internal error diagnostics never leak to spoken audio or user text.
    """
    if not text:
        return ""
    s = text.strip()
    # Unwrap accidental JSON wrapper string if LLM slipped raw JSON outside schema
    if s.startswith("{") and s.endswith("}"):
        try:
            parsed = json.loads(s)
            if isinstance(parsed, dict) and parsed.get("spoken_summary"):
                s = str(parsed["spoken_summary"])
        except Exception:
            pass
    s = re.sub(r"```[a-zA-Z]*\n?|```", " ", s)
    s = re.sub(r"Traceback\s*\(most recent call last\):[\s\S]*", "", s, flags=re.IGNORECASE)
    s = re.sub(
        r"\b(?:GEMINI_API_KEY|OPENAI_API_KEY|TAVUS_API_KEY|ELEVENLABS_API_KEY|\.env(?:\.local)?)\b",
        "configuration",
        s,
        flags=re.IGNORECASE,
    )
    s = re.sub(r"\b(?:HTTP\s*[45]\d{2}|ECONNREFUSED|Errno\s+\d+|sqlite3\.OperationalError|ValidationError)\b.*", "", s, flags=re.IGNORECASE)
    s = re.sub(r"<WORKSPACE_DATA>[\s\S]*?</WORKSPACE_DATA>", "", s)
    s = re.sub(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def compute_document_verification_state(
    db: Session, org_id: str, tx_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Authoritative backend state machine for the 6 canonical verification states:
      1. not checked
      2. documents pending
      3. verification in progress
      4. verified successfully
      5. discrepancies detected
      6. verification failed
    """
    tx_q = db.query(Transaction).filter(
        Transaction.organisation_id == org_id,
        Transaction.deleted_at.is_(None),
    )
    tx = (
        tx_q.filter(Transaction.id == tx_id).first()
        if tx_id
        else tx_q.order_by(Transaction.updated_at.desc()).first()
    )

    doc_q = db.query(Document).filter(
        Document.organisation_id == org_id,
        Document.deleted_at.is_(None),
    )
    if tx:
        docs = doc_q.filter(Document.transaction_id == tx.id).order_by(Document.created_at.desc()).all()
    else:
        docs = doc_q.order_by(Document.created_at.desc()).all()

    docs_by_cat: Dict[str, Document] = {}
    for d in docs:
        if d.category not in docs_by_cat:
            docs_by_cat[d.category] = d

    latest_job: Optional[VerificationJob] = None
    findings: List[DiscrepancyFinding] = []
    if tx:
        latest_job = (
            db.query(VerificationJob)
            .filter(
                VerificationJob.organisation_id == org_id,
                VerificationJob.transaction_id == tx.id,
            )
            .order_by(VerificationJob.created_at.desc())
            .first()
        )
        find_q = db.query(DiscrepancyFinding).filter(
            DiscrepancyFinding.organisation_id == org_id,
            DiscrepancyFinding.transaction_id == tx.id,
        )
        if latest_job:
            find_q = find_q.filter(DiscrepancyFinding.verification_job_id == latest_job.id)
        findings = find_q.order_by(DiscrepancyFinding.created_at.desc()).all()

    failed_docs = [d for d in docs if d.processing_status == "failed"]
    mismatch_findings = [
        f
        for f in findings
        if f.match_status in {"confirmed_mismatch", "potential_mismatch"}
        or f.severity in {"CRITICAL", "HIGH"}
    ]
    missing_core = [c for c in CORE_CHECKLIST_DOCS if c not in docs_by_cat]

    # Determine canonical 6-state status strictly from DB facts
    if latest_job and latest_job.status in {"queued", "running"}:
        status: VerificationState = "verification in progress"
    elif (latest_job and latest_job.status == "failed") or (len(failed_docs) > 0 and len(failed_docs) == len(docs)):
        status = "verification failed"
    elif len(docs) == 0:
        status = "not checked" if tx is None else "documents pending"
    elif len(mismatch_findings) > 0:
        status = "discrepancies detected"
    elif len(missing_core) > 0:
        status = "documents pending"
    elif latest_job is None:
        status = "not checked"
    elif tx and tx.verification_status == "verified_ready" and len(findings) == 0:
        status = "verified successfully"
    elif any(f.match_status == "unable_to_verify" for f in findings):
        status = "documents pending"
    else:
        status = "not checked"

    # Build strict 3-row core Document Checklist
    checklist: List[Dict[str, Any]] = []
    for doc_type in CORE_CHECKLIST_DOCS:
        doc = docs_by_cat.get(doc_type)
        if not doc:
            checklist.append({
                "document_type": doc_type,
                "uploaded": False,
                "status": "not uploaded",
                "verification": "not checked",
                "filename": None,
                "is_demo": False,
            })
        else:
            doc_findings = [
                f for f in findings if f.doc_a_id == doc.id or f.doc_b_id == doc.id
            ]
            if doc.processing_status == "failed":
                doc_ver = "verification failed"
            elif latest_job is None:
                doc_ver = "not checked"
            elif any(f.match_status in {"confirmed_mismatch", "potential_mismatch"} for f in doc_findings):
                doc_ver = "discrepancies detected"
            else:
                doc_ver = "verified" if status == "verified successfully" else doc.processing_status
            checklist.append({
                "document_type": doc_type,
                "uploaded": True,
                "status": doc.processing_status,
                "verification": doc_ver,
                "filename": doc.filename,
                "is_demo": bool(doc.is_demo),
            })

    upload_href = f"/app/transactions/{tx.id}" if tx else "/app/documents"
    is_demo = bool(tx.is_demo) if tx else any(d.is_demo for d in docs)

    return {
        "status": status,
        "documents_count": len(docs),
        "missing_core_documents": missing_core,
        "discrepancies_count": len(mismatch_findings),
        "checklist": checklist,
        "transaction_id": tx.id if tx else None,
        "transaction_ref": tx.reference_code if tx else None,
        "upload_href": upload_href,
        "is_demo": is_demo,
        "last_checked_at": latest_job.created_at.isoformat() if latest_job and latest_job.created_at else None,
    }


def retrieve_deep_document_context(
    db: Session, org_id: str, tx_id: Optional[str] = None
) -> Dict[str, Any]:
    """Connects real uploaded document metadata, extracted fields, LC clauses, and discrepancies."""
    vstate = compute_document_verification_state(db, org_id, tx_id)
    target_tx_id = vstate.get("transaction_id")
    docs_q = db.query(Document).filter(
        Document.organisation_id == org_id,
        Document.deleted_at.is_(None),
    )
    if target_tx_id:
        docs_q = docs_q.filter(Document.transaction_id == target_tx_id)
    docs = docs_q.order_by(Document.created_at.desc()).limit(12).all()

    doc_details: List[Dict[str, Any]] = []
    for d in docs[:8]:
        fields = (
            db.query(ExtractedField)
            .filter(
                ExtractedField.organisation_id == org_id,
                ExtractedField.document_id == d.id,
            )
            .limit(18)
            .all()
        )
        key_values = {}
        for f in fields:
            val = f.corrected_value if f.corrected_value is not None else f.original_value
            if val:
                key_values[f.field_key] = val[:140]
        doc_details.append({
            "filename": d.filename,
            "category": d.category,
            "processing_status": d.processing_status,
            "is_demo": bool(d.is_demo),
            "extracted_fields": key_values,
        })

    lc_summary = None
    if target_tx_id:
        lc = (
            db.query(LCRecord)
            .filter(LCRecord.organisation_id == org_id, LCRecord.transaction_id == target_tx_id)
            .first()
        )
        if lc:
            lc_summary = {
                "lc_number": lc.lc_number,
                "issuing_bank": lc.issuing_bank,
                "expiry_date": lc.expiry_date,
                "latest_shipment_date": lc.latest_shipment_date,
                "currency": lc.currency,
                "max_amount": lc.max_amount,
                "port_of_loading": lc.port_of_loading,
                "port_of_discharge": lc.port_of_discharge,
            }

    findings_q = db.query(DiscrepancyFinding).filter(DiscrepancyFinding.organisation_id == org_id)
    if target_tx_id:
        findings_q = findings_q.filter(DiscrepancyFinding.transaction_id == target_tx_id)
    findings = findings_q.order_by(DiscrepancyFinding.created_at.desc()).limit(10).all()

    return {
        "verification_state": vstate,
        "documents": doc_details,
        "lc_record": lc_summary,
        "findings": [
            {
                "title": f.title,
                "severity": f.severity,
                "match_status": f.match_status,
                "doc_a": f"{f.doc_a_name}: {f.doc_a_value}" if f.doc_a_name else None,
                "doc_b": f"{f.doc_b_name}: {f.doc_b_value}" if f.doc_b_name else None,
                "explanation": f.reason,
                "suggested_correction": f.recommended_action,
                "is_demo": bool(f.is_demo),
            }
            for f in findings
        ],
    }


def build_workspace_pulse(db: Session, org_id: str, tx_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Aggregates real backend workspace state for the Phase 6 collapsible Intelligence Panel
    & Trade Insight Charts—never uses fake numbers or hidden demo figures.
    """
    now_iso = datetime.now(timezone.utc).isoformat()
    doc_ctx = retrieve_deep_document_context(db, org_id, tx_id)
    vstate = doc_ctx["verification_state"]

    tx_rows = (
        db.query(Transaction)
        .filter(Transaction.organisation_id == org_id, Transaction.deleted_at.is_(None))
        .order_by(Transaction.updated_at.desc())
        .all()
    )
    ship_rows = (
        db.query(Shipment)
        .filter(Shipment.organisation_id == org_id)
        .order_by(Shipment.updated_at.desc())
        .all()
    )
    risk_rows = (
        db.query(RiskAlert)
        .filter(RiskAlert.organisation_id == org_id, RiskAlert.status.in_(["open", "under_review"]))
        .order_by(RiskAlert.created_at.desc())
        .limit(8)
        .all()
    )
    task_rows = (
        db.query(OperationalTask)
        .filter(
            OperationalTask.organisation_id == org_id,
            OperationalTask.status.in_(["open", "in_progress", "awaiting_approval"]),
        )
        .order_by(OperationalTask.updated_at.desc())
        .limit(8)
        .all()
    )
    audits = (
        db.query(AuditLog)
        .filter(AuditLog.organisation_id == org_id)
        .order_by(AuditLog.created_at.desc())
        .limit(8)
        .all()
    )

    tx_status_counts: Dict[str, int] = {}
    for t in tx_rows:
        tx_status_counts[t.verification_status] = tx_status_counts.get(t.verification_status, 0) + 1

    ship_status_counts: Dict[str, int] = {}
    for s in ship_rows:
        ship_status_counts[s.status] = ship_status_counts.get(s.status, 0) + 1

    return {
        "verification_state": vstate,
        "checklist": vstate["checklist"],
        "discrepancies": doc_ctx["findings"],
        "shipments": [
            {
                "id": s.id,
                "reference": s.shipment_reference,
                "status": s.status,
                "origin": s.origin,
                "destination": s.destination,
                "eta": s.estimated_arrival,
                "carrier": s.carrier,
            }
            for s in ship_rows[:8]
        ],
        "risk_alerts": [
            {
                "id": r.id,
                "title": r.title,
                "severity": r.severity,
                "claim_type": r.claim_type,
                "recommended_action": r.recommended_action,
                "status": r.status,
            }
            for r in risk_rows
        ],
        "pending_tasks": [
            {
                "id": t.id,
                "title": t.title,
                "priority": t.priority,
                "status": t.status,
                "due_date": t.due_date,
            }
            for t in task_rows
        ],
        "recent_activity": [
            {
                "action": a.action,
                "resource_type": a.resource_type,
                "at": a.created_at.isoformat() if a.created_at else now_iso,
            }
            for a in audits
        ],
        "charts": {
            "source": "TradeCheck Workspace Database",
            "last_updated": now_iso,
            "transactions_by_status": [
                {"name": k.replace("_", " ").title(), "count": v}
                for k, v in tx_status_counts.items()
            ],
            "shipments_by_status": [
                {"name": k.replace("_", " ").title(), "count": v}
                for k, v in ship_status_counts.items()
            ],
        },
        "is_demo": bool(vstate["is_demo"]) or any(t.is_demo for t in tx_rows),
        "last_updated": now_iso,
    }


def make_empty_documents_card(vstate: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "kind": "document_checklist",
        "title": "Core Document Checklist",
        "tone": "warn",
        "href": vstate.get("upload_href") or "/app/documents",
        "is_demo": bool(vstate.get("is_demo")),
        "verification_status": vstate["status"],
        "checklist": vstate["checklist"],
        "cta_label": "Upload Documents",
        "cta_href": vstate.get("upload_href") or "/app/documents",
        "metrics": [
            {
                "label": row["document_type"],
                "value": f"{row['status']} · {row['verification']}",
            }
            for row in vstate["checklist"]
        ],
    }


def enforce_empty_docs_safety(
    spoken_text: str,
    vstate: Dict[str, Any],
    style: str,
) -> Tuple[str, Optional[Dict[str, Any]]]:
    """
    Guarantees that when 0 documents are uploaded, Musafir NEVER says 'verified successfully',
    'everything is compliant', 'zero discrepancies', or 'no risks detected'.
    """
    if vstate["documents_count"] > 0:
        return spoken_text, None

    low = spoken_text.lower()
    if any(phrase in low for phrase in _FORBIDDEN_EMPTY_CLAIMS) or not spoken_text.strip():
        return EMPTY_DOCS_SPOKEN.get(style, EMPTY_DOCS_SPOKEN["en"]), make_empty_documents_card(vstate)
    return spoken_text, make_empty_documents_card(vstate)


def get_llm_tool_definitions() -> List[Dict[str, Any]]:
    """OpenAI / Gemini compatible tool schemas exposing TradeCheck backend operations."""
    return [
        {
            "name": "get_business_overview",
            "description": "Retrieve summary counts of transactions, delayed shipments, unpaid invoices, open discrepancies, risk alerts, and pending approvals.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "get_documents_and_verification",
            "description": "Retrieve real document verification state (one of the 6 canonical states), core checklist, uploaded documents, extracted fields, LC terms, and discrepancies.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "get_shipments",
            "description": "Retrieve active, delayed, or latest sea/air/road shipments with origin, destination, ETA, carrier, and milestone status.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "get_receivables",
            "description": "Retrieve export invoices, overdue balances, highest outstanding buyer, and eBRC tracking data.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "get_counterparties",
            "description": "Retrieve saved buyers, suppliers, and risk/verification statuses.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "get_profitability",
            "description": "Retrieve landed cost and INR profit estimate for the active trade transaction.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "get_trade_intelligence",
            "description": "Retrieve saved market research notes, HS candidates, and export opportunities.",
            "parameters": {"type": "object", "properties": {}},
        },
    ]


def _extract_json_object(raw: str) -> Optional[str]:
    s = raw.strip()
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", s, flags=re.IGNORECASE)
    if m:
        s = m.group(1).strip()
    start = s.find("{")
    end = s.rfind("}")
    if start != -1 and end > start:
        return s[start : end + 1]
    return None


def _build_llm_messages(
    *,
    system_prompt: str,
    style: str,
    history: List[Dict[str, str]],
    query: str,
    verification_state: Dict[str, Any],
    preloaded_context: Dict[str, Any],
) -> Tuple[str, List[Dict[str, str]]]:
    lang_label = {
        "en": "English",
        "hi": "Hindi (Devanagari script, keeping English trade terms)",
        "gu": "Gujarati (Gujarati script, keeping English trade terms)",
        "hinglish": "Hinglish (Hindi in Roman script + English trade terms)",
        "gujlish": "Gujlish (Gujarati in Roman script + English trade terms)",
    }.get(style, "English")

    sys_full = (
        f"{system_prompt}\n\n"
        f"## Active Turn Enforcement\n"
        f"- Required output language: {lang_label}\n"
        f"- Authoritative verification_status: \"{verification_state['status']}\" "
        f"(documents_count={verification_state['documents_count']})\n"
        f"- Output ONLY valid JSON conforming to the Structured JSON Response Contract.\n"
    )

    msgs: List[Dict[str, str]] = []
    for h in history[:-1]:
        role = "assistant" if h.get("role") == "assistant" else "user"
        content = sanitize_prompt_fragment(str(h.get("content") or ""))[:600]
        if content:
            msgs.append({"role": role, "content": content})

    user_turn = (
        f"<VERIFICATION_STATE>\n{json.dumps(verification_state, ensure_ascii=False)}\n</VERIFICATION_STATE>\n"
        f"<WORKSPACE_CONTEXT>\n{sanitize_prompt_fragment(json.dumps(preloaded_context, ensure_ascii=False))[:5500]}\n</WORKSPACE_CONTEXT>\n"
        f"User Query: {sanitize_prompt_fragment(query)}"
    )
    msgs.append({"role": "user", "content": user_turn})
    return sys_full, msgs


async def invoke_llm_structured_async(
    *,
    query: str,
    style: str,
    history: List[Dict[str, str]],
    verification_state: Dict[str, Any],
    preloaded_context: Dict[str, Any],
    tool_executor: Optional[Callable[[str], Dict[str, Any]]] = None,
    on_delta_text: Optional[Callable[[str], Awaitable[None]]] = None,
) -> Tuple[Optional[MusafirStructuredResponse], str, Optional[str], List[Dict[str, Any]]]:
    """
    Calls configured Gemini or OpenAI endpoint asynchronously with:
      - prompts/musafir.system.md loaded as true system prompt
      - Proper multi-turn history array
      - Native function-calling tool schemas & loop
      - Pydantic JSON validation + 1 automatic retry if malformed
      - Clean stream cancellation support on asyncio.CancelledError
      - Honest error reporting (never masks upstream errors as healthy verified answers)
    Returns (structured_payload_or_none, provider_used, error_notice_or_none, extra_tool_calls).
    """
    provider_pref = (settings.AI_DEFAULT_PROVIDER or "deterministic").lower()
    has_gemini = bool(settings.GEMINI_API_KEY)
    has_openai = bool(settings.OPENAI_API_KEY)

    if provider_pref == "deterministic" or (not has_gemini and not has_openai):
        return None, "deterministic_workspace_engine", None, []

    system_prompt = load_musafir_system_prompt()
    sys_full, turn_messages = _build_llm_messages(
        system_prompt=system_prompt,
        style=style,
        history=history,
        query=query,
        verification_state=verification_state,
        preloaded_context=preloaded_context,
    )
    tool_defs = get_llm_tool_definitions()
    executed_tools: List[Dict[str, Any]] = []

    use_gemini = (provider_pref == "gemini" and has_gemini) or (has_gemini and not has_openai)
    provider_name = "gemini" if use_gemini else "openai"

    async with httpx.AsyncClient(timeout=20.0) as client:
        for attempt in range(2):
            last_err: Optional[str] = None
            try:
                raw_text = ""
                if use_gemini:
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent"
                    contents = [
                        {
                            "role": "model" if m["role"] == "assistant" else "user",
                            "parts": [{"text": m["content"]}],
                        }
                        for m in turn_messages
                    ]
                    payload: Dict[str, Any] = {
                        "system_instruction": {"parts": [{"text": sys_full}]},
                        "contents": contents,
                        "tools": [{"functionDeclarations": tool_defs}],
                        "generationConfig": {"responseMimeType": "application/json"},
                    }
                    # Execute up to 2 tool rounds if model emits functionCall
                    for _ in range(3):
                        r = await client.post(url, headers={"x-goog-api-key": settings.GEMINI_API_KEY}, json=payload)
                        if r.status_code != 200:
                            last_err = f"upstream_http_{r.status_code}"
                            break
                        cand = (r.json().get("candidates") or [{}])[0]
                        parts = (cand.get("content") or {}).get("parts") or []
                        fn_calls = [p["functionCall"] for p in parts if "functionCall" in p]
                        if fn_calls and tool_executor:
                            contents.append({"role": "model", "parts": parts})
                            fn_responses = []
                            for fc in fn_calls:
                                fname = fc.get("name", "")
                                fres = tool_executor(fname)
                                executed_tools.append({"tool": fname, "status": "ok"})
                                fn_responses.append({
                                    "functionResponse": {"name": fname, "response": {"result": fres}}
                                })
                            contents.append({"role": "user", "parts": fn_responses})
                            payload["contents"] = contents
                            continue
                        raw_text = "".join(p.get("text", "") for p in parts if "text" in p).strip()
                        break
                else:
                    # OpenAI Chat Completions with tools + JSON schema mode
                    oa_msgs: List[Dict[str, Any]] = [{"role": "system", "content": sys_full}, *turn_messages]
                    oa_tools = [{"type": "function", "function": td} for td in tool_defs]
                    for _ in range(3):
                        r = await client.post(
                            "https://api.openai.com/v1/chat/completions",
                            headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                            json={
                                "model": settings.OPENAI_MODEL,
                                "messages": oa_msgs,
                                "tools": oa_tools,
                                "response_format": {"type": "json_object"},
                            },
                        )
                        if r.status_code != 200:
                            last_err = f"upstream_http_{r.status_code}"
                            break
                        msg = (r.json().get("choices") or [{}])[0].get("message") or {}
                        tcalls = msg.get("tool_calls") or []
                        if tcalls and tool_executor:
                            oa_msgs.append(msg)
                            for tc in tcalls:
                                fname = (tc.get("function") or {}).get("name", "")
                                fres = tool_executor(fname)
                                executed_tools.append({"tool": fname, "status": "ok"})
                                oa_msgs.append({
                                    "role": "tool",
                                    "tool_call_id": tc.get("id", "call_0"),
                                    "content": json.dumps(fres, ensure_ascii=False)[:4000],
                                })
                            continue
                        raw_text = (msg.get("content") or "").strip()
                        break

                if last_err:
                    break
                json_blob = _extract_json_object(raw_text) or raw_text
                parsed = MusafirStructuredResponse.model_validate_json(json_blob)
                parsed.spoken_summary = sanitize_user_facing_text(parsed.spoken_summary)
                parsed.verification_status = verification_state["status"]  # Server authoritative
                safe_summary, empty_card = enforce_empty_docs_safety(parsed.spoken_summary, verification_state, style)
                parsed.spoken_summary = safe_summary
                if empty_card and not any(c.get("kind") == "document_checklist" for c in parsed.cards):
                    parsed.cards = [empty_card, *parsed.cards]
                if on_delta_text and parsed.spoken_summary:
                    await on_delta_text(parsed.spoken_summary)
                return parsed, provider_name, None, executed_tools
            except (ValidationError, json.JSONDecodeError) as exc:
                logger.warning("Structured LLM response validation failed (attempt %d): %s", attempt + 1, type(exc).__name__)
                turn_messages.append({
                    "role": "user",
                    "content": "Previous response was not valid JSON matching the required schema. Retry once returning strictly valid JSON.",
                })
                last_err = "invalid_structured_json"
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("MUSAFIR LLM request failed cleanly: %s", type(exc).__name__)
                last_err = type(exc).__name__
                break

    return (
        None,
        "llm_unavailable",
        "I couldn't reach our live AI reasoning engine just now. Please try again in a moment.",
        executed_tools,
    )
