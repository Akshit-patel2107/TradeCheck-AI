"""
Musafir Universal Trade Expert Tool Suite & Context-Aware Query Engine.
Connects Musafir (Text WS/REST, Opportunity Map Quick-Ask, and Gemini Live Audio)
to live/verified HS, Tariff, FTA/RoO, NTM, Trade Remedies, Landed Cost, and Market Opportunity tools.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy.orm import Session

from app.services.global_trade_catalog import (
    EXPANDED_COUNTRY_PROFILES,
    GLOBAL_PRODUCTS_CATALOG,
    resolve_hs_or_clarify,
    search_global_products,
)
from app.services.ntm_compliance_service import get_regulatory_requirements_for_corridor
from app.services.opportunity_map_data import build_logistics_routes
from app.services.opportunity_map_rag import compute_weighted_opportunity_score
from app.services.tariff_fta_engine import (
    compute_customs_landed_cost_matrix,
    resolve_tariff_and_agreements,
)
from app.services.trade_source_adapters import (
    evaluate_corridor_coverage,
    fetch_uk_trade_tariff_live,
    fetch_un_comtrade_live_summary,
)

# Country alias mapping (English, Hindi/Hinglish, Gujarati/Gujlish cities/names)
# NOTE: Never match common lowercase English words like 'are', 'us', 'can' unless uppercase ISO codes!
_COUNTRY_ALIASES: Dict[str, str] = {
    "india": "IND", "bharat": "IND",
    "germany": "DEU", "deutschland": "DEU", "hamburg": "DEU",
    "uae": "ARE", "dubai": "ARE", "abu dhabi": "ARE", "emirates": "ARE",
    "usa": "USA", "united states": "USA", "america": "USA",
    "uk": "GBR", "united kingdom": "GBR", "britain": "GBR", "london": "GBR", "england": "GBR",
    "saudi": "SAU", "saudi arabia": "SAU", "ksa": "SAU", "riyadh": "SAU", "jeddah": "SAU",
    "china": "CHN", "prc": "CHN", "shanghai": "CHN", "shenzhen": "CHN",
    "netherlands": "NLD", "holland": "NLD", "rotterdam": "NLD",
    "australia": "AUS", "melbourne": "AUS", "sydney": "AUS",
    "singapore": "SGP",
    "japan": "JPN", "tokyo": "JPN",
    "korea": "KOR", "south korea": "KOR",
    "vietnam": "VNM",
    "indonesia": "IDN",
    "france": "FRA",
    "italy": "ITA",
    "canada": "CAN",
    "mexico": "MEX",
    "brazil": "BRA",
    "south africa": "ZAF",
    "nigeria": "NGA",
    "turkey": "TUR", "türkiye": "TUR",
    "egypt": "EGY",
    "thailand": "THA",
    "malaysia": "MYS",
    "poland": "POL",
    "belgium": "BEL",
    "switzerland": "CHE",
}


def resolve_country_iso3(text: Optional[str], default: Optional[str] = None) -> Optional[str]:
    if not text:
        return default
    raw = text.strip()
    clean = raw.lower()
    if raw.upper() in EXPANDED_COUNTRY_PROFILES and len(raw) == 3:
        return raw.upper()
    if clean in _COUNTRY_ALIASES:
        return _COUNTRY_ALIASES[clean]
    for iso in EXPANDED_COUNTRY_PROFILES:
        if re.search(rf"\b{iso}\b", raw):
            return iso
    for k, iso in _COUNTRY_ALIASES.items():
        if re.search(rf"\b{re.escape(k)}\b", clean):
            return iso
    return default


def _extract_corridor_from_text(text: str, history_texts: Optional[List[str]] = None) -> Tuple[str, Optional[str]]:
    """
    Extracts (origin_iso3, destination_iso3) accurately supporting phrases like:
    'China to India', 'China mathi India', 'India -> Germany', 'Dubai export', and multi-turn carry-over.
    """
    low = text.lower()
    matches: List[Tuple[int, str]] = []
    seen = set()
    for iso in EXPANDED_COUNTRY_PROFILES:
        for m in re.finditer(rf"\b{iso}\b", text):
            if iso not in seen:
                matches.append((m.start(), iso))
                seen.add(iso)
    for alias, iso in sorted(_COUNTRY_ALIASES.items(), key=lambda x: -len(x[0])):
        for m in re.finditer(rf"\b{re.escape(alias)}\b", low):
            if iso not in seen:
                matches.append((m.start(), iso))
                seen.add(iso)
    matches.sort(key=lambda x: x[0])
    ordered = [iso for _, iso in matches]

    if len(ordered) >= 2:
        # Check directional prepositions if 'import from X to Y' vs 'into Y from X'
        if re.search(r"into\s+[a-z]+\s+from\s+[a-z]+", low):
            return ordered[1], ordered[0]
        return ordered[0], ordered[1]

    if len(ordered) == 1:
        only = ordered[0]
        if any(p in low for p in [f"from {k}" for k, v in _COUNTRY_ALIASES.items() if v == only]) or f"{only.lower()} mathi" in low or f"{only.lower()} se" in low:
            # Explicit origin stated: if 'IND' mentioned elsewhere/history, destination likely IND
            return only, "IND"
        if only == "IND" and ("china" in low or "import" in low):
            return "CHN", "IND"
        return "IND", only

    # Carry forward from recent conversation turns if user asks follow-up ("What about VAT there?")
    if history_texts:
        for prev in reversed(history_texts):
            o_prev, d_prev = _extract_corridor_from_text(prev, None)
            if d_prev:
                return o_prev, d_prev

    return "IND", None


def _extract_product_from_text(text: str, history_texts: Optional[List[str]] = None) -> Optional[str]:
    low = text.lower()
    # 1. Explicit 4-10 digit HS code in text
    hs_match = re.search(r"\b(\d{6,10})\b", low)
    if hs_match:
        return hs_match.group(1)

    # 2. Match specific multi-word / non-ambiguous catalog synonyms first
    broad_ambiguous = {"stainless steel", "steel", "iron", "electronics", "rice", "textiles", "cotton", "pharma", "machinery", "chemicals"}
    specific_candidates: List[Tuple[int, str]] = []
    for p in GLOBAL_PRODUCTS_CATALOG:
        for syn in p.get("synonyms", []):
            if syn in broad_ambiguous:
                continue
            if len(syn) >= 3 and re.search(rf"\b{re.escape(syn)}\b", low):
                specific_candidates.append((len(syn), p["id"]))
    if specific_candidates:
        specific_candidates.sort(key=lambda x: x[0], reverse=True)
        return specific_candidates[0][1]

    # 3. Check broad ambiguous terms explicitly so zero-guess clarification fires
    for term in ["stainless steel", "steel", "electronics", "rice", "textiles", "cotton", "pharma", "machinery", "chemicals"]:
        if re.search(rf"\b{re.escape(term)}\b", low):
            return term

    # 4. Multi-turn memory from recent turns
    if history_texts:
        for prev in reversed(history_texts):
            found = _extract_product_from_text(prev, None)
            if found:
                return found
    return None


# ============================================================
# 15 SHARED TOOL FUNCTIONS (Direct + Gemini Live Function Calls)
# ============================================================

def tool_search_products(query: str = "", sector_code: Optional[str] = None) -> Dict[str, Any]:
    return search_global_products(query=query, sector_code=sector_code, limit=15)


def tool_resolve_hs_code(product_description: str, hs_version: str = "HS2022") -> Dict[str, Any]:
    return resolve_hs_or_clarify(product_description, hs_version=hs_version)


def tool_get_country_profile(country: str) -> Dict[str, Any]:
    iso = resolve_country_iso3(country)
    prof = EXPANDED_COUNTRY_PROFILES.get(iso or "")
    if not prof:
        return {"found": False, "country_query": country, "coverage_status": "unavailable"}
    return {"found": True, **prof}


async def tool_get_trade_statistics(product_or_hs: str, country: str, origin: str = "IND") -> Dict[str, Any]:
    prod = resolve_hs_or_clarify(product_or_hs)
    dest_iso = resolve_country_iso3(country, "DEU") or "DEU"
    orig_iso = resolve_country_iso3(origin, "IND") or "IND"
    prof = EXPANDED_COUNTRY_PROFILES.get(dest_iso)
    live = await fetch_un_comtrade_live_summary(prod["hs_code"], dest_iso, orig_iso)
    return {
        "product": prod["name"],
        "hs_code": prod["hs_code"],
        "origin": orig_iso,
        "destination": dest_iso,
        "annual_import_demand_usd_m": prof["import_demand_usd_m"] if prof else None,
        "yoy_growth_pct": prof["demand_growth_pct"] if prof else None,
        "import_dependency_pct": prof["import_dependency_pct"] if prof else None,
        "top_suppliers": prof.get("top_suppliers", []) if prof else [],
        "live_un_comtrade": live,
    }


async def tool_get_applied_tariff(destination: str, hs_code: str, origin: str = "IND") -> Dict[str, Any]:
    d = resolve_country_iso3(destination, "DEU") or "DEU"
    o = resolve_country_iso3(origin, "IND") or "IND"
    live_uk = await fetch_uk_trade_tariff_live(hs_code) if d == "GBR" else None
    return resolve_tariff_and_agreements(dest_iso3=d, origin_iso3=o, hs_code=hs_code, live_uk_tariff=live_uk)


async def tool_get_preferential_tariff(origin: str, destination: str, hs_code: str) -> Dict[str, Any]:
    t = await tool_get_applied_tariff(destination, hs_code, origin)
    return {
        "origin": t["origin_iso3"],
        "destination": t["destination_iso3"],
        "hs_code": t["hs_code"],
        "mfn_duty_pct": t["mfn_duty_pct"],
        "preferential_duty_pct": t["preferential_duty_pct"],
        "agreements": t["agreements"],
        "note": "Preferential rate applies ONLY if qualifying Origin Rule (RVC/CTC/WO) & valid Certificate of Origin are submitted.",
    }


async def tool_get_trade_agreements(origin: str, destination: str, hs_code: str = "") -> Dict[str, Any]:
    t = await tool_get_applied_tariff(destination, hs_code, origin)
    return {"origin": t["origin_iso3"], "destination": t["destination_iso3"], "agreements": t["agreements"]}


async def tool_get_rules_of_origin(origin: str, destination: str, hs_code: str) -> Dict[str, Any]:
    t = await tool_get_applied_tariff(destination, hs_code, origin)
    return {
        "origin": t["origin_iso3"],
        "destination": t["destination_iso3"],
        "hs_code": t["hs_code"],
        "rules_of_origin": [a["applicable_rule_of_origin"] for a in t.get("agreements", [])],
        "agreements": t.get("agreements", []),
    }


def tool_get_non_tariff_measures(destination: str, product_or_hs: str, origin: str = "IND") -> Dict[str, Any]:
    prod = resolve_hs_or_clarify(product_or_hs)
    d = resolve_country_iso3(destination, "DEU") or "DEU"
    o = resolve_country_iso3(origin, "IND") or "IND"
    return get_regulatory_requirements_for_corridor(
        dest_iso3=d, sector_code=prod.get("sector_code", "J"), hs_code=prod["hs_code"], origin_iso3=o
    )


async def tool_get_trade_remedies(destination: str, origin: str, hs_code: str) -> Dict[str, Any]:
    t = await tool_get_applied_tariff(destination, hs_code, origin)
    return {
        "destination": t["destination_iso3"],
        "origin": t["origin_iso3"],
        "hs_code": t["hs_code"],
        "remedies": t.get("remedies", []),
        "antidumping_pct": t.get("antidumping_pct", 0.0),
    }


async def tool_calculate_landed_cost(
    *,
    destination: str,
    origin: str = "IND",
    product_or_hs: str = "730721",
    fob_value_usd: float = 10000.0,
    freight_usd: Optional[float] = None,
    incoterm: str = "CIF",
    use_preferential: bool = False,
) -> Dict[str, Any]:
    prod = resolve_hs_or_clarify(product_or_hs)
    d = resolve_country_iso3(destination, "DEU") or "DEU"
    o = resolve_country_iso3(origin, "IND") or "IND"
    orig_prof = EXPANDED_COUNTRY_PROFILES.get(o, EXPANDED_COUNTRY_PROFILES["IND"])
    dest_prof = EXPANDED_COUNTRY_PROFILES.get(d, EXPANDED_COUNTRY_PROFILES["DEU"])
    routes = build_logistics_routes(orig_prof, dest_prof)
    fr = freight_usd if freight_usd is not None else round(sum(routes[0]["range_usd"]) / 2.0, 2)
    t = await tool_get_applied_tariff(d, prod["hs_code"], o)
    duty_rate = (
        float(t["preferential_duty_pct"])
        if (use_preferential and t.get("preferential_duty_pct") is not None)
        else float(t.get("mfn_duty_pct") or 0.0)
    )
    calc = compute_customs_landed_cost_matrix(
        purchase_price_usd=fob_value_usd,
        packaging_usd=0.0,
        inland_transport_usd=0.0,
        export_docs_usd=0.0,
        export_clearance_usd=0.0,
        freight_usd=fr,
        insurance_usd=round(fob_value_usd * 0.0035, 2),
        duty_pct=duty_rate,
        tax_pct=float(t.get("vat_pct") or 0.0),
        warehousing_usd=0.0,
        destination_transport_usd=0.0,
        selling_price_usd=round(fob_value_usd * 1.35 + fr, 2),
        fx_rate_inr=84.2,
        incoterm=incoterm,
        volume_units=10.0,
        sws_pct=float(t.get("sws_pct") or 0.0),
        antidumping_pct=float(t.get("antidumping_pct") or 0.0),
        mpf_pct=float(t.get("mpf_pct") or 0.0),
        hmf_pct=float(t.get("hmf_pct") or 0.0),
        tax_base_mode=t.get("tax_base", "cif_plus_duty"),
    )
    return {"product": prod["name"], "hs_code": prod["hs_code"], "origin": o, "destination": d, "duty_rate_used_pct": duty_rate, **calc}


async def tool_compare_export_markets(
    product_or_hs: str,
    origin: str = "IND",
    destinations: Optional[List[str]] = None,
) -> Dict[str, Any]:
    prod = resolve_hs_or_clarify(product_or_hs)
    o = resolve_country_iso3(origin, "IND") or "IND"
    orig_prof = EXPANDED_COUNTRY_PROFILES.get(o, EXPANDED_COUNTRY_PROFILES["IND"])
    targets = destinations or ["DEU", "ARE", "USA", "GBR", "SAU", "AUS"]
    rows = []
    for code in targets[:6]:
        iso = resolve_country_iso3(code)
        prof = EXPANDED_COUNTRY_PROFILES.get(iso or "")
        if not prof or iso == o:
            continue
        t = resolve_tariff_and_agreements(dest_iso3=prof["iso3"], origin_iso3=o, hs_code=prod["hs_code"])
        routes = build_logistics_routes(orig_prof, prof)
        sc = compute_weighted_opportunity_score(
            prof=prof,
            comtrade={"import_value_usd_m": prof["import_demand_usd_m"], "vintage": "2026-Q1", "limited_data": False},
            origin_prof=orig_prof,
            product=prod,
            routes=routes,
            timeframe="12m",
        )
        rows.append({
            "iso3": prof["iso3"],
            "name": prof["name"],
            "score": sc["score"],
            "mfn_duty_pct": t["mfn_duty_pct"],
            "preferential_duty_pct": t["preferential_duty_pct"],
            "vat_pct": t["vat_pct"],
            "demand_usd_m": prof["import_demand_usd_m"],
            "coverage": t["tariff_coverage_status"],
        })
    rows.sort(key=lambda r: r["score"] or 0, reverse=True)
    return {"product": prod["name"], "hs_code": prod["hs_code"], "origin": o, "markets": rows}


async def tool_get_market_opportunity(product_or_hs: str, origin: str = "IND", destination: str = "DEU") -> Dict[str, Any]:
    prod = resolve_hs_or_clarify(product_or_hs)
    o = resolve_country_iso3(origin, "IND") or "IND"
    d = resolve_country_iso3(destination, "DEU") or "DEU"
    orig_prof = EXPANDED_COUNTRY_PROFILES.get(o, EXPANDED_COUNTRY_PROFILES["IND"])
    dest_prof = EXPANDED_COUNTRY_PROFILES.get(d)
    if not dest_prof:
        return {"found": False, "coverage_status": "unavailable", "destination": d}
    live_uk = await fetch_uk_trade_tariff_live(prod["hs_code"]) if d == "GBR" else None
    live_com = await fetch_un_comtrade_live_summary(prod["hs_code"], d, o)
    tariff = resolve_tariff_and_agreements(dest_iso3=d, origin_iso3=o, hs_code=prod["hs_code"], live_uk_tariff=live_uk)
    ntm = get_regulatory_requirements_for_corridor(dest_iso3=d, sector_code=prod.get("sector_code", "J"), hs_code=prod["hs_code"], origin_iso3=o)
    cov = evaluate_corridor_coverage(dest_iso3=d, origin_iso3=o, product_res=prod, tariff_bundle=tariff, ntm_bundle=ntm, comtrade_bundle=live_com)
    routes = build_logistics_routes(orig_prof, dest_prof)
    return {
        "found": True,
        "product": prod,
        "origin": orig_prof,
        "destination": dest_prof,
        "tariff": tariff,
        "regulations": ntm,
        "coverage": cov,
        "logistics": routes[0],
        "live_comtrade": live_com,
    }


async def dispatch_musafir_trade_tool(tool_name: str, args: Dict[str, Any], db: Optional[Session] = None, org_id: Optional[str] = None) -> Dict[str, Any]:
    """Unified dispatcher for Gemini Live function declarations & backend tool agents."""
    if tool_name == "search_products":
        return tool_search_products(str(args.get("query", "")), args.get("sector_code"))
    if tool_name == "resolve_hs_code":
        return tool_resolve_hs_code(str(args.get("product_description", "")), str(args.get("hs_version", "HS2022")))
    if tool_name == "get_country_profile":
        return tool_get_country_profile(str(args.get("country", "")))
    if tool_name == "get_trade_statistics":
        return await tool_get_trade_statistics(str(args.get("product_or_hs", "")), str(args.get("country", "DEU")), str(args.get("origin", "IND")))
    if tool_name == "get_applied_tariff":
        return await tool_get_applied_tariff(str(args.get("destination", "DEU")), str(args.get("hs_code", "730721")), str(args.get("origin", "IND")))
    if tool_name == "get_preferential_tariff":
        return await tool_get_preferential_tariff(str(args.get("origin", "IND")), str(args.get("destination", "ARE")), str(args.get("hs_code", "100630")))
    if tool_name == "get_trade_agreements":
        return await tool_get_trade_agreements(str(args.get("origin", "IND")), str(args.get("destination", "ARE")), str(args.get("hs_code", "")))
    if tool_name == "get_rules_of_origin":
        return await tool_get_rules_of_origin(str(args.get("origin", "IND")), str(args.get("destination", "ARE")), str(args.get("hs_code", "")))
    if tool_name == "get_non_tariff_measures":
        return tool_get_non_tariff_measures(str(args.get("destination", "DEU")), str(args.get("product_or_hs", "")), str(args.get("origin", "IND")))
    if tool_name == "get_trade_remedies":
        return await tool_get_trade_remedies(str(args.get("destination", "USA")), str(args.get("origin", "IND")), str(args.get("hs_code", "730721")))
    if tool_name == "calculate_landed_cost":
        return await tool_calculate_landed_cost(
            destination=str(args.get("destination", "DEU")),
            origin=str(args.get("origin", "IND")),
            product_or_hs=str(args.get("product_or_hs", "730721")),
            fob_value_usd=float(args.get("fob_value_usd", 10000.0)),
            freight_usd=float(args["freight_usd"]) if args.get("freight_usd") is not None else None,
            incoterm=str(args.get("incoterm", "CIF")),
            use_preferential=bool(args.get("use_preferential", False)),
        )
    if tool_name == "compare_export_markets":
        return await tool_compare_export_markets(str(args.get("product_or_hs", "730721")), str(args.get("origin", "IND")), args.get("destinations"))
    if tool_name == "get_market_opportunity":
        return await tool_get_market_opportunity(str(args.get("product_or_hs", "730721")), str(args.get("origin", "IND")), str(args.get("destination", "DEU")))
    return {"error": f"Unknown trade intelligence tool '{tool_name}'"}


async def answer_universal_trade_query(
    *,
    query: str,
    style: str = "en",
    history_texts: Optional[List[str]] = None,
    explicit_product: Optional[str] = None,
    explicit_origin: Optional[str] = None,
    explicit_destination: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Produces a structured, source-cited, non-fabricated response for global product/tariff/FTA/RoO/NTM/opportunity questions.
    Returns None when the query is NOT a global product/market/tariff question (so workspace docs/shipments/invoices handle it normally).
    """
    low = query.lower()
    origin_iso, dest_iso = _extract_corridor_from_text(query, history_texts)
    if explicit_origin:
        origin_iso = resolve_country_iso3(explicit_origin, origin_iso) or origin_iso
    if explicit_destination:
        dest_iso = resolve_country_iso3(explicit_destination, dest_iso) or dest_iso

    prod_hint = explicit_product or _extract_product_from_text(query, history_texts)
    is_trade_domain = bool(
        prod_hint
        or dest_iso
        or any(
            k in low
            for k in [
                "tariff", "mfn", "customs duty", "import duty", "fta", "cepa", "ecta", "dcts",
                "rules of origin", "landed cost", "igst", "cbam", "saber", "fda", "antidumping",
                "anti-dumping", "hs code", "itc-hs", "export market", "compare market",
            ]
        )
    )
    if not is_trade_domain:
        return None

    prod_res = resolve_hs_or_clarify(prod_hint or query)
    if (
        not prod_hint
        and prod_res.get("hs_code") == "UNRESOLVED"
        and not any(k in low for k in ["tariff", "mfn duty", "fta", "cepa", "ecta", "dcts", "landed cost", "compare market", "cbam", "usfda", "saber"])
    ):
        return None
    # If query is ambiguous broad term AND user didn't give an explicit HS code, return clarification first
    if prod_res.get("needs_clarification") and not explicit_product:
        cand_lines = ", ".join(c["label"] for c in prod_res.get("candidate_hs_codes", [])[:4])
        qs = " ".join(prod_res.get("clarification_questions", [])[:2])
        msg = (
            f"Before estimating customs duties for '{prod_hint or query}', please clarify the exact product form — tariff rates and Rules of Origin vary sharply by 6/8-digit HS line.\n"
            f"Candidate classifications: {cand_lines}.\n"
            f"Quick clarification: {qs}"
        )
        return {
            "answer": msg,
            "card": {
                "kind": "hs_clarification",
                "title": f"HS Clarification Needed · {prod_res.get('ambiguity_category')}",
                "tone": "warn",
                "href": "/app/opportunity-map",
                "metrics": [
                    {"label": "Status", "value": "Awaiting Product Detail"},
                    {"label": "Candidates", "value": str(len(prod_res.get("candidate_hs_codes", [])))},
                ],
            },
            "sources": [{"source": "WCO HS 2022 Nomenclature", "detail": "Zero-guess customs disambiguation"}],
            "tool_log": {"tool": "resolve_hs_code", "status": "needs_clarification"},
        }

    # Market comparison query
    if ("compare" in low or "best market" in low or "which country" in low) and not explicit_destination:
        cmp_res = await tool_compare_export_markets(prod_res["id"], origin_iso)
        top3 = cmp_res.get("markets", [])[:3]
        lines = [f"{m['name']} (Score {m['score']}, MFN {m['mfn_duty_pct']}%, Pref {m['preferential_duty_pct']}%, Demand ${m['demand_usd_m']}M)" for m in top3]
        msg = (
            f"Top markets for {prod_res['name']} (HS {prod_res['hs_code']}) from {origin_iso}: " + "; ".join(lines) + ". "
            "Check destination VAT, Rules of Origin, and official portal verification in the Global Opportunity Map."
        )
        return {
            "answer": msg,
            "card": {
                "kind": "market_comparison",
                "title": f"Market Comparison · HS {prod_res['hs_code']}",
                "tone": "info",
                "href": "/app/opportunity-map",
                "metrics": [{"label": m["name"], "value": f"Score {m['score']} · {m['mfn_duty_pct']}% MFN"} for m in top3],
            },
            "sources": [{"source": "UN Comtrade / WTO TTD", "detail": f"Scored markets for HS {prod_res['hs_code']}"}],
            "tool_log": {"tool": "compare_export_markets", "status": "ok"},
        }

    d_iso = dest_iso or "DEU"
    intel = await tool_get_market_opportunity(prod_res["id"], origin_iso, d_iso)
    if not intel.get("found"):
        return {
            "answer": f"No reliable bilateral schedule is indexed for destination '{d_iso}' right now. Consult WTO Tariff & Trade Data (https://ttd.wto.org/).",
            "card": None,
            "sources": [{"source": "WTO TTD", "detail": "Unavailable corridor"}],
            "tool_log": {"tool": "get_market_opportunity", "status": "unavailable"},
        }

    tariff = intel["tariff"]
    ntm = intel["regulations"]
    cov = intel["coverage"]
    dest_name = intel["destination"]["name"]
    orig_name = intel["origin"]["name"]

    pref_txt = (
        f"{tariff['preferential_duty_pct']}% under {tariff['agreements'][0]['name']} (IF Rules of Origin + CoO verified)"
        if tariff.get("agreements") and tariff.get("preferential_duty_pct") is not None
        else "No active bilateral FTA discount verified"
    )
    remedy_txt = ", ".join(r["title"] for r in tariff.get("remedies", [])) or "None flagged in baseline"
    ntm_txt = "; ".join(m["title"] for m in ntm.get("all_measures", [])[:3]) or ", ".join(ntm.get("baseline_certifications", [])[:4]) or "Standard customs entry"

    # Compute example landed cost breakdown on $10,000 FOB baseline if user asks about cost or GST/IGST/VAT
    fob_amt = 10000.0
    m_val = re.search(r"(?:usd|\$)\s*(\d[\d,]*(?:\.\d+)?)", low)
    if m_val:
        try:
            fob_amt = max(100.0, float(m_val.group(1).replace(",", "")))
        except ValueError:
            pass
    lc = await tool_calculate_landed_cost(destination=d_iso, origin=origin_iso, product_or_hs=prod_res["id"], fob_value_usd=fob_amt)

    answer_text = (
        f"1) HS Code: {prod_res['hs_code']} ({prod_res['name']}, {prod_res.get('sector_name')}).\n"
        f"2) Corridor: {orig_name} -> {dest_name} ({intel['destination']['customs_territory']}).\n"
        f"3) MFN Applied Duty: {tariff['mfn_duty_pct']}% | Preferential Rate: {pref_txt}.\n"
        f"4) Destination Import Taxes: {tariff['vat_pct']}% ({tariff['vat_name']}) computed on statutory customs base ({tariff['tax_base']}).\n"
        f"5) Trade Remedies / Surtaxes: {remedy_txt}.\n"
        f"6) Mandatory Compliance & NTMs: {ntm_txt}.\n"
        f"7) Illustrative Landed Border Check (FOB ${fob_amt:,.0f}): CIF ${lc['cif_value_usd']:,.2f}, Duty ${lc['import_duty_usd']:,.2f}, Import VAT/IGST ${lc['import_taxes_usd']:,.2f}, Total Landed ${lc['total_landed_cost_usd']:,.2f}.\n"
        f"8) Coverage & Provenance [{cov['overall_coverage_status'].upper()}]: {tariff['source_authority']} ({tariff['source_url']}). Confirm binding 8/10-digit line with a licensed CHA."
    )

    if style == "hi":
        answer_text = (
            f"{orig_name} से {dest_name} के लिए {prod_res['name']} (HS {prod_res['hs_code']}): "
            f"MFN कस्टम ड्यूटी {tariff['mfn_duty_pct']}% है; प्रेफरेंशियल रेट: {pref_txt}। "
            f"आयात टैक्स (VAT/IGST): {tariff['vat_pct']}% ({tariff['tax_base']} पर लागू)। "
            f"ज़रूरी नियम: {ntm_txt}। "
            f"अनुमानित उदाहरण (${fob_amt:,.0f} FOB): कुल लैंडेड कॉस्ट ${lc['total_landed_cost_usd']:,.2f}। स्रोत: {tariff['source_authority']}।"
        )
    elif style == "gu":
        answer_text = (
            f"{orig_name} થી {dest_name} માટે {prod_res['name']} (HS {prod_res['hs_code']}): "
            f"MFN કસ્ટમ્સ ડ્યુટી {tariff['mfn_duty_pct']}% છે; FTA/પ્રેફરેન્શિયલ: {pref_txt}. "
            f"આયાત VAT/IGST: {tariff['vat_pct']}% ({tariff['tax_base']} આધારે). "
            f"જરૂરી નિયમો: {ntm_txt}. "
            f"ઉદાહરણ (${fob_amt:,.0f} FOB): કુલ લેન્ડેડ કોસ્ટ ${lc['total_landed_cost_usd']:,.2f}. સ્રોત: {tariff['source_authority']}."
        )
    elif style == "hinglish":
        answer_text = (
            f"{orig_name} se {dest_name} ke liye {prod_res['name']} (HS {prod_res['hs_code']}): "
            f"MFN customs duty {tariff['mfn_duty_pct']}% hai, aur Preferential/FTA: {pref_txt}. "
            f"Import VAT/IGST {tariff['vat_pct']}% ({tariff['tax_base']} par calculate hota hai). "
            f"Compliance & NTM: {ntm_txt}. Remedies: {remedy_txt}. "
            f"Example (${fob_amt:,.0f} FOB): Duty ${lc['import_duty_usd']:,.2f} + VAT/IGST ${lc['import_taxes_usd']:,.2f} = Total Landed ${lc['total_landed_cost_usd']:,.2f}. Source: {tariff['source_authority']}."
        )
    elif style == "gujlish":
        answer_text = (
            f"{orig_name} thi {dest_name} mate {prod_res['name']} (HS {prod_res['hs_code']}): "
            f"MFN customs duty {tariff['mfn_duty_pct']}% chhe, ane Preferential: {pref_txt}. "
            f"Import VAT/IGST {tariff['vat_pct']}% ({tariff['tax_base']} upar ganay chhe). "
            f"Zaroori compliance: {ntm_txt}. "
            f"Example (${fob_amt:,.0f} FOB): Duty ${lc['import_duty_usd']:,.2f} + VAT/IGST ${lc['import_taxes_usd']:,.2f} = Total Landed ${lc['total_landed_cost_usd']:,.2f}. Source: {tariff['source_authority']}."
        )

    card_kind = (
        "compliance"
        if any(k in low for k in ["certif", "compliance", "regulation", "fda", "saber", "cbam", "license", "ntm", "bis"])
        else "market_snapshot"
    )
    return {
        "answer": answer_text,
        "card": {
            "kind": card_kind,
            "title": f"{orig_name} → {dest_name} · HS {prod_res['hs_code']}",
            "tone": "ok" if cov["overall_coverage_status"] == "available" else "info",
            "href": "/app/opportunity-map",
            "metrics": [
                {"label": "MFN Duty", "value": f"{tariff['mfn_duty_pct']}%"},
                {"label": "Preferential", "value": f"{tariff['preferential_duty_pct']}%" if tariff.get("preferential_duty_pct") is not None else "None"},
                {"label": "Import VAT/IGST", "value": f"{tariff['vat_pct']}%"},
                {"label": "Coverage", "value": cov["overall_coverage_status"].upper()},
            ],
        },
        "sources": [
            {"source": tariff["source_authority"], "detail": tariff["source_url"], "last_updated": tariff.get("last_verified")},
            {"source": ntm["official_portal"]["name"], "detail": ntm["official_portal"]["url"]},
        ],
        "tool_log": {"tool": "get_market_opportunity", "corridor": f"{origin_iso}->{d_iso}", "hs_code": prod_res["hs_code"], "status": cov["overall_coverage_status"]},
    }
