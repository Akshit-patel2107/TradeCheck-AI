"""
Non-Tariff Measures (NTM) & Product Regulatory Compliance Engine.
Distinguishes destination-mandatory legal rules from voluntary standards without inventing global mandates.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session

from app.models.global_trade import RegulatoryRequirement
from app.services.global_trade_catalog import EXPANDED_COUNTRY_PROFILES

# Sector + Destination specific legal obligations (mandatory) & standards
NTM_REGULATORY_RULES: List[Dict[str, Any]] = [
    # --- Germany / EU ---
    {
        "destination_iso3": "DEU",
        "sector_code": "B",
        "hs_prefix": "73",
        "measure_category": "carbon_cbam",
        "title": "EU CBAM Carbon Reporting (Iron & Steel Annex I — HS Ch. 72/73)",
        "summary": "Authorized EU CBAM Declarants must obtain verified embedded emissions per metric ton from the Indian foundry/mill prior to customs clearance.",
        "mandatory_level": "mandatory",
        "authority_name": "European Commission TAXUD / German DEHSt",
        "authority_url": "https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism_en",
        "required_documents": ["CBAM Embedded Emissions Communication Template", "Installation Production Route Log"],
        "estimated_lead_time_days": 10,
    },
    {
        "destination_iso3": "DEU",
        "sector_code": "B",
        "hs_prefix": "7307",
        "measure_category": "standard_tbt",
        "title": "Pressure Equipment Directive (PED 2014/68/EU) & EN 10204 3.1 MTC",
        "summary": "Stainless steel flanges rated above 0.5 bar typically require PED material conformity & EN 10204 3.1 Mill Test Certificate traceable to heat number.",
        "mandatory_level": "conditional",
        "authority_name": "TÜV / Notified Bodies & German Zoll",
        "authority_url": "https://single-market-economy.ec.europa.eu/sectors/pressure-equipment-and-gas-appliances/pressure-equipment-sector_en",
        "required_documents": ["EN 10204 3.1 Mill Test Certificate", "PED Manufacturer Declaration"],
        "estimated_lead_time_days": 5,
    },
    # --- UAE ---
    {
        "destination_iso3": "ARE",
        "sector_code": "A",
        "hs_prefix": "1006",
        "measure_category": "sps_food",
        "title": "MOCCAE Phytosanitary & Dubai Municipality Food Import Clearance (Basmati Rice)",
        "summary": "Must pass pesticide residue MRL screening, aflatoxin limits, and carry Arabic+English production/expiry date & lot marking registered in FIRS/Montaji.",
        "mandatory_level": "mandatory",
        "authority_name": "UAE Ministry of Climate Change & Environment (MOCCAE) / Dubai Municipality",
        "authority_url": "https://www.moccae.gov.ae/",
        "required_documents": ["Phytosanitary Certificate (India NPQS)", "Export Inspection Council / APEDA Basmati Purity & Health Cert", "Arabic/English Nutritional & Date Label"],
        "estimated_lead_time_days": 4,
    },
    # --- USA ---
    {
        "destination_iso3": "USA",
        "sector_code": "C",
        "hs_prefix": "3004",
        "measure_category": "pharma_reg",
        "title": "USFDA Drug Registration, NDA/ANDA Listing, & DSCSA Serialization (21 CFR)",
        "summary": "Foreign manufacturing facility must hold active USFDA FEI registration, NDC product listing, valid NDA/ANDA approval, and full DSCSA unit-level serialization.",
        "mandatory_level": "mandatory",
        "authority_name": "US Food and Drug Administration (CDER) & US CBP",
        "authority_url": "https://www.fda.gov/drugs/guidance-compliance-regulatory-information",
        "required_documents": ["USFDA Establishment FEI & NDC Affirmation", "Certificate of Analysis (CoA)", "DSCSA EPCIS Serialization File", "USFDA Automated Commercial Environment (ACE) PG19"],
        "estimated_lead_time_days": 21,
    },
    {
        "destination_iso3": "USA",
        "sector_code": "ALL",
        "hs_prefix": "ALL",
        "measure_category": "import_license",
        "title": "CBP Importer Security Filing (ISF 10+2) & Country-of-Origin Marking (19 CFR 134)",
        "summary": "ISF-10+2 must be filed at least 24 hours before vessel lading at Indian port (penalty $5,000+ for late/inaccurate filing); permanent Made-in-India marking mandatory.",
        "mandatory_level": "mandatory",
        "authority_name": "U.S. Customs and Border Protection (CBP)",
        "authority_url": "https://www.cbp.gov/trade",
        "required_documents": ["ISF-10+2 Filing Receipt", "Commercial Invoice + Packing List", "Indelible Country of Origin Marking"],
        "estimated_lead_time_days": 2,
    },
    # --- UK ---
    {
        "destination_iso3": "GBR",
        "sector_code": "D",
        "hs_prefix": "ALL",
        "measure_category": "labelling_packaging",
        "title": "UK Textile Products Fibre Composition Labelling & Plastic Packaging Tax",
        "summary": "Garments and fabrics must show accurate fiber percentages (e.g. '100% Cotton') and UK importer name/address; Plastic Packaging Tax (>30% recycled requirement) applies to transit film wraps.",
        "mandatory_level": "mandatory",
        "authority_name": "UK Office for Product Safety & Standards (OPSS) / HMRC",
        "authority_url": "https://www.gov.uk/guidance/textile-labelling",
        "required_documents": ["Textile Care & Fiber Composition Label Proof", "UK EORI & CDS Customs Entry", "UK DCTS Origin Statement (if claiming tariff preference)"],
        "estimated_lead_time_days": 3,
    },
    # --- India Import ---
    {
        "destination_iso3": "IND",
        "sector_code": "F",
        "hs_prefix": "85",
        "measure_category": "electrical_safety",
        "title": "India BIS Compulsory Registration Scheme (CRS) & WPC ETA (Wireless) / CAROTAR",
        "summary": "Notified finished electronics, LED drivers, adapters & batteries require MeitY BIS CRS R-number marking prior to import; pure unmounted IC dies (854239) are generally exempt unless finished device, while wireless modules need WPC ETA.",
        "mandatory_level": "conditional",
        "authority_name": "Bureau of Indian Standards (BIS) / DGFT / CBIC",
        "authority_url": "https://www.crsbis.in/",
        "required_documents": ["IEC & AD Code on ICEGATE", "BIS CRS Registration Certificate (if notified product)", "CBIC CAROTAR Form I (only if claiming FTA/APTA preference)"],
        "estimated_lead_time_days": 14,
    },
    # --- Saudi Arabia ---
    {
        "destination_iso3": "SAU",
        "sector_code": "G",
        "hs_prefix": "84",
        "measure_category": "testing_inspection",
        "title": "SASO SABER Mandatory Product (PCOC) & Shipment (SCOC) Conformity",
        "summary": "Almost all industrial machinery, valves, pumps & electrical items entering Saudi Arabia require pre-shipment SABER Product CoC & per-shipment SCOC cleared on Fasah prior to customs release.",
        "mandatory_level": "mandatory",
        "authority_name": "Saudi Standards, Metrology and Quality Organization (SASO)",
        "authority_url": "https://saber.sa/",
        "required_documents": ["SABER Product CoC (PCOC)", "SABER Shipment CoC (SCOC)", "Arabic/English Nameplate & Technical Manual", "Attested Commercial Invoice & CoO"],
        "estimated_lead_time_days": 12,
    },
]


def get_regulatory_requirements_for_corridor(
    *,
    dest_iso3: str,
    sector_code: str,
    hs_code: str,
    origin_iso3: str = "IND",
) -> Dict[str, Any]:
    d = dest_iso3.upper()
    s = (sector_code or "J").upper()
    hs_clean = "".join(ch for ch in (hs_code or "") if ch.isdigit())
    prof = EXPANDED_COUNTRY_PROFILES.get(d)

    matched: List[Dict[str, Any]] = []
    for r in NTM_REGULATORY_RULES:
        if r["destination_iso3"] != d:
            continue
        sec_ok = r["sector_code"] in (s, "ALL")
        hs_ok = r["hs_prefix"] == "ALL" or hs_clean.startswith(r["hs_prefix"])
        if sec_ok and hs_ok:
            matched.append(r)

    # Always append destination baseline documentary/certification entries cleanly
    baseline_certs = prof.get("certifications", []) if prof else []
    mandatory_docs = prof.get("mandatory_docs", ["Commercial Invoice", "Packing List", "Bill of Lading"]) if prof else []
    coverage = "available" if matched else ("partial" if prof else "unavailable")

    return {
        "destination_iso3": d,
        "origin_iso3": origin_iso3.upper(),
        "hs_code": hs_code,
        "sector_code": s,
        "regulation_coverage_status": coverage,
        "mandatory_measures": [m for m in matched if m["mandatory_level"] == "mandatory"],
        "conditional_measures": [m for m in matched if m["mandatory_level"] != "mandatory"],
        "all_measures": matched,
        "baseline_certifications": baseline_certs,
        "mandatory_documents": mandatory_docs,
        "packaging_rules": prof.get("packaging_rules", "ISPM-15 wood packaging & accurate HS markings.") if prof else "Verify destination packaging rules.",
        "official_portal": {
            "name": prof["official_customs_portal_name"] if prof else "ITC Market Access Map",
            "url": prof["official_customs_portal_url"] if prof else "https://www.macmap.org/",
        },
        "disclaimer": (
            "Voluntary standards (e.g. ISO 9001) are never treated as legally mandatory unless incorporated into destination law. "
            "Confirm current import licensing and sanitary rules with your Customs Broker before shipment."
        ),
    }


def seed_ntm_tables(db: Session) -> None:
    if db.query(RegulatoryRequirement).count() == 0:
        for r in NTM_REGULATORY_RULES:
            db.add(RegulatoryRequirement(
                destination_iso3=r["destination_iso3"],
                origin_iso3="ALL",
                hs_prefix=r["hs_prefix"],
                sector_code=r["sector_code"],
                measure_category=r["measure_category"],
                title=r["title"],
                summary=r["summary"],
                mandatory_level=r["mandatory_level"],
                authority_name=r["authority_name"],
                authority_url=r["authority_url"],
                required_documents=r["required_documents"],
                estimated_lead_time_days=r.get("estimated_lead_time_days"),
                effective_date="2026-01-01",
                last_verified_at="2026-Q1",
            ))
    db.commit()
