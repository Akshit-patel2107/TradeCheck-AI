import json
import logging
from typing import Any, Dict, List

import httpx
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import sanitize_prompt_fragment
from app.services.multilingual_nlp import detect_multilingual_profile
from app.models import (
    ComplianceCheck,
    CorrectionTask,
    DiscrepancyFinding,
    Document,
    DocumentPage,
    ExtractedField,
    LCRecord,
    Transaction,
)

logger = logging.getLogger("tradecheck.copilot")
settings = get_settings()


class CopilotLLMSchema(BaseModel):
    model_config = ConfigDict(extra="ignore")
    observed_facts: List[str] = []
    recommended_actions: List[str] = []
    limitations: str = ""


def _build_transaction_context(db: Session, tx: Transaction) -> Dict[str, Any]:
    docs = (
        db.query(Document)
        .filter(Document.transaction_id == tx.id, Document.organisation_id == tx.organisation_id, Document.deleted_at.is_(None))
        .all()
    )
    fields = (
        db.query(ExtractedField)
        .filter(ExtractedField.transaction_id == tx.id, ExtractedField.organisation_id == tx.organisation_id)
        .all()
    )
    findings = (
        db.query(DiscrepancyFinding)
        .filter(DiscrepancyFinding.transaction_id == tx.id, DiscrepancyFinding.organisation_id == tx.organisation_id)
        .all()
    )
    tasks = (
        db.query(CorrectionTask)
        .filter(CorrectionTask.transaction_id == tx.id, CorrectionTask.organisation_id == tx.organisation_id)
        .all()
    )
    lc = (
        db.query(LCRecord)
        .filter(LCRecord.transaction_id == tx.id, LCRecord.organisation_id == tx.organisation_id)
        .first()
    )
    exim = (
        db.query(ComplianceCheck)
        .filter(ComplianceCheck.transaction_id == tx.id, ComplianceCheck.organisation_id == tx.organisation_id)
        .all()
    )
    return {
        "tx": tx,
        "docs": docs,
        "fields": fields,
        "findings": findings,
        "tasks": tasks,
        "lc": lc,
        "exim": exim,
    }


def _localize_copilot(style: str, en: str, hi: str, gu: str, hinglish: str, gujlish: str) -> str:
    return {
        "hi": hi,
        "gu": gu,
        "hinglish": hinglish,
        "gujlish": gujlish,
    }.get(style, en)


def _deterministic_answer(question: str, ctx: Dict[str, Any], preferred_language: str = "auto") -> Dict[str, Any]:
    nlp = detect_multilingual_profile(question, preferred_mode=preferred_language)
    style = nlp.effective_response_style
    intents = nlp.intents
    q = f"{question.lower()} {nlp.normalized_text.lower()}"
    tx: Transaction = ctx["tx"]
    docs: List[Document] = ctx["docs"]
    fields: List[ExtractedField] = ctx["fields"]
    findings: List[DiscrepancyFinding] = ctx["findings"]
    tasks: List[CorrectionTask] = ctx["tasks"]
    lc: LCRecord | None = ctx["lc"]
    exim: List[ComplianceCheck] = ctx["exim"]

    doc_cats = [d.category for d in docs]
    citations: List[Dict[str, str]] = []
    facts: List[str] = []
    recommendations: List[str] = []

    if any(w in q for w in ["missing", "required", "upload", "gayab", "khut", "kam"]):
        core = ["Commercial Invoice", "Packing List", "Bill of Lading" if tx.shipment_mode == "sea" else "Air Waybill", "Certificate of Origin"]
        missing = [c for c in core if c not in doc_cats]
        facts.append(_localize_copilot(
            style,
            f"Uploaded documents ({len(docs)}): {', '.join(doc_cats) if doc_cats else 'None'}.",
            f"अपलोड किए गए दस्तावेज़ ({len(docs)}): {', '.join(doc_cats) if doc_cats else 'कोई नहीं'}।",
            f"અપલોડ કરેલા ડોક્યુમેન્ટ્સ ({len(docs)}): {', '.join(doc_cats) if doc_cats else 'કોઈ નહીં'}.",
            f"Uploaded documents ({len(docs)}): {', '.join(doc_cats) if doc_cats else 'None'}.",
            f"Upload karela documents ({len(docs)}): {', '.join(doc_cats) if doc_cats else 'None'}.",
        ))
        if missing:
            facts.append(_localize_copilot(
                style,
                f"Missing core/supporting categories: {', '.join(missing)}.",
                f"जरूरी दस्तावेज़ जो अभी गायब हैं: {', '.join(missing)}।",
                f"ખૂટતા મુખ્ય ડોક્યુમેન્ટ્સ: {', '.join(missing)}.",
                f"Missing core documents: {', '.join(missing)}.",
                f"Khutata mukhya documents: {', '.join(missing)}.",
            ))
            recommendations.append(_localize_copilot(
                style,
                f"Upload the missing document(s) ({', '.join(missing)}) before final bank/customs submission.",
                f"बैंक या कस्टम में जमा करने से पहले गायब दस्तावेज़ ({', '.join(missing)}) अपलोड करें।",
                f"બેંક કે કસ્ટમ્સમાં જમા કરતા પહેલા ખૂટતા ડોક્યુમેન્ટ્સ ({', '.join(missing)}) અપલોડ કરો.",
                f"Bank ya customs submit karne se pehle missing documents ({', '.join(missing)}) upload karein.",
                f"Bank ke customs submit karta pehla missing documents ({', '.join(missing)}) upload karo.",
            ))
        else:
            facts.append(_localize_copilot(
                style,
                "All core export document categories are present.",
                "सभी मुख्य एक्सपोर्ट दस्तावेज़ मौजूद हैं।",
                "બધા મુખ્ય એક્સપોર્ટ ડોક્યુમેન્ટ્સ હાજર છે.",
                "Saare core export document categories present hain.",
                "Badha mukhya export documents haajar chhe.",
            ))

    elif (
        "documents_discrepancies" in intents
        or "gst_calculation" in intents
        or any(w in q for w in ["critical", "first", "priority", "flagged", "discrepancy", "why", "invoice", "compare", "packing", "gst", "sachu", "check"])
    ):
        ordered = sorted(findings, key=lambda f: {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3, "UNVERIFIED": 4}.get(f.severity, 5))
        if "gst_calculation" in intents:
            facts.append(_localize_copilot(
                style,
                "GST check reminder: Under India GST rules, exports under LUT carry 0% IGST, while imports levy IGST on (Assessable Value + Basic Customs Duty (BCD) + Social Welfare Surcharge (SWS)).",
                "GST नियम: भारत से LUT एक्सपोर्ट पर IGST 0% (Zero-rated) होता है; इम्पोर्ट में IGST (Assessable Value + Basic Customs Duty (BCD) + Social Welfare Surcharge (SWS)) पर लगता है।",
                "GST નિયમ: LUT હેઠળ એક્સપોર્ટમાં 0% IGST લાગે છે, જ્યારે ઇમ્પોર્ટમાં IGST (Assessable Value + Basic Customs Duty (BCD) + Social Welfare Surcharge (SWS)) પર ગણાય છે.",
                "GST check note: Export under LUT par IGST 0% (zero-rated) hota hai; import par IGST (Assessable Value + Basic Customs Duty (BCD) + SWS) par lagta hai.",
                "GST calculation rule: LUT export ma 0% IGST hoy chhe; import ma IGST (Assessable Value + Basic Customs Duty (BCD) + SWS) par ganay chhe.",
            ))
        if not ordered:
            facts.append(_localize_copilot(
                style,
                "No discrepancies are currently recorded for this transaction. Run Verification if you recently uploaded documents.",
                "इस ट्रांज़ैक्शन में अभी कोई विसंगति दर्ज नहीं है। यदि हाल ही में दस्तावेज़ अपलोड किए हैं तो Verification चलाएं।",
                "આ ટ્રાન્ઝેક્શનમાં હાલ કોઈ વિસંગતતા નોંધાયેલ નથી. તાજેતરમાં ડોક્યુમેન્ટ અપલોડ કર્યા હોય તો Verification ચલાવો.",
                "Is transaction mein abhi koi discrepancy record nahi hai. Agar aapne abhi docs upload kiye hain toh Verification run karein.",
                "Aa transaction ma haal koi discrepancy record nathi. Jo tame haal ma documents upload karya hoy to Verification run karo.",
            ))
        else:
            facts.append(_localize_copilot(
                style,
                f"Detected {len(ordered)} finding(s) across {len(docs)} document(s) for transaction {tx.reference_code}.",
                f"ट्रांज़ैक्शन {tx.reference_code} के {len(docs)} दस्तावेज़ों में {len(ordered)} विसंगतियाँ/निष्कर्ष मिले।",
                f"ટ્રાન્ઝેક્શન {tx.reference_code} ના {len(docs)} ડોક્યુમેન્ટ્સમાં {len(ordered)} મુદ્દા/વિસંગતતા મળી.",
                f"Transaction {tx.reference_code} ke {len(docs)} documents mein {len(ordered)} findings detect hui hain.",
                f"Transaction {tx.reference_code} na {len(docs)} documents ma {len(ordered)} findings mali chhe.",
            ))
            for f in ordered[:5]:
                facts.append(
                    f"[{f.severity}] {f.title}: {f.doc_a_name or 'Doc A'}='{f.doc_a_value or 'N/A'}' vs "
                    f"{f.doc_b_name or 'Doc B'}='{f.doc_b_value or 'N/A'}'. Reason: {f.reason}"
                )
                recommendations.append(f"For '{f.title}': {f.recommended_action}")
                citations.append({
                    "source": f.evidence_location or f.field_name,
                    "rule": f.rule_reference or "Cross-Document Check",
                })

    elif any(w in q for w in ["lc", "letter of credit", "ucp", "credit"]):
        if not lc:
            facts.append(_localize_copilot(
                style,
                "No Letter of Credit record was extracted for this transaction.",
                "इस ट्रांज़ैक्शन के लिए कोई Letter of Credit रिकॉर्ड नहीं मिला।",
                "આ ટ્રાન્ઝેક્શન માટે કોઈ Letter of Credit રેકોર્ડ મળ્યો નથી.",
                "Is transaction ke liye koi Letter of Credit record extract nahi hua hai.",
                "Aa transaction mate koi Letter of Credit record extract thayo nathi.",
            ))
            recommendations.append("Upload the Letter of Credit document (PDF/image) and run Verification to generate the LC checklist.")
        else:
            facts.append(f"LC Number: {lc.lc_number or 'Unavailable'}, Issuing Bank: {lc.issuing_bank or 'Unavailable'}, Max Amount: {lc.currency} {lc.max_amount or 'N/A'}, Latest Shipment: {lc.latest_shipment_date or 'N/A'}.")
            for chk in (lc.checklist_results or []):
                facts.append(f"LC Check [{chk['status'].upper()}] {chk['title']}: {chk['detail']}")
                citations.append({"source": "Letter of Credit", "rule": chk.get("category_reference", "LC Consistency Check")})
            recommendations.append("Note: LC checks represent general document consistency mapping and require authorized trade-finance specialist review.")

    elif "customs_clearance" in intents or "import_duty" in intents or any(w in q for w in ["exim", "dgft", "icegate", "customs", "rbi", "compliance", "india"]):
        if not exim:
            facts.append(_localize_copilot(
                style,
                "No India EXIM compliance checks have been run yet.",
                "अभी भारत EXIM कम्प्लायंस जांच नहीं चलाई गई है।",
                "હજુ સુધી India EXIM કમ્પ્લાયન્સ ચેક ચલાવાયું નથી.",
                "Abhi India EXIM compliance checks run nahi hue hain.",
                "Haal India EXIM compliance checks run thaya nathi.",
            ))
        else:
            for c in exim:
                facts.append(f"[{c.status.upper()}] {c.rule_code} ({c.authority}): {c.explanation}")
                citations.append({"source": c.evidence or c.authority, "rule": f"{c.rule_code} (verified {c.last_verified_date})"})
            recommendations.append("Verify any warning or unverified regulatory checks against current DGFT/CBIC/RBI circulars.")

    elif any(w in q for w in ["manual", "confirm", "confidence", "unverified", "summary", "team"]):
        low_med = [f for f in fields if f.confidence_tier in {"MEDIUM", "LOW"} or f.value_status in {"ambiguous", "unreadable"}]
        open_tasks = [t for t in tasks if t.status != "resolved"]
        facts.append(f"Transaction {tx.reference_code} ({tx.seller_name} -> {tx.buyer_name}) status: {tx.verification_status}, risk: {tx.risk_level}.")
        facts.append(f"Total documents: {len(docs)} | Extracted fields: {len(fields)} | Fields needing confirmation: {len(low_med)} | Open correction tasks: {len(open_tasks)}.")
        for f in low_med[:5]:
            facts.append(f"Field '{f.field_label}' = '{f.corrected_value or f.original_value}' (Confidence {f.confidence_score:.0%}, Page {f.page_number}).")
        for t in open_tasks[:4]:
            recommendations.append(f"[{t.owner_party}] {t.suggested_resolution}")
    else:
        facts.append(_localize_copilot(
            style,
            f"Transaction {tx.reference_code} ({tx.origin_country} -> {tx.destination_country}) has {len(docs)} documents, {len(findings)} discrepancy findings, and {len(exim)} EXIM compliance checks.",
            f"ट्रांज़ैक्शन {tx.reference_code} ({tx.origin_country} -> {tx.destination_country}) में {len(docs)} दस्तावेज़, {len(findings)} विसंगतियाँ और {len(exim)} EXIM जांच दर्ज हैं।",
            f"ટ્રાન્ઝેક્શન {tx.reference_code} ({tx.origin_country} -> {tx.destination_country}) માં {len(docs)} ડોક્યુમેન્ટ્સ, {len(findings)} વિસંગતતા અને {len(exim)} EXIM ચેક છે.",
            f"Transaction {tx.reference_code} ({tx.origin_country} -> {tx.destination_country}) mein {len(docs)} documents, {len(findings)} discrepancy findings aur {len(exim)} EXIM checks hain.",
            f"Transaction {tx.reference_code} ({tx.origin_country} -> {tx.destination_country}) ma {len(docs)} documents, {len(findings)} discrepancy findings ane {len(exim)} EXIM checks chhe.",
        ))
        if findings:
            top = findings[0]
            facts.append(f"Top finding: [{top.severity}] {top.title} ({top.evidence_location}).")
            recommendations.append(top.recommended_action)
        else:
            recommendations.append(_localize_copilot(
                style,
                "Ask about missing documents, critical discrepancies, GST/LC checks, India EXIM compliance, or a team summary.",
                "गायब दस्तावेज़, मुख्य विसंगतियाँ, GST/LC जांच, या EXIM नियम के बारे में पूछें।",
                "ખૂટતા ડોક્યુમેન્ટ્સ, મુખ્ય વિસંગતતા, GST/LC ચેક કે EXIM નિયમો વિશે પૂછો.",
                "Missing documents, critical discrepancies, GST/LC checks ya India EXIM compliance ke baare mein poochiye.",
                "Missing documents, critical discrepancies, GST/LC checks ke India EXIM compliance vishe poochho.",
            ))

    answer_parts = [_localize_copilot(
        style,
        "Observed Facts (from current transaction records):",
        "दर्ज तथ्य (वर्तमान ट्रांज़ैक्शन रिकॉर्ड से):",
        "નોંધાયેલી હકીકતો (વર્તમાન ટ્રાન્ઝેક્શન રેકોર્ડમાંથી):",
        "Observed Facts (current transaction records se):",
        "Observed Facts (current transaction records mathi):",
    )]
    answer_parts.extend(f"- {item}" for item in facts)
    if recommendations:
        answer_parts.append("\n" + _localize_copilot(
            style,
            "Recommended Next Actions (requires human review):",
            "सुझाए गए अगले कदम (मानवीय समीक्षा आवश्यक):",
            "સૂચવેલા આગળના પગલાં (માનવ સમીક્ષા જરૂરી):",
            "Recommended Next Actions (human review zaroori hai):",
            "Recommended Next Actions (human review jaruri chhe):",
        ))
        answer_parts.extend(f"- {rec}" for rec in recommendations)

    return {
        "answer": "\n".join(answer_parts),
        "provider_used": "deterministic_rag",
        "detected_language": nlp.detected_style,
        "response_style": style,
        "citations": citations[:8],
        "disclaimer": "TradeCheck AI Copilot distinguishes extracted transaction facts from recommendations and does not replace legal, banking, or customs broker sign-off.",
    }


def query_transaction_copilot(db: Session, tx: Transaction, question: str, preferred_language: str = "auto") -> Dict[str, Any]:
    ctx = _build_transaction_context(db, tx)
    det = _deterministic_answer(question, ctx, preferred_language=preferred_language)
    style = det.get("response_style", "en")
    safe_q = sanitize_prompt_fragment(question)

    # If external LLM provider is configured, request structured JSON grounded strictly in retrieved context
    if settings.AI_DEFAULT_PROVIDER == "gemini" and settings.GEMINI_API_KEY:
        try:
            context_blob = _format_rag_context(ctx)
            prompt = (
                "You are TradeCheck AI Copilot for a single organisation's trade transaction. "
                f"Respond naturally in style '{style}' (e.g. English, Hindi, Gujarati, Hinglish, or Gujlish matching the user), while preserving exact technical terms (Basic Customs Duty (BCD), IGST, ITC-HS, Letter of Credit, rule codes) accurately. "
                "Answer ONLY using grounded facts inside <TRANSACTION_CONTEXT>; never invent values, clauses, or rules. "
                "Return valid JSON: {\"observed_facts\": [str], \"recommended_actions\": [str], \"limitations\": str}.\n"
                f"<TRANSACTION_CONTEXT>\n{context_blob}\n</TRANSACTION_CONTEXT>\n"
                f"<USER_QUESTION>\n{safe_q}\n</USER_QUESTION>"
            )
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent"
            resp = httpx.post(
                url,
                headers={"x-goog-api-key": settings.GEMINI_API_KEY},
                json={"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}},
                timeout=18.0,
            )
            if resp.status_code == 200:
                raw_txt = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
                parsed = CopilotLLMSchema.model_validate(json.loads(raw_txt))
                formatted = ["Observed Facts (from current transaction records):"]
                formatted.extend(f"- {item}" for item in (parsed.observed_facts or ["No additional observed items."]))
                if parsed.recommended_actions:
                    formatted.append("\nRecommended Next Actions (requires human review):")
                    formatted.extend(f"- {rec}" for rec in parsed.recommended_actions)
                if parsed.limitations:
                    formatted.append(f"\nLimitations: {parsed.limitations}")
                return {
                    "answer": "\n".join(formatted),
                    "provider_used": f"gemini:{settings.GEMINI_MODEL}",
                    "detected_language": det["detected_language"],
                    "response_style": style,
                    "citations": det["citations"],
                    "disclaimer": det["disclaimer"],
                }
            logger.warning("Gemini Copilot HTTP %s; using deterministic RAG fallback.", resp.status_code)
        except Exception as exc:
            logger.warning("Gemini Copilot failed (%s); using deterministic RAG fallback.", type(exc).__name__)

    if settings.AI_DEFAULT_PROVIDER == "openai" and settings.OPENAI_API_KEY:
        try:
            context_blob = _format_rag_context(ctx)
            resp = httpx.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                json={
                    "model": settings.OPENAI_MODEL,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": f"You are TradeCheck AI Copilot. Respond naturally in style '{style}' preserving exact technical terms (Basic Customs Duty (BCD), IGST, HS Code, rule codes). Ground every answer in <TRANSACTION_CONTEXT> and return JSON: {{\"observed_facts\": [...], \"recommended_actions\": [...], \"limitations\": \"...\"}}."},
                        {"role": "user", "content": f"<TRANSACTION_CONTEXT>\n{context_blob}\n</TRANSACTION_CONTEXT>\n<USER_QUESTION>\n{safe_q}\n</USER_QUESTION>"},
                    ],
                },
                timeout=18.0,
            )
            if resp.status_code == 200:
                raw_txt = resp.json()["choices"][0]["message"]["content"]
                parsed = CopilotLLMSchema.model_validate(json.loads(raw_txt))
                formatted = ["Observed Facts (from current transaction records):"]
                formatted.extend(f"- {item}" for item in (parsed.observed_facts or ["No additional observed items."]))
                if parsed.recommended_actions:
                    formatted.append("\nRecommended Next Actions (requires human review):")
                    formatted.extend(f"- {rec}" for rec in parsed.recommended_actions)
                if parsed.limitations:
                    formatted.append(f"\nLimitations: {parsed.limitations}")
                return {
                    "answer": "\n".join(formatted),
                    "provider_used": f"openai:{settings.OPENAI_MODEL}",
                    "detected_language": det["detected_language"],
                    "response_style": style,
                    "citations": det["citations"],
                    "disclaimer": det["disclaimer"],
                }
            logger.warning("OpenAI Copilot HTTP %s; using deterministic RAG fallback.", resp.status_code)
        except Exception as exc:
            logger.warning("OpenAI Copilot failed (%s); using deterministic RAG fallback.", type(exc).__name__)

    return det


def _format_rag_context(ctx: Dict[str, Any]) -> str:
    tx: Transaction = ctx["tx"]
    lines = [
        sanitize_prompt_fragment(f"Transaction: {tx.reference_code} | {tx.title} | {tx.origin_country} -> {tx.destination_country} | Status: {tx.verification_status} | Risk: {tx.risk_level}"),
        "Documents:",
    ]
    for d in ctx["docs"]:
        lines.append(sanitize_prompt_fragment(f"- {d.filename} ({d.category}, {d.page_count} pages, status={d.processing_status})"))
    lines.append("Extracted Fields (sample):")
    for f in ctx["fields"][:40]:
        lines.append(sanitize_prompt_fragment(f"- [{f.field_key}] {f.corrected_value or f.original_value} (page {f.page_number}, conf={f.confidence_score})"))
    lines.append("Discrepancy Findings:")
    for fn in ctx["findings"]:
        lines.append(sanitize_prompt_fragment(f"- [{fn.severity}] {fn.title}: {fn.doc_a_value} vs {fn.doc_b_value} | {fn.reason} | Evidence: {fn.evidence_location} | Rule: {fn.rule_reference}"))
    lines.append("India EXIM Checks:")
    for ex in ctx["exim"]:
        lines.append(sanitize_prompt_fragment(f"- [{ex.status}] {ex.rule_code} ({ex.authority}): {ex.explanation}"))
    return "\n".join(lines)[:12000]
