import json
import logging
import math
import re
from datetime import datetime, timezone
from io import BytesIO
from typing import Any, Dict, List, Optional, Tuple

import httpx
from pydantic import BaseModel, Field
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.core.config import get_settings
from app.core.security import sanitize_prompt_fragment

logger = logging.getLogger("tradecheck.opportunity_map.rag")
settings = get_settings()

# Weight breakdown explicitly matching Global Opportunity Map weighted specification
SCORE_WEIGHTS: Dict[str, Tuple[float, str]] = {
    "import_demand": (0.25, "Import Demand"),
    "supply_gap": (0.20, "Supply Gap"),
    "market_accessibility": (0.15, "Market Accessibility"),
    "regulatory_complexity": (0.15, "Regulatory Ease"),
    "competition": (0.10, "Competitive Room"),
    "logistics_attractiveness": (0.10, "Logistics Attractiveness"),
    "estimated_profitability": (0.05, "Estimated Profitability"),
}


class GroundedOverviewSummary(BaseModel):
    bullets: List[str] = Field(default_factory=list, max_length=4)
    can_origin_compete_verdict: str = "No reliable data"
    supply_gap_explanation: str = "No reliable data"
    risks: List[str] = Field(default_factory=list)
    opportunities: List[str] = Field(default_factory=list)
    cited_source_ids: List[str] = Field(default_factory=list)


class GroundedDecisionReport(BaseModel):
    executive_summary: str
    recommendation: str
    why_now_or_risks: List[str]
    regulatory_checklist_summary: str
    logistics_and_margin_summary: str
    competitive_strategy: str
    cited_sources: List[str]
    limitations_and_disclaimers: str


def compute_weighted_opportunity_score(
    *,
    prof: Optional[Dict[str, Any]],
    comtrade: Dict[str, Any],
    origin_prof: Dict[str, Any],
    product: Dict[str, Any],
    routes: List[Dict[str, Any]],
    timeframe: str = "12m",
    month: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Deterministic weighted Opportunity Score (backend-computed):
      25% Import Demand | 20% Supply Gap | 15% Market Accessibility
      15% Regulatory Complexity | 10% Competition | 10% Logistics Attractiveness | 5% Est. Profitability
    Lowers confidence rather than fabricating missing metrics.
    """
    if not prof or comtrade.get("limited_data"):
        return {
            "score": None,
            "confidence": 28,
            "limited_data": True,
            "factors": [],
            "why_this_score": {
                "summary": "Limited trade data indexed for this country and HS code combination. Score withheld rather than fabricated.",
                "weights": SCORE_WEIGHTS,
                "factors": [],
                "risks": ["Insufficient verified bilateral import/tariff telemetry in current environment."],
                "opportunities": ["Upload buyer inquiry or customs tariff sheet to enrich workspace."],
                "missing_or_outdated_data": ["UN Comtrade bilateral import volume", "Official Customs MFN/FTA schedule", "Freight lane benchmark"],
                "confidence": 28,
            },
        }

    # Seasonal & Timeframe adjustments (deterministic)
    horizon_adj = 1.06 if timeframe == "24m" else (0.96 if timeframe == "30d" else 1.0)
    month_num = month if isinstance(month, int) else 6
    seasonal_adj = 1.0 + 0.04 * math.sin((month_num - 3) * math.pi / 6.0)
    if prof["iso3"] == origin_prof["iso3"]:
        horizon_adj *= 0.65

    raw_demand = min(100.0, max(15.0, (comtrade["import_value_usd_m"] / 11.5) * horizon_adj * seasonal_adj + prof["demand_growth_pct"] * 1.4))
    gap_base = 86.0 if prof["has_genuine_gap"] else (25.0 if prof["supply_gap_class"] == "surplus_exporter" else 54.0)
    raw_gap = min(100.0, max(10.0, gap_base * (prof["import_dependency_pct"] / 70.0) * 0.9))
    eff_duty = prof["fta_duty_pct"] if origin_prof["iso3"] == "IND" else prof["mfn_duty_pct"]
    raw_access = min(100.0, max(15.0, prof["market_access"] - eff_duty * 1.2 - prof["antidumping_pct"] * 2.5))
    raw_reg = float(prof["reg_complexity"])
    raw_comp = max(15.0, min(95.0, 105.0 - prof["competition_intensity"]))
    sea_route = routes[0] if routes else None
    sea_days = sea_route["transit_days"] if sea_route else prof["sea_days"]
    raw_log = min(98.0, max(25.0, prof["logistics_score"] - max(0, sea_days - 18) * 0.45))

    # Profitability estimate component
    base_unit = float(product.get("base_unit_price_usd", 100.0))
    margin_est = max(6.0, min(32.0, 26.0 - eff_duty * 0.8 - (sea_days * 0.22)))
    raw_profit = min(96.0, max(20.0, margin_est * 3.1))

    raw_map = {
        "import_demand": round(raw_demand, 1),
        "supply_gap": round(raw_gap, 1),
        "market_accessibility": round(raw_access, 1),
        "regulatory_complexity": round(raw_reg, 1),
        "competition": round(raw_comp, 1),
        "logistics_attractiveness": round(raw_log, 1),
        "estimated_profitability": round(raw_profit, 1),
    }

    total_score = 0.0
    factor_rows = []
    for key, (weight, label) in SCORE_WEIGHTS.items():
        val = raw_map[key]
        contrib = round(val * weight, 2)
        total_score += contrib
        factor_rows.append({
            "key": key,
            "label": label,
            "weight_pct": round(weight * 100),
            "raw_score": val,
            "weighted_contribution": contrib,
            "source_id": "SRC-UN-COMTRADE" if key in ("import_demand", "supply_gap", "competition") else (
                "SRC-WTO-TARIFF" if key in ("market_accessibility", "regulatory_complexity") else "SRC-FREIGHT-EST"
            ),
        })

    confidence = int(prof.get("confidence", 80)) - int(product.get("confidence_penalty", 0))
    if not comtrade.get("live_fetched"):
        confidence = max(45, confidence - 4)
    confidence = max(25, min(98, confidence))

    missing_flags: List[str] = []
    if not comtrade.get("live_fetched"):
        missing_flags.append("UN Comtrade live API returned fallback reference vintage (2025-Q4); verify current monthly customs release.")
    if product.get("hs_code") == "UNVERIFIED-HS":
        missing_flags.append("Product HS code unverified — confirm 8-digit ITC-HS / target tariff heading with licensed CHA.")
    if prof["antidumping_pct"] > 0:
        missing_flags.append(f"Anti-dumping / safeguard duty ({prof['antidumping_pct']}%) flagged — verify exporter-specific rate.")

    risks = [
        f"Logistics transit {sea_days} days via {prof['port']} — carrier freight basis is an estimate, not a binding quote.",
        f"Compliance gate: {prof['certifications'][0] if prof['certifications'] else 'Destination customs clearance checks required'}.",
    ]
    if prof["news_pulse"] == "red":
        risks.insert(0, "Recent red trade/regulatory news pulse requires elevated buyer & FX risk review.")

    opportunities = [
        f"{prof['name']} shows {prof['demand_growth_pct']}% YoY import demand growth (${comtrade['import_value_usd_m']}M).",
        f"Preferential / MFN tariff structure: {eff_duty}% duty from {origin_prof['name']} ({prof['fta_note']}).",
    ]
    if prof["has_genuine_gap"]:
        opportunities.insert(0, f"Genuine import supply gap ({prof['import_dependency_pct']}% import dependency).")

    return {
        "score": round(total_score, 1),
        "confidence": confidence,
        "limited_data": False,
        "estimated_margin_pct": round(margin_est, 1),
        "effective_duty_pct": eff_duty,
        "why_this_score": {
            "score": round(total_score, 1),
            "confidence": confidence,
            "formula": "0.25*Demand + 0.20*Gap + 0.15*Access + 0.15*RegEase + 0.10*Competition + 0.10*Logistics + 0.05*Profit",
            "factors": factor_rows,
            "risks": risks,
            "opportunities": opportunities,
            "missing_or_outdated_data": missing_flags,
        },
    }


def _cosine_similarity(a: List[float], b: List[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na > 0 and nb > 0 else 0.0


async def _gemini_embed_batch(texts: List[str]) -> Optional[List[List[float]]]:
    """Uses Gemini embeddings API to vectorize regulation & news chunks when GEMINI_API_KEY is active."""
    if not settings.GEMINI_API_KEY or not texts:
        return None
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:batchEmbedContents?key={settings.GEMINI_API_KEY}"
            requests_body = [
                {"model": "models/text-embedding-004", "content": {"parts": [{"text": t[:1200]}]}}
                for t in texts[:12]
            ]
            r = await client.post(url, json={"requests": requests_body})
            if r.status_code == 200:
                embs = r.json().get("embeddings") or []
                return [e.get("values", []) for e in embs]
    except Exception as exc:
        logger.debug("Gemini embedding skipped/fallback: %s", exc)
    return None


async def rank_and_truncate_chunks(query: str, chunks: List[Dict[str, Any]], max_chunks: int = 8) -> List[Dict[str, Any]]:
    """Ranks retrieved regulation/news/data chunks via Gemini Embeddings (or lexical fallback) before LLM calls."""
    if len(chunks) <= max_chunks:
        return chunks
    texts = [query] + [f"{c.get('title', '')} {c.get('text', '')}" for c in chunks]
    embs = await _gemini_embed_batch(texts)
    if embs and len(embs) == len(texts):
        q_vec = embs[0]
        scored = sorted(
            zip(chunks, embs[1:]),
            key=lambda pair: _cosine_similarity(q_vec, pair[1]),
            reverse=True,
        )
        return [c for c, _ in scored[:max_chunks]]

    q_tokens = set(re.findall(r"[a-z0-9]{3,}", query.lower()))
    def _lex_score(c: Dict[str, Any]) -> int:
        blob = f"{c.get('title', '')} {c.get('text', '')}".lower()
        return sum(1 for t in q_tokens if t in blob)
    return sorted(chunks, key=_lex_score, reverse=True)[:max_chunks]


async def _call_gemini_json(
    *,
    model: str,
    system_prompt: str,
    user_prompt: str,
    schema_cls: type[BaseModel],
) -> Optional[BaseModel]:
    if not settings.GEMINI_API_KEY:
        return None
    try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={settings.GEMINI_API_KEY}"
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": 0.15,
                "responseMimeType": "application/json",
            },
        }
        async with httpx.AsyncClient(timeout=14.0) as client:
            r = await client.post(url, json=payload)
            if r.status_code != 200 and model != settings.GEMINI_MODEL:
                # Graceful model fallback to configured GEMINI_MODEL (e.g. gemini-2.5-flash)
                url2 = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent?key={settings.GEMINI_API_KEY}"
                r = await client.post(url2, json=payload)
            if r.status_code == 200:
                j = r.json()
                txt = j["candidates"][0]["content"]["parts"][0]["text"]
                return schema_cls.model_validate(json.loads(txt))
    except Exception as exc:
        logger.warning("Gemini JSON RAG fallback triggered (%s): %s", model, exc)
    return None


async def synthesize_country_ai_summary(
    *,
    product: Dict[str, Any],
    origin: Dict[str, Any],
    dest: Optional[Dict[str, Any]],
    score_bundle: Dict[str, Any],
    chunks: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Uses Gemini Flash (grounded strictly on retrieved & ranked chunks) to summarize overview,
    supply-gap drivers, and origin competitiveness — or deterministic cited fallback if key absent.
    """
    ranked = await rank_and_truncate_chunks(
        f"{product['name']} {origin['name']} to {dest['name'] if dest else ''} tariff demand gap logistics",
        chunks,
        max_chunks=7,
    )
    if not dest or score_bundle.get("limited_data"):
        return {
            "bullets": [
                "No reliable data: live bilateral statistics and customs duty rates for this destination require verification.",
                "Select a major trade corridor or inspect official UN Comtrade / WTO portals directly.",
            ],
            "can_origin_compete_verdict": "No reliable data — bilateral price index and supplier shares missing.",
            "supply_gap_explanation": "No reliable data — domestic production vs. consumption series unavailable.",
            "provider": "deterministic_grounded",
            "cited_source_ids": [c["source_id"] for c in ranked if c.get("source_id")],
        }

    sys_prompt = (
        "You are TradeCheck AI's Senior Trade Intelligence Analyst.\n"
        "STRICT GROUNDING RULES:\n"
        "1. Use ONLY facts explicitly present in the RETRIEVED_CHUNKS JSON below.\n"
        "2. If a specific fact or metric is missing, write 'No reliable data' — NEVER fabricate tariff rates, volumes, or dates.\n"
        "3. Cite exact source_id values (e.g. [SRC-UN-COMTRADE]) in every bullet.\n"
        "4. Output strictly JSON matching {bullets: string[<=4], can_origin_compete_verdict: string, "
        "supply_gap_explanation: string, risks: string[], opportunities: string[], cited_source_ids: string[]}.\n"
    )
    user_prompt = (
        f"Corridor: {origin['name']} ({origin['iso3']}) -> {dest['name']} ({dest['iso3']})\n"
        f"Product: {product['name']} (HS {product['hs_code']})\n"
        f"Deterministic Score: {score_bundle.get('score')} (Confidence {score_bundle.get('confidence')}%)\n"
        f"RETRIEVED_CHUNKS:\n{sanitize_prompt_fragment(json.dumps(ranked, ensure_ascii=False))[:5500]}"
    )

    llm_res = await _call_gemini_json(
        model=settings.GEMINI_MODEL or "gemini-3.5-flash-lite",
        system_prompt=sys_prompt,
        user_prompt=user_prompt,
        schema_cls=GroundedOverviewSummary,
    )
    if llm_res:
        return {**llm_res.model_dump(), "provider": f"gemini_flash ({settings.GEMINI_MODEL})"}

    # Grounded deterministic synthesis citing real retrieved chunk IDs
    eff_duty = score_bundle.get("effective_duty_pct", dest["mfn_duty_pct"])
    gap_text = (
        f"Genuine supply shortage: domestic production (~{dest['domestic_production_mt']:,} MT) covers under half of "
        f"{dest['consumption_mt']:,} MT consumption, driving {dest['import_dependency_pct']}% import dependency [SRC-UN-COMTRADE]."
        if dest["has_genuine_gap"]
        else f"Steady structural import demand ({dest['import_dependency_pct']}% import dependency) alongside established domestic supply [SRC-UN-COMTRADE]."
    )
    origin_entry = next((s for s in dest["top_suppliers"] if s["country"].lower() == origin["name"].lower()), None)
    compete_text = (
        f"Competitive: {origin['name']} currently holds {origin_entry['share_pct']}% import share with an average landed price index of "
        f"{origin_entry['avg_price_index']}x vs market median (~{round((1 - origin_entry['avg_price_index']) * 100, 1)}% cost edge) [SRC-UN-COMTRADE]."
        if origin_entry
        else f"{origin['name']} has room to enter as a China+1 alternative at {eff_duty}% applicable duty; verify buyer spec qualifications [SRC-WTO-TARIFF]."
    )
    return {
        "bullets": [
            f"Annual import demand in {dest['name']} stands at ${dest['import_demand_usd_m']}M (+{dest['demand_growth_pct']}% YoY) [SRC-UN-COMTRADE].",
            gap_text,
            f"Applicable customs duty is {eff_duty}% ({dest['fta_note']}) — always confirm on official customs portal [SRC-WTO-TARIFF].",
            f"Indicative ocean transit from {origin['port']} to {dest['port']} is ~{dest['sea_days']} days [SRC-FREIGHT-EST].",
        ],
        "can_origin_compete_verdict": compete_text,
        "supply_gap_explanation": gap_text,
        "provider": "deterministic_grounded",
        "cited_source_ids": list({c["source_id"] for c in ranked if c.get("source_id")}),
    }


async def generate_decision_report(
    *,
    product: Dict[str, Any],
    origin: Dict[str, Any],
    dest: Dict[str, Any],
    detail_payload: Dict[str, Any],
) -> Dict[str, Any]:
    """Uses Gemini Pro (or grounded fallback) for the Comprehensive AI Trade Decision Report."""
    sys_prompt = (
        "You are TradeCheck AI's Chief Trade Strategy & Compliance Advisor.\n"
        "Generate a rigorous, citation-backed Trade Decision Report using ONLY the supplied grounded payload.\n"
        "Never invent numbers, always cite source IDs & effective dates, state 'No reliable data' for missing fields, "
        "include mandatory customs verification disclaimer and quote vs estimate freight distinction.\n"
        "Output JSON matching GroundedDecisionReport schema."
    )
    compact = {
        "corridor": f"{origin['name']} -> {dest['name']}",
        "product": product["name"],
        "hs_code": product["hs_code"],
        "score": detail_payload.get("score_bundle"),
        "demand": detail_payload.get("demand"),
        "tariffs_rules": detail_payload.get("tariffs_rules"),
        "logistics_top": (detail_payload.get("logistics") or [])[:2],
        "competitors": detail_payload.get("competitors"),
        "sources": detail_payload.get("sources_confidence", {}).get("sources"),
    }
    llm_res = await _call_gemini_json(
        model=settings.GEMINI_MODEL or "gemini-3.5-flash-lite",
        system_prompt=sys_prompt,
        user_prompt=sanitize_prompt_fragment(json.dumps(compact, ensure_ascii=False))[:6500],
        schema_cls=GroundedDecisionReport,
    )
    if llm_res:
        return {**llm_res.model_dump(), "provider": f"gemini ({settings.GEMINI_MODEL or 'gemini-3.5-flash-lite'})"}

    sc = detail_payload.get("score_bundle", {})
    tr = detail_payload.get("tariffs_rules", {})
    lg = (detail_payload.get("logistics") or [{}])[0]
    sources_list = [f"{s['source_id']}: {s['source_name']} ({s['vintage']})" for s in detail_payload.get("sources_confidence", {}).get("sources", [])]
    return {
        "executive_summary": (
            f"Corridor Assessment: {origin['name']} to {dest['name']} for {product['name']} (HS {product['hs_code']}) "
            f"scores {sc.get('score', 'N/A')}/100 with {sc.get('confidence', 0)}% data confidence. "
            f"Target market imports ~${dest['import_demand_usd_m']}M annually (+{dest['demand_growth_pct']}% YoY) [SRC-UN-COMTRADE]."
        ),
        "recommendation": (
            "PROCEED WITH VERIFIED COMPLIANCE" if (sc.get("score") or 0) >= 70 else "CONDITIONAL — VERIFY MARGINS & RULES"
        ),
        "why_now_or_risks": sc.get("why_this_score", {}).get("opportunities", []) + sc.get("why_this_score", {}).get("risks", []),
        "regulatory_checklist_summary": (
            f"MFN Duty: {tr.get('mfn_duty_pct')}% | Effective FTA Duty: {tr.get('fta_duty_pct')}% | Import Tax/VAT: {tr.get('import_vat_pct')}%. "
            f"Mandatory certifications: {', '.join(tr.get('certifications', []))} [SRC-WTO-TARIFF]."
        ),
        "logistics_and_margin_summary": (
            f"Primary sea lane {lg.get('origin_port', origin['port'])} -> {lg.get('destination_port', dest['port'])} takes "
            f"~{lg.get('transit_days', dest['sea_days'])} days (${lg.get('total_usd', 'N/A')} {lg.get('cost_basis', 'estimate')}). "
            f"Estimated indicative margin: {sc.get('estimated_margin_pct', 'N/A')}% [SRC-FREIGHT-EST]."
        ),
        "competitive_strategy": detail_payload.get("overview", {}).get("can_origin_compete_verdict", ""),
        "cited_sources": sources_list,
        "limitations_and_disclaimers": (
            "FREIGHT NOTICE: Logistics figures are calculated estimates/indicative ranges, never binding carrier quotes. "
            "CUSTOMS DISCLAIMER: Tariff rates and compliance checklists are indicative pre-submission intelligence; confirm binding "
            "8-digit HS rules with a licensed Customs Broker (CHA) and official customs authority prior to dispatch."
        ),
        "provider": "deterministic_grounded",
    }


def render_decision_report_pdf(report: Dict[str, Any], title: str) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=36)
    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("TCH1", parent=styles["Heading1"], textColor=colors.HexColor("#0A1A3A"), fontSize=16, spaceAfter=8)
    h2 = ParagraphStyle("TCH2", parent=styles["Heading2"], textColor=colors.HexColor("#168C85"), fontSize=11, spaceBefore=10, spaceAfter=4)
    body = ParagraphStyle("TCBody", parent=styles["Normal"], textColor=colors.HexColor("#233244"), fontSize=9.5, leading=14)
    mono = ParagraphStyle("TCMono", parent=styles["Normal"], textColor=colors.HexColor("#5F6D7E"), fontSize=8.5, leading=12)

    story = [
        Paragraph("TRADECHECK AI — GLOBAL OPPORTUNITY DECISION REPORT", h1),
        Paragraph(f"{title} · Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} · Engine: {report.get('provider', 'grounded')}", mono),
        Spacer(1, 10),
        Paragraph("Executive Summary & Verdict", h2),
        Paragraph(f"<b>Recommendation:</b> {report.get('recommendation', '')}<br/>{report.get('executive_summary', '')}", body),
        Paragraph("Regulatory & Tariff Requirements", h2),
        Paragraph(report.get("regulatory_checklist_summary", ""), body),
        Paragraph("Logistics & Landed Margin Intelligence", h2),
        Paragraph(report.get("logistics_and_margin_summary", ""), body),
        Paragraph("Competitive Position", h2),
        Paragraph(report.get("competitive_strategy", ""), body),
        Paragraph("Cited Sources & Data Vintages", h2),
        Paragraph("<br/>".join(f"• {s}" for s in report.get("cited_sources", [])), mono),
        Spacer(1, 10),
        Paragraph("Compliance & Freight Disclaimers", h2),
        Paragraph(report.get("limitations_and_disclaimers", ""), mono),
    ]
    doc.build(story)
    return buf.getvalue()


def render_checklist_pdf(country_name: str, product_name: str, hs_code: str, items: List[Dict[str, Any]]) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=36)
    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("TCC1", parent=styles["Heading1"], textColor=colors.HexColor("#0A1A3A"), fontSize=15, spaceAfter=6)
    mono = ParagraphStyle("TCM", parent=styles["Normal"], textColor=colors.HexColor("#5F6D7E"), fontSize=8.5, leading=12)

    rows = [["Requirement / Document", "Category", "Verification Status", "Effective / Source"]]
    for it in items:
        rows.append([
            str(it.get("label", ""))[:68],
            str(it.get("category", "")),
            "DONE" if it.get("checked") else "PENDING",
            str(it.get("source", "Customs Schedule"))[:40],
        ])

    tbl = Table(rows, colWidths=[215, 95, 80, 130])
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0A1A3A")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#D5DFE8")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F5F7FA")]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("PADDING", (0, 0), (-1, -1), 6),
    ]))
    story = [
        Paragraph(f"TradeCheck AI Compliance Checklist — {country_name}", h1),
        Paragraph(f"Product: {product_name} (HS {hs_code}) · Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}", mono),
        Spacer(1, 10),
        tbl,
        Spacer(1, 12),
        Paragraph("CUSTOMS DISCLAIMER: Indicative pre-submission checklist only. Confirm final 8-digit HS classifications, licenses, and effective dates with a licensed Customs Broker (CHA) and official customs authority.", mono),
    ]
    doc.build(story)
    return buf.getvalue()
