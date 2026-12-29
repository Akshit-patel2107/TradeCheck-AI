from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.core.security import sanitize_prompt_fragment
from app.services.global_trade_catalog import resolve_hs_or_clarify, search_global_products
from app.services.multilingual_nlp import detect_multilingual_profile
from app.models import (
    Counterparty,
    MarketResearchNote,
    ProductCatalog,
    TradeOpportunity,
    Transaction,
)

router = APIRouter(tags=["Global Trade & HS Intelligence"])


class ProductCreate(BaseModel):
    sku: Optional[str] = Field(default=None, max_length=64)
    name: str = Field(min_length=2, max_length=255)
    description: Optional[str] = None
    material: Optional[str] = Field(default=None, max_length=120)
    usage: Optional[str] = Field(default=None, max_length=255)
    hs_code_candidate: Optional[str] = Field(default=None, max_length=24)
    hs_reasoning: Optional[str] = None
    default_currency: str = Field(default="INR", max_length=12)
    default_unit_cost: Optional[float] = Field(default=None, ge=0)


class HSAssistRequest(BaseModel):
    product_name: str = Field(min_length=2, max_length=255)
    description: Optional[str] = None
    material: Optional[str] = None
    usage: Optional[str] = None
    composition: Optional[str] = None
    manufacturing_details: Optional[str] = None


class MarketResearchCreate(BaseModel):
    product_name: str = Field(min_length=2, max_length=255)
    hs_code: Optional[str] = Field(default=None, max_length=24)
    origin_country: str = Field(default="India", max_length=100)
    target_country: str = Field(min_length=2, max_length=100)
    trade_direction: str = Field(default="export", pattern="^(export|import)$")


class OpportunityCreate(BaseModel):
    title: str = Field(min_length=3, max_length=255)
    counterparty_id: Optional[str] = None
    product_id: Optional[str] = None
    origin_country: str = Field(default="India", max_length=100)
    target_country: str = Field(min_length=2, max_length=100)
    estimated_value: Optional[float] = Field(default=None, ge=0)
    currency: str = Field(default="USD", max_length=12)
    stage: str = Field(default="discovered")
    next_follow_up_date: Optional[str] = None
    notes: Optional[str] = None


class OpportunityUpdate(BaseModel):
    stage: Optional[str] = None
    estimated_value: Optional[float] = Field(default=None, ge=0)
    next_follow_up_date: Optional[str] = None
    notes: Optional[str] = None


# Curated non-fictional India ITC-HS reference pointers (explicitly labelled indicative — never binding)
_HS_CHAPTER_GUIDES = [
    {
        "keywords": ["ceramic", "tile", "tiles", "porcelain", "vitrified", "stoneware", "morbi", "ટાઇલ્સ", "सिरेमिक"],
        "code": "69072100",
        "desc": "Ceramic flags and paving, hearth or wall tiles (water absorption <= 0.5% by weight)",
        "reasoning": "Chapter 69 covers ceramic products; heading 6907 applies to unglazed/glazed ceramic flags and tiles split by water absorption coefficient.",
        "missing": ["Exact water absorption percentage (<=0.5%, 0.5–10%, >10%)", "Whether unglazed or glazed / porcelain surface finish"],
    },
    {
        "keywords": ["flange", "steel", "stainless", "pipe", "fitting", "valve", "elbow", "loha", "lohe", "સ્ટીલ", "स्टील"],
        "code": "73072100",
        "desc": "Tube or pipe fittings of stainless steel: flanges",
        "reasoning": "Chapter 73 covers articles of iron or steel; heading 7307 covers tube/pipe fittings with subheading 730721 specifically for stainless steel flanges.",
        "missing": ["Alloy grade (e.g., SS 304 vs SS 316L vs carbon steel 730791)", "Machined/forged spec & threaded vs weld-neck form"],
    },
    {
        "keywords": ["cotton", "textile", "apparel", "shirt", "garment", "fabric", "yarn", "kapas", "kapaas", "kapda", "kapdu", "suti", "કપાસ", "કાપડ", "कपड़ा", "सूती"],
        "code": "62052000",
        "desc": "Men's or boys' woven shirts of cotton (indicative chapter 61/62 depending on knitted vs woven)",
        "reasoning": "Textiles split sharply between Chapter 61 (knitted/crocheted) and Chapter 62 (not knitted/woven) and fiber composition percentage.",
        "missing": ["Knitted vs woven fabric construction", "Exact fiber composition % by weight", "Garment gender & category"],
    },
    {
        "keywords": ["rice", "basmati", "grain", "spice", "turmeric", "tea", "coffee", "food", "haldi", "masala", "masale", "chawal", "chokha", "હળદર", "ચોખા", "મસાલા", "चावल", "हल्दी", "मसाले"],
        "code": "10063020",
        "desc": "Basmati rice (semi-milled or wholly milled) / Agricultural foodstuffs (Chapters 09–10)",
        "reasoning": "HS classification for agri exports depends on botanical variety, milling/processing stage, and APEDA/FSSAI export policy notifications.",
        "missing": ["Processing state (raw, parboiled, milled, powdered)", "Botanical variety & retail vs bulk packaging weight"],
    },
    {
        "keywords": ["pharma", "medicine", "tablet", "capsule", "api", "drug", "dava", "dawai", "દવા", "दवा", "दवाई"],
        "code": "30049099",
        "desc": "Medicaments put up in measured doses or packings for retail sale (Chapter 30)",
        "reasoning": "Medicaments classify under 3003 (bulk) vs 3004 (measured doses/retail) based on active API composition and dosage presentation.",
        "missing": ["Active pharmaceutical ingredient (API) & formulation", "Bulk vs retail dosage packaging", "CDSCO export NOC applicability"],
    },
    {
        "keywords": ["electronics", "electronic", "pcb", "module", "adapter", "charger", "led", "sensor", "machinery", "machine", "motor", "ઇલેક્ટ્રોનિક્સ", "इलेक्ट्रॉनिक्स", "मशीनरी"],
        "code": "85437099",
        "desc": "Electrical machines and electronic apparatus (Chapters 84 / 85 — verify exact 8-digit heading by function)",
        "reasoning": "Electrical/electronic goods and industrial machinery fall under Chapters 84 or 85 depending on whether the primary function is mechanical work or electrical processing/conversion.",
        "missing": ["Exact technical function & voltage/power rating", "Whether finished consumer unit or PCB/sub-assembly", "BIS CRS / WPC wireless approval applicability for India imports"],
    },
]


def _build_hs_candidates(req: HSAssistRequest) -> Dict[str, Any]:
    raw_blob = " ".join(filter(None, [req.product_name, req.description, req.material, req.usage, req.composition, req.manufacturing_details]))
    nlp = detect_multilingual_profile(raw_blob or req.product_name, preferred_mode="auto")
    blob = f"{raw_blob.lower()} {nlp.normalized_text.lower()}"
    matches = []
    for entry in _HS_CHAPTER_GUIDES:
        if any(k in blob for k in entry["keywords"]):
            matches.append({
                "candidate_code": entry["code"],
                "description": entry["desc"],
                "reasoning": entry["reasoning"],
                "source": "CBIC Indian Customs Tariff Structure Reference (Indicative Chapter Guide)",
                "confidence": "medium_requires_broker_review",
                "information_required": entry["missing"],
            })

    missing_inputs = []
    if not req.material:
        missing_inputs.append("Primary constituent material / chemical composition")
    if not req.usage:
        missing_inputs.append("Primary end-use / industrial application")
    if not req.manufacturing_details:
        missing_inputs.append("Manufacturing process (e.g., forged, woven, extruded, assembled)")

    if not matches:
        matches.append({
            "candidate_code": "UNCLASSIFIED-REVIEW",
            "description": f"No verified local tariff match for '{sanitize_prompt_fragment(req.product_name)}'.",
            "reasoning": "A live CBIC ICEGATE / WTO HS tariff API is not configured in this workspace; avoiding speculative HS code guesses.",
            "source": "TradeCheck HS Research Adapter",
            "confidence": "unverified",
            "information_required": missing_inputs or ["Full technical datasheet, constituent material %, and licensed CHA verification"],
        })

    return {
        "product_name": req.product_name,
        "detected_language": nlp.detected_style,
        "candidates": matches,
        "missing_information": missing_inputs,
        "disclaimer": (
            "Indicative HS classification assistance only — does not constitute a legally binding Customs Ruling "
            "(Advance Ruling / CBIC determination). Confirm final 8-digit ITC-HS code with a licensed Customs Broker (CHA)."
        ),
    }


def _country_requirements_summary(origin: str, target: str, direction: str) -> Dict[str, Any]:
    now_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    target_lower = target.strip().lower()
    checklist = [
        {
            "requirement": "Commercial Invoice, Packing List & Transport Document (B/L or AWB)",
            "why_applies": "Mandatory core documentary set across all international commercial shipments and bank presentations.",
            "source": "ICC Trade Practice / Indian Customs Shipping Bill Rules",
            "last_updated": now_date,
            "status": "mandatory_baseline",
        },
        {
            "requirement": "DGFT Importer-Exporter Code (IEC) & 8-Digit ITC-HS Declaration",
            "why_applies": f"Required for {origin} customs clearance and RBI EDPMS/e-BRC linkage.",
            "source": "DGFT Foreign Trade Policy / ICEGATE",
            "last_updated": now_date,
            "status": "mandatory_india_exim",
        },
    ]
    if any(k in target_lower for k in ["united states", "usa", "us"]):
        checklist.append({
            "requirement": "CBP Importer Security Filing (ISF 10+2) & FDA/CPSC/Section 301 Duty Check",
            "why_applies": "Ocean shipments bound for the United States require advance ISF filing 24h before vessel loading and tariff schedule confirmation.",
            "source": "U.S. Customs and Border Protection (CBP) — requires HTSUS lookup",
            "last_updated": now_date,
            "status": "requires_verification",
        })
    elif any(k in target_lower for k in ["germany", "france", "netherlands", "eu", "europe", "italy", "spain"]):
        checklist.append({
            "requirement": "EORI Consignee Reference, CE/REACH/CBAM Scope Review & REX Origin Declaration",
            "why_applies": "EU customs entries validate buyer EORI and product-specific safety/carbon directives.",
            "source": "European Commission Access2Markets / DGFT REX",
            "last_updated": now_date,
            "status": "requires_verification",
        })
    elif any(k in target_lower for k in ["uae", "dubai", "saudi", "oman", "qatar"]):
        checklist.append({
            "requirement": "Certificate of Origin (India-UAE CEPA Preferential Check) & Attestation Requirements",
            "why_applies": "GCC customs clearance often requires Chamber/COO verification and CEPA origin rules for preferential duty.",
            "source": "DGFT India-UAE CEPA CoO Portal",
            "last_updated": now_date,
            "status": "requires_verification",
        })

    return {
        "checklist": checklist,
        "limitations": (
            "Live UN Comtrade trade-volume feeds, bilateral duty calculators, and automated tariff APIs are not connected "
            "in this environment. TradeCheck does not fabricate market sizes or tariff rates; verify exact landed duty rates "
            "on official destination customs portals (e.g., USITC HTS, EU Access2Markets, CBIC ICEGATE)."
        ),
        "sources": [
            {"name": "DGFT Foreign Trade Policy & CoO Portal", "url": "https://www.dgft.gov.in"},
            {"name": "CBIC Indian Customs Tariff / ICEGATE", "url": "https://www.icegate.gov.in"},
            {"name": "RBI Master Direction on Export of Goods & Services", "url": "https://www.rbi.org.in"},
        ],
    }


@router.get("/products")
def list_products(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(ProductCatalog).filter(ProductCatalog.organisation_id == ctx.organisation.id).order_by(ProductCatalog.created_at.desc()).all()
    return [
        {
            "id": p.id, "sku": p.sku, "name": p.name, "description": p.description,
            "material": p.material, "usage": p.usage, "hs_code_candidate": p.hs_code_candidate,
            "hs_verification_status": p.hs_verification_status, "hs_reasoning": p.hs_reasoning,
            "default_currency": p.default_currency, "default_unit_cost": p.default_unit_cost,
            "created_at": p.created_at,
        }
        for p in rows
    ]


@router.post("/products", status_code=status.HTTP_201_CREATED)
def create_product(payload: ProductCreate, ctx: OrgContext = Depends(require_permission("transaction:write")), db: Session = Depends(get_db)):
    prod = ProductCatalog(organisation_id=ctx.organisation.id, **payload.model_dump())
    db.add(prod)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="product.created", resource_type="product", resource_id=prod.id, details={"name": prod.name})
    db.commit()
    db.refresh(prod)
    return {"id": prod.id, "name": prod.name, "hs_code_candidate": prod.hs_code_candidate, "hs_verification_status": prod.hs_verification_status}


@router.post("/trade-intel/hs-assist")
def hs_classification_assist(payload: HSAssistRequest, ctx: OrgContext = Depends(get_org_context)):
    res = _build_hs_candidates(payload)
    res["global_resolution"] = resolve_hs_or_clarify(payload.product_name)
    return res


@router.get("/trade-intel/hs/resolve")
def resolve_global_hs_endpoint(
    q: str = Query(..., min_length=1),
    hs_version: str = Query(default="HS2022", pattern="^(HS2017|HS2022)$"),
    ctx: OrgContext = Depends(get_org_context),
):
    return {
        "resolution": resolve_hs_or_clarify(q, hs_version=hs_version),
        "matches": search_global_products(query=q, limit=12)["items"],
    }


@router.get("/trade-intel/market-research")
def list_market_research(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(MarketResearchNote).filter(MarketResearchNote.organisation_id == ctx.organisation.id).order_by(MarketResearchNote.created_at.desc()).all()
    return [
        {
            "id": r.id, "product_name": r.product_name, "hs_code": r.hs_code,
            "origin_country": r.origin_country, "target_country": r.target_country,
            "trade_direction": r.trade_direction, "status": r.status,
            "hs_candidates": r.hs_candidates or [], "requirements_checklist": r.requirements_checklist or [],
            "risk_notes": r.risk_notes, "data_limitations": r.data_limitations,
            "source_references": r.source_references or [], "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/trade-intel/market-research", status_code=status.HTTP_201_CREATED)
def create_market_research(
    payload: MarketResearchCreate,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    hs_res = _build_hs_candidates(HSAssistRequest(product_name=payload.product_name))
    req_res = _country_requirements_summary(payload.origin_country, payload.target_country, payload.trade_direction)
    chosen_hs = payload.hs_code or (hs_res["candidates"][0]["candidate_code"] if hs_res["candidates"] else None)

    note = MarketResearchNote(
        organisation_id=ctx.organisation.id,
        product_name=payload.product_name.strip(),
        hs_code=chosen_hs,
        origin_country=payload.origin_country.strip(),
        target_country=payload.target_country.strip(),
        trade_direction=payload.trade_direction,
        status="requires_verification",
        hs_candidates=hs_res["candidates"],
        requirements_checklist=req_res["checklist"],
        risk_notes="Confirm counterparty identity, payment terms (LC / advance / DP), and destination regulatory clearances before shipment booking.",
        data_limitations=req_res["limitations"],
        source_references=req_res["sources"],
        created_by=ctx.user.id,
    )
    db.add(note)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="market_research.created", resource_type="market_research", resource_id=note.id)
    db.commit()
    db.refresh(note)
    return {
        "id": note.id, "product_name": note.product_name, "hs_code": note.hs_code,
        "origin_country": note.origin_country, "target_country": note.target_country,
        "status": note.status, "hs_candidates": note.hs_candidates,
        "requirements_checklist": note.requirements_checklist,
        "data_limitations": note.data_limitations, "source_references": note.source_references,
    }


@router.get("/opportunities")
def list_opportunities(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(TradeOpportunity).filter(TradeOpportunity.organisation_id == ctx.organisation.id).order_by(TradeOpportunity.updated_at.desc()).all()
    cp_map = {c.id: c.name for c in db.query(Counterparty).filter(Counterparty.organisation_id == ctx.organisation.id).all()}
    return [
        {
            "id": o.id, "title": o.title, "counterparty_id": o.counterparty_id,
            "counterparty_name": cp_map.get(o.counterparty_id) if o.counterparty_id else None,
            "product_id": o.product_id, "linked_transaction_id": o.linked_transaction_id,
            "origin_country": o.origin_country, "target_country": o.target_country,
            "estimated_value": o.estimated_value, "currency": o.currency,
            "stage": o.stage, "next_follow_up_date": o.next_follow_up_date,
            "notes": o.notes, "updated_at": o.updated_at,
        }
        for o in rows
    ]


@router.post("/opportunities", status_code=status.HTTP_201_CREATED)
def create_opportunity(payload: OpportunityCreate, ctx: OrgContext = Depends(require_permission("transaction:write")), db: Session = Depends(get_db)):
    if payload.counterparty_id:
        cp = db.query(Counterparty).filter(Counterparty.id == payload.counterparty_id, Counterparty.organisation_id == ctx.organisation.id).first()
        if not cp:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Counterparty not found in organisation.")
    opp = TradeOpportunity(organisation_id=ctx.organisation.id, created_by=ctx.user.id, **payload.model_dump())
    db.add(opp)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="opportunity.created", resource_type="opportunity", resource_id=opp.id)
    db.commit()
    db.refresh(opp)
    return {"id": opp.id, "title": opp.title, "stage": opp.stage}


@router.patch("/opportunities/{opp_id}")
def update_opportunity(opp_id: str, payload: OpportunityUpdate, ctx: OrgContext = Depends(require_permission("transaction:write")), db: Session = Depends(get_db)):
    opp = db.query(TradeOpportunity).filter(TradeOpportunity.id == opp_id, TradeOpportunity.organisation_id == ctx.organisation.id).first()
    if not opp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trade opportunity not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(opp, k, v)
    db.commit()
    return {"id": opp.id, "stage": opp.stage, "estimated_value": opp.estimated_value}


@router.post("/opportunities/{opp_id}/convert-to-transaction", status_code=status.HTTP_201_CREATED)
def convert_opportunity_to_transaction(
    opp_id: str,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    opp = db.query(TradeOpportunity).filter(TradeOpportunity.id == opp_id, TradeOpportunity.organisation_id == ctx.organisation.id).first()
    if not opp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trade opportunity not found.")
    if opp.linked_transaction_id:
        return {"transaction_id": opp.linked_transaction_id, "already_linked": True}

    cp = db.query(Counterparty).filter(Counterparty.id == opp.counterparty_id, Counterparty.organisation_id == ctx.organisation.id).first() if opp.counterparty_id else None
    buyer_name = cp.name if cp and cp.party_type in {"buyer", "prospect"} else (cp.name if cp else "Prospective Buyer (Set Name)")
    ref = f"TC-OPP-{datetime.now(timezone.utc).strftime('%Y%m')}-{opp.id[:5].upper()}"

    tx = Transaction(
        organisation_id=ctx.organisation.id,
        reference_code=ref,
        title=opp.title,
        trade_direction="export" if opp.origin_country.lower() == "india" else "import",
        buyer_name=buyer_name,
        seller_name=ctx.organisation.name,
        origin_country=opp.origin_country,
        destination_country=opp.target_country,
        currency=opp.currency,
        declared_value=opp.estimated_value,
        assigned_to=ctx.user.id,
        created_by=ctx.user.id,
    )
    db.add(tx)
    db.flush()
    opp.linked_transaction_id = tx.id
    opp.stage = "converted_to_order"
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="opportunity.converted_to_transaction", resource_type="transaction", resource_id=tx.id, details={"opportunity_id": opp.id})
    db.commit()
    return {"transaction_id": tx.id, "reference_code": tx.reference_code, "opportunity_stage": opp.stage}
