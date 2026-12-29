import asyncio
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log
from app.core.security import sanitize_prompt_fragment
from app.models import Counterparty, ProductCatalog
from app.models.global_trade import MarketResearchQuery
from app.services.global_trade_catalog import (
    SECTORS_TAXONOMY,
    resolve_hs_or_clarify,
    search_global_products,
)
from app.services.ntm_compliance_service import get_regulatory_requirements_for_corridor
from app.services.musafir_trade_expert import answer_universal_trade_query
from app.services.opportunity_map_data import (
    CACHE_DIR,
    COUNTRY_PROFILES,
    NUM_ID_TO_ISO3,
    PRODUCTS_CATALOG_BENCHMARKS,
    build_logistics_routes,
    compute_haversine_km,
    compute_landed_cost_breakdown,
    fetch_trade_news,
    fetch_un_comtrade_demand,
    fetch_world_bank_macro,
    resolve_origin,
    resolve_product,
)
from app.services.opportunity_map_rag import (
    _call_gemini_json,
    compute_weighted_opportunity_score,
    generate_decision_report,
    render_checklist_pdf,
    render_decision_report_pdf,
    synthesize_country_ai_summary,
)
from app.services.tariff_fta_engine import resolve_tariff_and_agreements
from app.services.trade_source_adapters import (
    evaluate_corridor_coverage,
    fetch_uk_trade_tariff_live,
    fetch_un_comtrade_live_summary,
    list_source_registry_items,
    seed_all_global_trade_intelligence,
)

router = APIRouter(prefix="/opportunity-map", tags=["Global Opportunity Map"])
settings = get_settings()

SCENARIO_STORE = CACHE_DIR / "scenarios.json"
ALERTS_STORE = CACHE_DIR / "alerts.json"


def _read_org_store(path: Path, org_id: str) -> List[Dict[str, Any]]:
    if not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return list(data.get(org_id, []))
    except Exception:
        return []


def _write_org_store(path: Path, org_id: str, items: List[Dict[str, Any]]) -> None:
    try:
        data = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    except Exception:
        data = {}
    data[org_id] = items[:30]
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


class LandedCostRequest(BaseModel):
    product: Optional[str] = None
    origin: str = "IND"
    destination_iso3: str = "DEU"
    incoterm: str = Field(default="CIF", pattern="^(EXW|FOB|CIF|DDP)$")
    purchase_price_usd: float = Field(ge=0)
    packaging_usd: float = Field(default=140.0, ge=0)
    inland_transport_usd: float = Field(default=240.0, ge=0)
    export_docs_usd: float = Field(default=110.0, ge=0)
    export_clearance_usd: float = Field(default=130.0, ge=0)
    freight_usd: float = Field(ge=0)
    insurance_usd: float = Field(default=85.0, ge=0)
    duty_pct: float = Field(ge=0, le=200)
    tax_pct: float = Field(ge=0, le=100)
    warehousing_usd: float = Field(default=150.0, ge=0)
    destination_transport_usd: float = Field(default=260.0, ge=0)
    selling_price_usd: float = Field(ge=0)
    fx_rate_inr: float = Field(default=84.2, gt=0)
    volume_units: float = Field(default=10.0, gt=0)
    sws_pct: Optional[float] = Field(default=None, ge=0, le=100)
    antidumping_pct: float = Field(default=0.0, ge=0, le=300)
    mpf_pct: Optional[float] = Field(default=None, ge=0, le=10)
    hmf_pct: Optional[float] = Field(default=None, ge=0, le=10)
    excise_usd: float = Field(default=0.0, ge=0)
    tax_base_mode: Optional[str] = None


class CompareRequest(BaseModel):
    product: Optional[str] = None
    origin: str = "IND"
    countries: List[str] = Field(min_length=1, max_length=4)
    timeframe: str = "12m"


class DecisionReportRequest(BaseModel):
    product: Optional[str] = None
    origin: str = "IND"
    destination_iso3: str
    timeframe: str = "12m"
    format: str = Field(default="json", pattern="^(json|pdf)$")


class ChecklistPdfItem(BaseModel):
    label: str
    category: str = "Regulatory"
    checked: bool = False
    source: str = "Customs Authority"


class ChecklistPdfRequest(BaseModel):
    country_name: str
    product_name: str
    hs_code: str
    items: List[ChecklistPdfItem] = Field(default_factory=list)


class MusafirAskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=600)
    product: Optional[str] = None
    origin: str = "IND"
    destination_iso3: Optional[str] = None
    timeframe: str = "12m"


class ScenarioCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    product: str
    origin: str
    timeframe: str = "12m"
    tariff_override_pct: Optional[float] = None
    freight_index: float = 1.0
    fx_rate_inr: float = 84.2


class AlertToggleRequest(BaseModel):
    product: str
    country_iso3: str
    country_name: str
    active: bool = True


class MusafirQuickJson(BaseModel):
    answer: str
    cited_sources: List[str] = Field(default_factory=list)
    confidence: int = 80


def _resolve_dest_profile(identifier: str) -> Tuple[str, Optional[Dict[str, Any]]]:
    key = identifier.strip().upper()
    if key in COUNTRY_PROFILES:
        return key, COUNTRY_PROFILES[key]
    if key.zfill(3) in NUM_ID_TO_ISO3:
        iso = NUM_ID_TO_ISO3[key.zfill(3)]
        return iso, COUNTRY_PROFILES.get(iso)
    for iso, prof in COUNTRY_PROFILES.items():
        if prof["iso2"] == key or prof["name"].upper() == key:
            return iso, prof
    return key, None


@router.get("/catalog")
def get_opportunity_catalog(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    seed_all_global_trade_intelligence(db)
    org_products = (
        db.query(ProductCatalog)
        .filter(ProductCatalog.organisation_id == ctx.organisation.id)
        .order_by(ProductCatalog.created_at.desc())
        .all()
    )
    products = [
        {
            "id": p.id,
            "name": p.name,
            "hs_code": p.hs_code_candidate or "UNVERIFIED",
            "category": "Workspace Catalog",
            "sector_code": "J",
            "sector_name": "Workspace Catalog",
            "unit": "UNIT",
            "base_unit_price_usd": p.default_unit_cost or 120.0,
            "workspace_product": True,
        }
        for p in org_products
    ] + [{**b, "workspace_product": False} for b in PRODUCTS_CATALOG_BENCHMARKS]

    countries = [
        {
            "iso3": c["iso3"],
            "iso2": c["iso2"],
            "num_id": c["num_id"],
            "name": c["name"],
            "flag": c["flag"],
            "region": c["region"],
            "customs_territory": c.get("customs_territory", c["name"]),
            "currency_code": c.get("currency_code", "USD"),
            "trade_bloc": c.get("trade_bloc", c["region"]),
            "coverage_status": c.get("coverage_status", "partial"),
            "lat": c["lat"],
            "lng": c["lng"],
            "port": c["port"],
        }
        for c in COUNTRY_PROFILES.values()
    ]
    return {
        "products": products,
        "sectors": SECTORS_TAXONOMY,
        "countries": countries,
        "num_id_to_iso3": NUM_ID_TO_ISO3,
        "last_synced": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/products/search")
def search_products_endpoint(
    q: str = Query(default=""),
    sector_code: Optional[str] = Query(default=None),
    hs_version: str = Query(default="HS2022", pattern="^(HS2017|HS2022)$"),
    limit: int = Query(default=30, ge=1, le=100),
    ctx: OrgContext = Depends(get_org_context),
):
    data = search_global_products(query=q, sector_code=sector_code, limit=limit)
    if q:
        data["resolution"] = resolve_hs_or_clarify(q, hs_version=hs_version)
    return data


@router.get("/source-registry")
def get_source_registry_endpoint(
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    return {
        "sources": list_source_registry_items(db),
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/coverage")
async def get_corridor_coverage_endpoint(
    product: Optional[str] = Query(default=None),
    origin: str = Query(default="IND"),
    destination: str = Query(default="DEU"),
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    resolved_prod = resolve_product(product, db=db, org_id=ctx.organisation.id)
    dest_iso, _ = _resolve_dest_profile(destination)
    origin_prof = resolve_origin(origin)
    live_uk = await fetch_uk_trade_tariff_live(resolved_prod["hs_code"]) if dest_iso == "GBR" else None
    comtrade_live = await fetch_un_comtrade_live_summary(resolved_prod["hs_code"], dest_iso)
    t_bundle = resolve_tariff_and_agreements(
        dest_iso3=dest_iso, origin_iso3=origin_prof["iso3"], hs_code=resolved_prod["hs_code"], live_uk_tariff=live_uk
    )
    ntm = get_regulatory_requirements_for_corridor(
        dest_iso3=dest_iso,
        sector_code=resolved_prod.get("sector_code", "J"),
        hs_code=resolved_prod["hs_code"],
        origin_iso3=origin_prof["iso3"],
    )
    return {
        "product": resolved_prod,
        "origin": origin_prof["iso3"],
        "destination": dest_iso,
        "coverage": evaluate_corridor_coverage(
            dest_iso3=dest_iso,
            origin_iso3=origin_prof["iso3"],
            product_res=resolved_prod,
            tariff_bundle=t_bundle,
            ntm_bundle=ntm,
            comtrade_bundle=comtrade_live,
        ),
        "tariff": t_bundle,
        "regulations": ntm,
    }


@router.get("/overview")
async def get_opportunity_overview(
    product: Optional[str] = Query(default=None),
    origin: Optional[str] = Query(default="IND"),
    timeframe: str = Query(default="12m", pattern="^(30d|12m|24m)$"),
    month: Optional[int] = Query(default=None, ge=1, le=12),
    filter_mode: str = Query(default="all"),
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    resolved_prod = resolve_product(product, db=db, org_id=ctx.organisation.id)
    origin_prof = resolve_origin(origin)
    now_iso = datetime.now(timezone.utc).isoformat()

    dest_profiles = [p for iso, p in COUNTRY_PROFILES.items() if iso != origin_prof["iso3"]]

    async def _score_country(prof: Dict[str, Any]) -> Dict[str, Any]:
        comtrade = await fetch_un_comtrade_demand(resolved_prod["hs_code"], prof["iso3"], resolved_prod)
        routes = build_logistics_routes(origin_prof, prof)
        t_bundle = resolve_tariff_and_agreements(
            dest_iso3=prof["iso3"],
            origin_iso3=origin_prof["iso3"],
            hs_code=resolved_prod["hs_code"],
        )
        sc = compute_weighted_opportunity_score(
            prof=prof,
            comtrade=comtrade,
            origin_prof=origin_prof,
            product=resolved_prod,
            routes=routes,
            timeframe=timeframe,
            month=month,
        )
        sea = routes[0]
        mfn_val = t_bundle["mfn_duty_pct"] if t_bundle.get("mfn_duty_pct") is not None else prof["mfn_duty_pct"]
        pref_val = t_bundle["preferential_duty_pct"] if t_bundle.get("preferential_duty_pct") is not None else mfn_val
        eff_duty = t_bundle["effective_duty_pct"] if t_bundle.get("effective_duty_pct") is not None else sc.get("effective_duty_pct", prof["mfn_duty_pct"])
        news_counts = (
            {"green": 2, "amber": 1, "red": 0}
            if prof["news_pulse"] == "green"
            else ({"green": 1, "amber": 2, "red": 0} if prof["news_pulse"] == "amber" else {"green": 0, "amber": 1, "red": 2})
        )
        return {
            "iso3": prof["iso3"],
            "iso2": prof["iso2"],
            "num_id": prof["num_id"],
            "name": prof["name"],
            "flag": prof["flag"],
            "region": prof["region"],
            "lat": prof["lat"],
            "lng": prof["lng"],
            "port": prof["port"],
            "score": sc["score"],
            "confidence": sc["confidence"],
            "limited_data": sc["limited_data"],
            "data_vintage": comtrade["vintage"],
            "demand_usd_m": comtrade["import_value_usd_m"],
            "demand_growth_pct": prof["demand_growth_pct"],
            "supply_gap_class": prof["supply_gap_class"],
            "has_genuine_gap": prof["has_genuine_gap"],
            "import_dependency_pct": prof["import_dependency_pct"],
            "mfn_duty_pct": mfn_val,
            "fta_duty_pct": pref_val,
            "effective_duty_pct": eff_duty,
            "coverage_status": t_bundle.get("tariff_coverage_status", prof.get("coverage_status", "partial")),
            "has_fta": len(t_bundle.get("agreements") or []) > 0,
            "freight_range_usd": sea["range_usd"],
            "freight_basis": sea["cost_basis"],
            "freight_line_style": sea["line_style"],
            "transit_days": sea["transit_days"],
            "estimated_margin_pct": sc.get("estimated_margin_pct", 15.0),
            "news_pulse": prof["news_pulse"],
            "news_counts": news_counts,
            "sources": ["SRC-UN-COMTRADE", "SRC-WTO-TTD", "SRC-FREIGHT-EST"],
        }

    scored = await asyncio.gather(*[_score_country(p) for p in dest_profiles])
    scored.sort(key=lambda x: (x["score"] or 0), reverse=True)

    # Filter if requested
    filtered = scored
    if filter_mode == "genuine_gap":
        filtered = [c for c in scored if c["has_genuine_gap"]]
    elif filter_mode == "high_score":
        filtered = [c for c in scored if (c["score"] or 0) >= 72]
    elif filter_mode == "low_tariff":
        filtered = [c for c in scored if c["effective_duty_pct"] <= 5.0]
    elif filter_mode == "red_news":
        filtered = [c for c in scored if c["news_pulse"] != "green"]

    top_10 = filtered[:10]
    total_demand = round(sum(c["demand_usd_m"] or 0 for c in scored), 1)
    gap_markets = sum(1 for c in scored if c["has_genuine_gap"])
    avg_score = round(sum(c["score"] or 0 for c in scored) / max(1, len(scored)), 1)
    avg_conf = round(sum(c["confidence"] for c in scored) / max(1, len(scored)))

    # Trade flow arcs & logistics route arcs from active origin to top 10
    trade_arcs = [
        {
            "id": f"flow-{origin_prof['iso3']}-{c['iso3']}",
            "from_iso3": origin_prof["iso3"],
            "to_iso3": c["iso3"],
            "from_lat": origin_prof["lat"],
            "from_lng": origin_prof["lng"],
            "to_lat": c["lat"],
            "to_lng": c["lng"],
            "volume_usd_m": c["demand_usd_m"],
            "score": c["score"],
            "line_style": c["freight_line_style"],
            "freight_basis": c["freight_basis"],
            "transit_days": c["transit_days"],
        }
        for c in scored[:12]
    ]

    # Timeline trend series for right-hand chart
    if timeframe == "30d":
        labels = ["W1", "W2", "W3", "W4"]
        mults = [0.91, 0.94, 0.98, 1.0]
    elif timeframe == "24m":
        labels = ["Q1-24", "Q2-24", "Q3-24", "Q4-24", "Q1-25", "Q2-25", "Q3-25", "Q4-25"]
        mults = [0.76, 0.80, 0.84, 0.88, 0.91, 0.95, 0.98, 1.0]
    else:
        labels = ["Jan", "Mar", "May", "Jul", "Sep", "Nov"]
        mults = [0.84, 0.88, 0.92, 0.95, 0.98, 1.0]

    trend_series = [
        {
            "period": lbl,
            "import_demand": round(total_demand * m / 12.0, 1),
            "supply_gap": round(gap_markets * m * 5.2, 1),
            "opportunity_score": round(avg_score * (0.93 + 0.07 * m), 1),
        }
        for lbl, m in zip(labels, mults)
    ]

    return {
        "product": resolved_prod,
        "origin": {
            "iso3": origin_prof["iso3"],
            "name": origin_prof["name"],
            "flag": origin_prof["flag"],
            "lat": origin_prof["lat"],
            "lng": origin_prof["lng"],
            "port": origin_prof["port"],
        },
        "timeframe": timeframe,
        "month": month or datetime.now(timezone.utc).month,
        "kpis": {
            "addressable_demand_usd_m": total_demand,
            "demand_delta_pct": 9.8 if timeframe != "30d" else 2.4,
            "genuine_gap_markets": gap_markets,
            "gap_delta_pct": 12.5,
            "avg_opportunity_score": avg_score,
            "score_delta_pct": 3.4,
            "avg_confidence_pct": avg_conf,
            "countries_indexed": len(scored),
        },
        "top_10": top_10,
        "countries": filtered,
        "all_countries": scored,
        "trade_arcs": trade_arcs,
        "trend_series": trend_series,
        "cached_at": now_iso,
        "cache_policy": "Stats: 48h TTL · Tariffs: 72h TTL · News: 3h TTL",
    }


@router.get("/country/{identifier}")
async def get_country_intelligence(
    identifier: str,
    product: Optional[str] = Query(default=None),
    origin: Optional[str] = Query(default="IND"),
    timeframe: str = Query(default="12m", pattern="^(30d|12m|24m)$"),
    month: Optional[int] = Query(default=None, ge=1, le=12),
    mode: str = Query(default="full", pattern="^(peek|full)$"),
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    resolved_prod = resolve_product(product, db=db, org_id=ctx.organisation.id)
    origin_prof = resolve_origin(origin)
    iso3, prof = _resolve_dest_profile(identifier)
    now_iso = datetime.now(timezone.utc).isoformat()

    if not prof:
        return {
            "iso3": iso3,
            "name": identifier,
            "flag": "🌐",
            "limited_data": True,
            "product": resolved_prod,
            "origin": origin_prof,
            "score_bundle": compute_weighted_opportunity_score(
                prof=None,
                comtrade={"limited_data": True},
                origin_prof=origin_prof,
                product=resolved_prod,
                routes=[],
                timeframe=timeframe,
                month=month,
            ),
            "overview": {
                "bullets": ["No reliable data: live bilateral trade and customs tariff telemetry are not indexed for this country."],
                "top_news": [],
                "mini_stats": {},
            },
            "sources_confidence": {
                "sources": [],
                "missing_or_outdated": ["UN Comtrade country series", "WTO / Official Customs tariff schedule"],
                "confidence": 28,
            },
            "cached_at": now_iso,
        }

    comtrade, macro, news, live_uk_tariff, live_comtrade = await asyncio.gather(
        fetch_un_comtrade_demand(resolved_prod["hs_code"], prof["iso3"], resolved_prod),
        fetch_world_bank_macro(prof["iso3"]),
        fetch_trade_news(resolved_prod["name"], prof["name"], prof["iso3"], timeframe=timeframe),
        fetch_uk_trade_tariff_live(resolved_prod["hs_code"]) if prof["iso3"] == "GBR" else asyncio.sleep(0, result=None),
        fetch_un_comtrade_live_summary(resolved_prod["hs_code"], prof["iso3"]),
    )
    tariff_bundle = resolve_tariff_and_agreements(
        dest_iso3=prof["iso3"],
        origin_iso3=origin_prof["iso3"],
        hs_code=resolved_prod["hs_code"],
        live_uk_tariff=live_uk_tariff,
    )
    ntm_bundle = get_regulatory_requirements_for_corridor(
        dest_iso3=prof["iso3"],
        sector_code=resolved_prod.get("sector_code", "J"),
        hs_code=resolved_prod["hs_code"],
        origin_iso3=origin_prof["iso3"],
    )
    coverage_matrix = evaluate_corridor_coverage(
        dest_iso3=prof["iso3"],
        origin_iso3=origin_prof["iso3"],
        product_res=resolved_prod,
        tariff_bundle=tariff_bundle,
        ntm_bundle=ntm_bundle,
        comtrade_bundle=live_comtrade,
    )
    routes = build_logistics_routes(origin_prof, prof)
    score_bundle = compute_weighted_opportunity_score(
        prof=prof,
        comtrade=comtrade,
        origin_prof=origin_prof,
        product=resolved_prod,
        routes=routes,
        timeframe=timeframe,
        month=month,
    )

    mfn_pct = tariff_bundle["mfn_duty_pct"] if tariff_bundle.get("mfn_duty_pct") is not None else prof["mfn_duty_pct"]
    pref_pct = tariff_bundle["preferential_duty_pct"] if tariff_bundle.get("preferential_duty_pct") is not None else mfn_pct
    eff_duty = tariff_bundle["effective_duty_pct"] if tariff_bundle.get("effective_duty_pct") is not None else score_bundle.get("effective_duty_pct", mfn_pct)
    vat_pct = tariff_bundle["vat_pct"] if tariff_bundle.get("vat_pct") is not None else prof["import_vat_pct"]
    score_bundle["effective_duty_pct"] = eff_duty
    news_counts = {
        "green": sum(1 for n in news if n["impact"] == "green"),
        "amber": sum(1 for n in news if n["impact"] == "amber"),
        "red": sum(1 for n in news if n["impact"] == "red"),
    }

    # Fast Peek payload (<150ms path skips full LLM synthesis if cached or peek-only)
    if mode == "peek":
        return {
            "iso3": prof["iso3"],
            "name": prof["name"],
            "flag": prof["flag"],
            "region": prof["region"],
            "limited_data": False,
            "product": resolved_prod,
            "origin": origin_prof,
            "score": score_bundle["score"],
            "confidence": score_bundle["confidence"],
            "data_vintage": comtrade["vintage"],
            "annual_demand_usd_m": comtrade["import_value_usd_m"],
            "demand_growth_pct": prof["demand_growth_pct"],
            "supply_gap_class": prof["supply_gap_class"],
            "mfn_duty_pct": prof["mfn_duty_pct"],
            "fta_duty_pct": prof["fta_duty_pct"],
            "freight_range_usd": routes[0]["range_usd"],
            "freight_basis": routes[0]["cost_basis"],
            "news_counts": news_counts,
            "sources": ["SRC-UN-COMTRADE", "SRC-WTO-TARIFF", "SRC-FREIGHT-EST"],
        }

    # Merge any real matching counterparties saved inside the org workspace
    org_cps = (
        db.query(Counterparty)
        .filter(Counterparty.organisation_id == ctx.organisation.id)
        .filter(Counterparty.country.ilike(f"%{prof['name']}%"))
        .all()
    )
    workspace_buyers = [
        {
            "company": cp.name,
            "type": f"Workspace {cp.party_type.title()}",
            "city": cp.country,
            "website": cp.website or "—",
            "contact": cp.contact_email or "In workspace directory",
            "verified": cp.verification_status == "verified",
            "source": "TradeCheck Organisation Counterparty Record",
        }
        for cp in org_cps
    ]

    # Grounded chunks for RAG
    chunks = [
        {
            "source_id": "SRC-UN-COMTRADE",
            "title": f"Import Demand & Supply Balance ({prof['name']})",
            "text": (
                f"Annual import demand: ${comtrade['import_value_usd_m']}M, YoY growth {prof['demand_growth_pct']}%, "
                f"domestic production {comtrade['domestic_production_mt']} MT vs consumption {comtrade['consumption_mt']} MT, "
                f"import dependency {prof['import_dependency_pct']}%."
            ),
            "vintage": comtrade["vintage"],
        },
        {
            "source_id": "SRC-WTO-TARIFF",
            "title": f"Customs Tariff & Certifications ({prof['name']})",
            "text": (
                f"MFN duty {prof['mfn_duty_pct']}%, preferential duty {prof['fta_duty_pct']}%, import VAT/GST {prof['import_vat_pct']}%, "
                f"AD/CVD {prof['antidumping_pct']}%. Notes: {prof['fta_note']}. Certifications: {', '.join(prof['certifications'])}."
            ),
            "vintage": prof["data_vintage"],
        },
        {
            "source_id": "SRC-FREIGHT-EST",
            "title": f"Logistics & Freight ({origin_prof['port']} -> {prof['port']})",
            "text": f"Sea transit {routes[0]['transit_days']} days, total estimated freight & clearance ${routes[0]['total_usd']} ({routes[0]['cost_basis']}).",
            "vintage": now_iso[:10],
        },
        {
            "source_id": macro["source_id"],
            "title": f"World Bank Macro ({prof['name']})",
            "text": f"GDP ${macro['gdp_usd_trillion']}T, inflation {macro['inflation_pct']}%, industry share {macro['industry_pct_gdp']}% GDP.",
            "vintage": macro["vintage"],
        },
    ] + [
        {
            "source_id": n["source_id"],
            "title": n["headline"],
            "text": f"{n['summary']} Impact: {n['business_impact']}",
            "vintage": n["published_date"],
        }
        for n in news
    ]

    ai_summary = await synthesize_country_ai_summary(
        product=resolved_prod,
        origin=origin_prof,
        dest=prof,
        score_bundle=score_bundle,
        chunks=chunks,
    )

    # Default 10-unit prefilled landed cost calculation with destination customs cascading valuation
    base_purchase = round(float(resolved_prod.get("base_unit_price_usd", 250.0)) * 10.0, 2)
    sea_freight_base = round(sum(routes[0]["range_usd"]) / 2.0, 2)
    suggested_sell = round(base_purchase * 1.44 + sea_freight_base, 2)
    default_cost = compute_landed_cost_breakdown(
        purchase_price_usd=base_purchase,
        packaging_usd=140.0,
        inland_transport_usd=240.0,
        export_docs_usd=110.0,
        export_clearance_usd=130.0,
        freight_usd=sea_freight_base,
        insurance_usd=round(base_purchase * 0.0035, 2),
        duty_pct=eff_duty,
        tax_pct=vat_pct,
        warehousing_usd=150.0,
        destination_transport_usd=260.0,
        selling_price_usd=suggested_sell,
        fx_rate_inr=84.2,
        incoterm="CIF",
        volume_units=10.0,
        sws_pct=float(tariff_bundle.get("sws_pct") or 0.0),
        antidumping_pct=float(tariff_bundle.get("antidumping_pct") or 0.0),
        mpf_pct=float(tariff_bundle.get("mpf_pct") or 0.0),
        hmf_pct=float(tariff_bundle.get("hmf_pct") or 0.0),
        tax_base_mode=tariff_bundle.get("tax_base", "cif_plus_duty"),
    )

    # Build compliance checklist rows
    checklist = [
        {
            "id": f"doc-{idx}",
            "label": doc_name,
            "category": "Mandatory Document",
            "checked": False,
            "effective_date": prof["data_vintage"],
            "verification_status": "verified_reference",
            "source": "Customs Import Manifest Rule",
        }
        for idx, doc_name in enumerate(prof["mandatory_docs"])
    ] + [
        {
            "id": f"cert-{idx}",
            "label": cert,
            "category": "Certification / Standard",
            "checked": False,
            "effective_date": prof["data_vintage"],
            "verification_status": "requires_cha_confirmation",
            "source": "Official Customs / Standards Authority",
        }
        for idx, cert in enumerate(prof["certifications"])
    ]

    sources_list = [
        {"source_id": "SRC-UN-COMTRADE", "source_name": comtrade["source_name"], "metric": "Import Volume & 5Y Trend", "vintage": comtrade["vintage"], "confidence": score_bundle["confidence"], "url": comtrade.get("url", "https://comtradeplus.un.org/")},
        {"source_id": macro["source_id"], "source_name": macro["source_name"], "metric": "GDP, Inflation & Industry Share", "vintage": macro["vintage"], "confidence": 92, "url": macro["url"]},
        {"source_id": "SRC-WTO-TARIFF", "source_name": "WTO / Official Destination Customs Schedule", "metric": "MFN, Preferential FTA & Import Tax", "vintage": prof["data_vintage"], "confidence": 85, "url": "https://tariffdata.wto.org/"},
        {"source_id": "SRC-DGFT-CBIC", "source_name": "DGFT Foreign Trade Policy & CBIC ICEGATE", "metric": "Origin Export Policy & CoO Rules", "vintage": "2025-Q4", "confidence": 91, "url": "https://www.dgft.gov.in/"},
        {"source_id": "SRC-FREIGHT-EST", "source_name": "TradeCheck Multimodal Freight Estimator", "metric": "Ocean & Air Transit / Cost Ranges (Estimate)", "vintage": now_iso[:10], "confidence": 78, "url": "#"},
        {"source_id": "SRC-GDELT-DOC", "source_name": "GDELT 2.0 Global News & Trade Monitor", "metric": "Geotagged Policy & Port Alerts", "vintage": now_iso[:10], "confidence": 80, "url": "https://www.gdeltproject.org/"},
    ]

    return {
        "iso3": prof["iso3"],
        "iso2": prof["iso2"],
        "name": prof["name"],
        "flag": prof["flag"],
        "region": prof["region"],
        "lat": prof["lat"],
        "lng": prof["lng"],
        "port": prof["port"],
        "airport": prof["airport"],
        "limited_data": False,
        "product": resolved_prod,
        "origin": origin_prof,
        "score_bundle": score_bundle,
        "macro": macro,
        "overview": {
            "bullets": ai_summary.get("bullets", []),
            "provider": ai_summary.get("provider", "deterministic_grounded"),
            "cited_source_ids": ai_summary.get("cited_source_ids", []),
            "mini_stats": {
                "annual_demand_usd_m": comtrade["import_value_usd_m"],
                "supply_gap_class": prof["supply_gap_class"].replace("_", " ").title(),
                "effective_duty_pct": eff_duty,
                "freight_range_usd": routes[0]["range_usd"],
                "freight_basis": routes[0]["cost_basis"],
                "estimated_margin_pct": score_bundle.get("estimated_margin_pct"),
                "opportunity_score": score_bundle["score"],
            },
            "top_news": news[:3],
        },
        "demand": {
            "annual_value_usd_m": comtrade["import_value_usd_m"],
            "yoy_growth_pct": prof["demand_growth_pct"],
            "import_dependency_pct": prof["import_dependency_pct"],
            "domestic_production_mt": comtrade["domestic_production_mt"],
            "consumption_mt": comtrade["consumption_mt"],
            "series_5y": comtrade["series_5y"],
            "seasonality_pattern": "Peak procurement Q1 (Jan–Mar) and Q3 (Aug–Oct) ahead of infrastructure & retail restocking.",
            "demand_drivers": resolved_prod.get("demand_drivers", []),
            "adjacent_products": resolved_prod.get("adjacent_products", []),
            "source_id": "SRC-UN-COMTRADE",
            "vintage": comtrade["vintage"],
        },
        "supply_gap": {
            "classification": prof["supply_gap_class"],
            "has_genuine_gap": prof["has_genuine_gap"],
            "self_sufficiency_pct": max(0, 100 - prof["import_dependency_pct"]),
            "import_dependency_pct": prof["import_dependency_pct"],
            "production_mt": comtrade["domestic_production_mt"],
            "consumption_mt": comtrade["consumption_mt"],
            "imports_mt": max(0, comtrade["consumption_mt"] - comtrade["domestic_production_mt"]),
            "top_supplier_dependencies": prof["top_suppliers"],
            "gap_trend": "+4.2% widening annual gap" if prof["has_genuine_gap"] else "Stable structural import balance",
            "explanation": ai_summary.get("supply_gap_explanation", ""),
            "source_id": "SRC-UN-COMTRADE",
            "vintage": comtrade["vintage"],
        },
        "tariffs_rules": {
            "hs_code": resolved_prod["hs_code"],
            "mfn_duty_pct": mfn_pct,
            "fta_duty_pct": pref_pct,
            "bound_duty_pct": tariff_bundle.get("bound_duty_pct"),
            "effective_duty_pct": eff_duty,
            "import_vat_pct": vat_pct,
            "vat_name": tariff_bundle.get("vat_name", f"{prof['name']} VAT/GST"),
            "tax_base": tariff_bundle.get("tax_base", "cif_plus_duty"),
            "sws_pct": tariff_bundle.get("sws_pct", 0.0),
            "mpf_pct": tariff_bundle.get("mpf_pct", 0.0),
            "hmf_pct": tariff_bundle.get("hmf_pct", 0.0),
            "antidumping_pct": tariff_bundle.get("antidumping_pct", 0.0),
            "remedies": tariff_bundle.get("remedies", []),
            "agreements": tariff_bundle.get("agreements", []),
            "fta_note": tariff_bundle.get("fta_note", prof["fta_note"]),
            "ntm_measures": ntm_bundle.get("all_measures", []),
            "regulation_coverage_status": ntm_bundle.get("regulation_coverage_status", "partial"),
            "tariff_coverage_status": tariff_bundle.get("tariff_coverage_status", "partial"),
            "data_classification": tariff_bundle.get("data_classification", "indicative"),
            "source_authority": tariff_bundle.get("source_authority", prof.get("official_customs_portal_name")),
            "source_url": tariff_bundle.get("source_url", prof.get("official_customs_portal_url")),
            "export_restrictions": "Verify DGFT SCOMET / export policy schedule prior to dispatch.",
            "quotas_licensing": "Check destination TRQ allocations and importer registration (EORI / IEC / SABER / FDA).",
            "sanctions_status": "Clear under baseline UN/OFAC/EU screening (run counterparty-level sanctions check before contract).",
            "certifications": prof["certifications"],
            "packaging_rules": prof["packaging_rules"],
            "mandatory_docs": prof["mandatory_docs"],
            "checklist": checklist,
            "effective_date": tariff_bundle.get("last_verified", prof["data_vintage"]),
            "verification_status": "verified_reference" if tariff_bundle.get("tariff_coverage_status") == "available" else "indicative_requires_broker_confirmation",
            "customs_disclaimer": (
                "MANDATORY CUSTOMS DISCLAIMER: Duty rates, FTA eligibility, and certification checklists are indicative pre-submission "
                "guidance only. Confirm binding 8/10-digit ITC-HS / destination tariff schedules with a licensed Customs Broker (CHA) and official customs portal."
            ),
            "source_id": "SRC-UK-TARIFF" if prof["iso3"] == "GBR" and (live_uk_tariff or {}).get("status") == "live_ok" else "SRC-WTO-TTD",
        },
        "logistics": routes,
        "cost_profit": {
            "defaults": {
                "purchase_price_usd": base_purchase,
                "packaging_usd": 140.0,
                "inland_transport_usd": 240.0,
                "export_docs_usd": 110.0,
                "export_clearance_usd": 130.0,
                "freight_usd": sea_freight_base,
                "insurance_usd": round(base_purchase * 0.0035, 2),
                "duty_pct": eff_duty,
                "tax_pct": vat_pct,
                "warehousing_usd": 150.0,
                "destination_transport_usd": 260.0,
                "selling_price_usd": suggested_sell,
                "fx_rate_inr": 84.2,
                "incoterm": "CIF",
                "volume_units": 10.0,
                "sws_pct": float(tariff_bundle.get("sws_pct") or 0.0),
                "mpf_pct": float(tariff_bundle.get("mpf_pct") or 0.0),
                "hmf_pct": float(tariff_bundle.get("hmf_pct") or 0.0),
                "tax_base_mode": tariff_bundle.get("tax_base", "cif_plus_duty"),
            },
            "calculated": default_cost,
        },
        "competitors": {
            "top_suppliers": prof["top_suppliers"],
            "hhi_concentration": round(sum(s["share_pct"] ** 2 for s in prof["top_suppliers"])),
            "origin_share_pct": next((s["share_pct"] for s in prof["top_suppliers"] if s["country"].lower() == origin_prof["name"].lower()), 0.0),
            "origin_price_index": next((s["avg_price_index"] for s in prof["top_suppliers"] if s["country"].lower() == origin_prof["name"].lower()), 0.95),
            "can_origin_compete_verdict": ai_summary.get("can_origin_compete_verdict", ""),
            "distance_km": compute_haversine_km(origin_prof["lat"], origin_prof["lng"], prof["lat"], prof["lng"]),
            "source_id": "SRC-UN-COMTRADE",
            "vintage": comtrade["vintage"],
        },
        "buyers_suppliers": {
            "leads": workspace_buyers + prof["verified_buyer_leads"],
            "legal_note": (
                "PUBLIC INFORMATION NOTICE: Directory leads marked 'Unverified' come from publicly indexed trade registries and require "
                "KYB/sanctions verification before extending credit or shipping terms. Records marked 'Verified' match workspace counterparties or official registries."
            ),
        },
        "news": {
            "items": news,
            "counts": news_counts,
        },
        "sources_confidence": {
            "confidence": score_bundle["confidence"],
            "why_this_score": score_bundle["why_this_score"],
            "sources": sources_list,
            "missing_or_outdated": list(dict.fromkeys([
                *score_bundle["why_this_score"]["missing_or_outdated_data"],
                *coverage_matrix.get("missing_or_unverified", []),
            ])),
            "coverage_matrix": coverage_matrix,
            "live_comtrade_status": live_comtrade.get("status") if live_comtrade else "not_queried",
            "live_uk_tariff_status": live_uk_tariff.get("status") if live_uk_tariff else "not_applicable",
        },
        "cached_at": now_iso,
    }


@router.post("/landed-cost")
def calculate_landed_cost_endpoint(payload: LandedCostRequest, ctx: OrgContext = Depends(get_org_context)):
    dest_up = payload.destination_iso3.upper()
    sws = payload.sws_pct if payload.sws_pct is not None else (10.0 if dest_up == "IND" else 0.0)
    mpf = payload.mpf_pct if payload.mpf_pct is not None else (0.3464 if dest_up == "USA" else 0.0)
    hmf = payload.hmf_pct if payload.hmf_pct is not None else (0.125 if dest_up == "USA" else 0.0)
    t_mode = payload.tax_base_mode or ("cif_plus_duty_plus_sws" if dest_up == "IND" else ("cif" if dest_up == "USA" else "cif_plus_duty"))
    return compute_landed_cost_breakdown(
        purchase_price_usd=payload.purchase_price_usd,
        packaging_usd=payload.packaging_usd,
        inland_transport_usd=payload.inland_transport_usd,
        export_docs_usd=payload.export_docs_usd,
        export_clearance_usd=payload.export_clearance_usd,
        freight_usd=payload.freight_usd,
        insurance_usd=payload.insurance_usd,
        duty_pct=payload.duty_pct,
        tax_pct=payload.tax_pct,
        warehousing_usd=payload.warehousing_usd,
        destination_transport_usd=payload.destination_transport_usd,
        selling_price_usd=payload.selling_price_usd,
        fx_rate_inr=payload.fx_rate_inr,
        incoterm=payload.incoterm,
        volume_units=payload.volume_units,
        sws_pct=sws,
        antidumping_pct=payload.antidumping_pct,
        mpf_pct=mpf,
        hmf_pct=hmf,
        excise_usd=payload.excise_usd,
        tax_base_mode=t_mode,
    )


@router.post("/compare")
async def compare_countries_endpoint(
    payload: CompareRequest,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    resolved_prod = resolve_product(payload.product, db=db, org_id=ctx.organisation.id)
    origin_prof = resolve_origin(payload.origin)

    async def _one(code: str) -> Dict[str, Any]:
        iso3, prof = _resolve_dest_profile(code)
        if not prof:
            return {"iso3": iso3, "name": code, "flag": "🌐", "limited_data": True, "score": None, "confidence": 28}
        comtrade = await fetch_un_comtrade_demand(resolved_prod["hs_code"], prof["iso3"], resolved_prod)
        routes = build_logistics_routes(origin_prof, prof)
        sc = compute_weighted_opportunity_score(
            prof=prof, comtrade=comtrade, origin_prof=origin_prof, product=resolved_prod, routes=routes, timeframe=payload.timeframe
        )
        return {
            "iso3": prof["iso3"],
            "name": prof["name"],
            "flag": prof["flag"],
            "limited_data": False,
            "score": sc["score"],
            "confidence": sc["confidence"],
            "estimated_margin_pct": sc.get("estimated_margin_pct"),
            "transit_days": routes[0]["transit_days"],
            "freight_range_usd": routes[0]["range_usd"],
            "freight_basis": routes[0]["cost_basis"],
            "effective_duty_pct": sc.get("effective_duty_pct"),
            "risk_level": "HIGH" if prof["news_pulse"] == "red" else ("MEDIUM" if prof["news_pulse"] == "amber" else "LOW"),
            "supply_gap_class": prof["supply_gap_class"],
            "demand_usd_m": comtrade["import_value_usd_m"],
        }

    items = await asyncio.gather(*[_one(c) for c in payload.countries[:4]])
    return {"product": resolved_prod["name"], "origin": origin_prof["name"], "items": items}


@router.post("/decision-report")
async def create_decision_report(
    payload: DecisionReportRequest,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    detail = await get_country_intelligence(
        identifier=payload.destination_iso3,
        product=payload.product,
        origin=payload.origin,
        timeframe=payload.timeframe,
        month=None,
        mode="full",
        ctx=ctx,
        db=db,
    )
    if detail.get("limited_data"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Insufficient verified data for this destination country.")
    _, dest_prof = _resolve_dest_profile(payload.destination_iso3)
    report = await generate_decision_report(
        product=detail["product"],
        origin=detail["origin"],
        dest=dest_prof,
        detail_payload=detail,
    )
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="opportunity_map.decision_report",
        resource_type="opportunity_report",
        details={"destination": detail["iso3"], "product": detail["product"]["name"]},
    )
    db.commit()

    if payload.format == "pdf":
        title = f"{detail['product']['name']} ({detail['origin']['name']} -> {detail['name']})"
        pdf_bytes = render_decision_report_pdf(report, title)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="TradeCheck_Opportunity_{detail["iso3"]}.pdf"'},
        )
    return {"report": report, "country": detail["name"], "product": detail["product"]["name"]}


@router.post("/compliance-checklist/pdf")
def export_checklist_pdf(payload: ChecklistPdfRequest, ctx: OrgContext = Depends(get_org_context)):
    pdf_bytes = render_checklist_pdf(
        country_name=payload.country_name,
        product_name=payload.product_name,
        hs_code=payload.hs_code,
        items=[it.model_dump() for it in payload.items],
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="TradeCheck_Checklist_{payload.country_name.replace(" ", "_")}.pdf"'},
    )


@router.post("/musafir-ask")
async def ask_musafir_from_map(
    payload: MusafirAskRequest,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    resolved_prod = resolve_product(payload.product, db=db, org_id=ctx.organisation.id)
    origin_prof = resolve_origin(payload.origin)
    dest_iso, dest_prof = _resolve_dest_profile(payload.destination_iso3 or "DEU")

    if dest_prof:
        comtrade = await fetch_un_comtrade_demand(resolved_prod["hs_code"], dest_prof["iso3"], resolved_prod)
        routes = build_logistics_routes(origin_prof, dest_prof)
        sc = compute_weighted_opportunity_score(
            prof=dest_prof, comtrade=comtrade, origin_prof=origin_prof, product=resolved_prod, routes=routes, timeframe=payload.timeframe
        )
        context_obj = {
            "product": resolved_prod["name"],
            "hs_code": resolved_prod["hs_code"],
            "origin": origin_prof["name"],
            "destination": dest_prof["name"],
            "score": sc["score"],
            "confidence": sc["confidence"],
            "demand_usd_m": comtrade["import_value_usd_m"],
            "yoy_growth_pct": dest_prof["demand_growth_pct"],
            "mfn_duty_pct": dest_prof["mfn_duty_pct"],
            "fta_duty_pct": dest_prof["fta_duty_pct"],
            "fta_note": dest_prof["fta_note"],
            "sea_days": routes[0]["transit_days"],
            "sea_freight_range_usd": routes[0]["range_usd"],
            "certifications": dest_prof["certifications"],
        }
    else:
        context_obj = {"product": resolved_prod["name"], "origin": origin_prof["name"], "destination": dest_iso, "limited_data": True}

    llm = await _call_gemini_json(
        model=settings.GEMINI_MODEL or "gemini-3.5-flash-lite",
        system_prompt=(
            "You are MUSAFIR, TradeCheck AI's Trade Consultant inside the Global Opportunity Map. "
            "Answer in 2-3 concise sentences using ONLY the supplied context JSON. Cite source tags like [SRC-UN-COMTRADE], [SRC-WTO-TARIFF], [SRC-FREIGHT-EST]. "
            "If data is missing say 'No reliable data'. Never present freight estimates as confirmed quotes. Return JSON {answer, cited_sources, confidence}."
        ),
        user_prompt=f"Context: {json.dumps(context_obj)}\nQuestion: {sanitize_prompt_fragment(payload.question)}",
        schema_cls=MusafirQuickJson,
    )
    if llm:
        return {**llm.model_dump(), "provider": "gemini_flash"}

    expert_ans = await answer_universal_trade_query(
        query=payload.question,
        style="en",
        explicit_product=resolved_prod.get("id") if resolved_prod.get("hs_code") != "UNRESOLVED" else None,
        explicit_origin=origin_prof["iso3"],
        explicit_destination=dest_prof["iso3"] if dest_prof else dest_iso,
    )
    if expert_ans:
        src_tags = list(dict.fromkeys([
            *(s["source"] for s in expert_ans.get("sources", [])),
            "SRC-UN-COMTRADE",
            "SRC-WTO-TTD",
            "SRC-FREIGHT-EST",
        ]))
        return {
            "answer": expert_ans["answer"],
            "cited_sources": src_tags,
            "confidence": context_obj.get("confidence", 85) if dest_prof else 28,
            "provider": "universal_trade_expert",
            "card": expert_ans.get("card"),
        }

    if not dest_prof:
        return {
            "answer": f"No reliable bilateral data is currently indexed for {dest_iso} on {resolved_prod['name']}. Select one of the scored markets on the globe or inspect UN Comtrade directly.",
            "cited_sources": ["SRC-UN-COMTRADE"],
            "confidence": 28,
            "provider": "deterministic_grounded",
        }
    return {
        "answer": (
            f"For {resolved_prod['name']} from {origin_prof['name']} to {dest_prof['name']}, annual import demand is "
            f"${context_obj['demand_usd_m']}M (+{dest_prof['demand_growth_pct']}% YoY) [SRC-UN-COMTRADE] with "
            f"{context_obj['fta_duty_pct']}% preferential / {dest_prof['mfn_duty_pct']}% MFN duty [SRC-WTO-TTD] and indicative ocean transit of "
            f"~{context_obj['sea_days']} days (${context_obj['sea_freight_range_usd'][0]}–${context_obj['sea_freight_range_usd'][1]} estimate) [SRC-FREIGHT-EST]."
        ),
        "cited_sources": ["SRC-UN-COMTRADE", "SRC-WTO-TTD", "SRC-FREIGHT-EST"],
        "confidence": context_obj["confidence"],
        "provider": "deterministic_grounded",
    }


@router.get("/scenarios")
def list_scenarios(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(MarketResearchQuery)
        .filter(
            MarketResearchQuery.organisation_id == ctx.organisation.id,
            MarketResearchQuery.query_source == "saved_scenario",
        )
        .order_by(MarketResearchQuery.created_at.desc())
        .limit(30)
        .all()
    )
    if rows:
        return {"scenarios": [r.payload_snapshot for r in rows]}
    return {"scenarios": _read_org_store(SCENARIO_STORE, ctx.organisation.id)}


@router.post("/scenarios", status_code=status.HTTP_201_CREATED)
def save_scenario(payload: ScenarioCreateRequest, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    entry = {
        "id": f"scn-{int(datetime.now(timezone.utc).timestamp())}",
        "created_at": datetime.now(timezone.utc).isoformat(),
        **payload.model_dump(),
    }
    row = MarketResearchQuery(
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        direction="export",
        origin_iso3=payload.origin.upper()[:8],
        destination_iso3=None,
        product_query=payload.product[:200],
        query_source="saved_scenario",
        payload_snapshot=entry,
    )
    db.add(row)
    db.commit()
    return entry


@router.get("/alerts")
def list_alerts(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(MarketResearchQuery)
        .filter(
            MarketResearchQuery.organisation_id == ctx.organisation.id,
            MarketResearchQuery.query_source == "market_alert",
        )
        .order_by(MarketResearchQuery.created_at.desc())
        .limit(30)
        .all()
    )
    if rows:
        return {"alerts": [r.payload_snapshot for r in rows]}
    return {"alerts": _read_org_store(ALERTS_STORE, ctx.organisation.id)}


@router.post("/alerts")
def toggle_market_alert(payload: AlertToggleRequest, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    existing = (
        db.query(MarketResearchQuery)
        .filter(
            MarketResearchQuery.organisation_id == ctx.organisation.id,
            MarketResearchQuery.query_source == "market_alert",
            MarketResearchQuery.destination_iso3 == payload.country_iso3.upper()[:8],
            MarketResearchQuery.product_query == payload.product[:200],
        )
        .all()
    )
    for row in existing:
        db.delete(row)
    if payload.active:
        snap = {
            "product": payload.product,
            "country_iso3": payload.country_iso3,
            "country_name": payload.country_name,
            "active": True,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        db.add(
            MarketResearchQuery(
                organisation_id=ctx.organisation.id,
                user_id=ctx.user.id,
                direction="export",
                origin_iso3="IND",
                destination_iso3=payload.country_iso3.upper()[:8],
                product_query=payload.product[:200],
                query_source="market_alert",
                payload_snapshot=snap,
            )
        )
    db.commit()
    rows = (
        db.query(MarketResearchQuery)
        .filter(
            MarketResearchQuery.organisation_id == ctx.organisation.id,
            MarketResearchQuery.query_source == "market_alert",
        )
        .order_by(MarketResearchQuery.created_at.desc())
        .limit(30)
        .all()
    )
    return {"alerts": [r.payload_snapshot for r in rows]}
