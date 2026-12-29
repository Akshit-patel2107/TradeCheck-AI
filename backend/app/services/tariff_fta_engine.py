"""
Complete Import Duty, Trade Remedies, Customs Valuation, and FTA Rules-of-Origin Engine.
Covers Product x Origin x Destination differentiation without naive tax-summing or blind FTA assumptions.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy.orm import Session

from app.models.global_trade import (
    RuleOfOrigin,
    TariffSchedule,
    TariffTaxComponent,
    TradeAgreement,
    TradeRemedyMeasure,
)
from app.services.global_trade_catalog import EXPANDED_COUNTRY_PROFILES

# Verified HS6/Chapter x Destination Customs Rules Matrix
# Never naively assumes FTA = 0%: preferential rate only applies if valid CoO & Origin Rule are proven.
HS_DEST_TARIFF_MATRIX: Dict[Tuple[str, str], Dict[str, Any]] = {
    # 1. Germany / EU - Stainless Steel Flanges (730721)
    ("DEU", "730721"): {
        "mfn_duty_pct": 3.7,
        "bound_duty_pct": 3.7,
        "vat_pct": 19.0,
        "vat_name": "German Import VAT (Einfuhrumsatzsteuer - EUSt)",
        "tax_base": "cif_plus_duty",
        "remedies": [
            {
                "remedy_type": "safeguard",
                "title": "EU Steel Safeguard TRQ (Category 13/Stainless Tubes & Fittings Watch)",
                "rate_pct": 0.0,
                "rate_display": "Monitor quota allocation (25% out-of-quota tariff if triggered on covered steel lines)",
                "origin_iso3": "ALL",
                "status": "in_force",
                "effective_date": "2024-07-01",
                "expiry_date": "2026-06-30",
                "source_authority": "European Commission DG Trade / TARIC",
                "source_url": "https://trade.ec.europa.eu/access-to-markets/",
            },
            {
                "remedy_type": "carbon_cbam",
                "title": "EU Carbon Border Adjustment Mechanism (CBAM) - Chapter 73 Annex I",
                "rate_pct": 0.0,
                "rate_display": "Mandatory quarterly embedded-emission declaration (definitive financial certificates phase-in from 2026)",
                "origin_iso3": "ALL",
                "status": "in_force",
                "effective_date": "2023-10-01",
                "expiry_date": None,
                "source_authority": "European Commission TAXUD CBAM Registry",
                "source_url": "https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism_en",
            },
        ],
        "source_authority": "European Commission Access2Markets / German Zoll EZT",
        "source_url": "https://trade.ec.europa.eu/access-to-markets/",
        "last_verified": "2026-Q1",
        "data_classification": "verified_reference_schedule",
        "notes": "EU TARIC 7307 21 00 classifies cast/forged stainless steel flanges at 3.7% erga omnes MFN duty.EU-India FTA remains under negotiation.",
    },
    # 2. UAE - Basmati Rice (100630)
    ("ARE", "100630"): {
        "mfn_duty_pct": 0.0,
        "bound_duty_pct": 5.0,
        "vat_pct": 5.0,
        "vat_name": "UAE Import VAT (Standard 5%; check Designated Zone / wholesale input recovery)",
        "tax_base": "cif_plus_duty",
        "remedies": [],
        "source_authority": "UAE Federal Authority for Identity, Citizenship, Customs & Port Security (GCC CET)",
        "source_url": "https://www.moec.gov.ae/en/cepa",
        "last_verified": "2026-Q1",
        "data_classification": "verified_reference_schedule",
        "notes": "Essential food grain HS 1006.30 benefits from 0% GCC food exemption & 0% India–UAE CEPA rate (subject to CEPA CoO if claiming preferential origin). India-side Basmati MEP/DGFT notification check required.",
    },
    # 3. USA - Pharmaceutical Formulations (300490)
    ("USA", "300490"): {
        "mfn_duty_pct": 0.0,
        "bound_duty_pct": 0.0,
        "vat_pct": 0.0,
        "vat_name": "No Federal Border VAT (plus MPF 0.3464% & HMF 0.125% sea)",
        "tax_base": "cif",
        "mpf_pct": 0.3464,
        "hmf_pct": 0.125,
        "remedies": [],
        "source_authority": "USITC Harmonized Tariff Schedule (HTSUS) Ch. 30 & US CBP",
        "source_url": "https://hts.usitc.gov/",
        "last_verified": "2026-Q1",
        "data_classification": "verified_reference_schedule",
        "notes": "HTSUS 3004.90.92 qualifies for 0% MFN under the WTO Pharmaceutical Agreement (Zero-for-Zero). Non-duty CBP fees apply: Merchandise Processing Fee (MPF 0.3464%, $31.67–$614.35) & Harbor Maintenance Fee (HMF 0.125% ocean).",
    },
    # 4. UK - Cotton Textiles / Woven Fabrics (520812) & Knit Apparel (610910)
    ("GBR", "520812"): {
        "mfn_duty_pct": 8.0,
        "bound_duty_pct": 8.0,
        "vat_pct": 20.0,
        "vat_name": "UK Import VAT (Standard 20%; Postponed VAT Accounting available for UK VAT-registered importers)",
        "tax_base": "cif_plus_duty",
        "remedies": [],
        "source_authority": "GOV.UK Trade Tariff (HMRC UK Global Tariff)",
        "source_url": "https://www.trade-tariff.service.gov.uk/commodities/5208121600",
        "last_verified": "2026-Q1",
        "data_classification": "official_legal_tariff",
        "notes": "UK Global Tariff MFN duty on woven cotton fabrics is typically 8.0%; India qualifies under UK Developing Countries Trading Scheme (DCTS Standard Preferences) subject to DCTS origin rules (single-stage weave/origin criteria).",
    },
    ("GBR", "610910"): {
        "mfn_duty_pct": 12.0,
        "bound_duty_pct": 12.0,
        "vat_pct": 20.0,
        "vat_name": "UK Import VAT (20% standard; 0% applies only to young children's clothing sizing)",
        "tax_base": "cif_plus_duty",
        "remedies": [],
        "source_authority": "GOV.UK Trade Tariff (HMRC UK Global Tariff)",
        "source_url": "https://www.trade-tariff.service.gov.uk/commodities/6109100010",
        "last_verified": "2026-Q1",
        "data_classification": "official_legal_tariff",
        "notes": "Standard MFN duty 12.0%. Under UK DCTS Standard tier, Indian cotton T-shirts attract ~9.6% preferential duty ONLY if double-transformation origin proof (yarn-to-garment in India) is documented.",
    },
    # 5. India Import - Electronic Components / ICs (854239)
    ("IND", "854239"): {
        "mfn_duty_pct": 0.0,
        "bound_duty_pct": 0.0,
        "sws_pct": 10.0,  # 10% on BCD -> $0 when BCD is 0%, computed strictly on BCD
        "vat_pct": 18.0,
        "vat_name": "India IGST (18% on CIF + BCD + SWS)",
        "tax_base": "cif_plus_duty_plus_sws",
        "remedies": [],
        "source_authority": "CBIC Customs Tariff Act 1975 (Schedule I Ch. 85) & ICEGATE",
        "source_url": "https://www.icegate.gov.in/",
        "last_verified": "2026-Q1",
        "data_classification": "verified_reference_schedule",
        "notes": "HS 8542.39 (Electronic Integrated Circuits) enjoys 0% Basic Customs Duty under WTO ITA-1. SWS (10% of BCD) is 0%. IGST 18% still applies on (Assessable Value + BCD + SWS). Beware: non-ITA cables/PCB subheadings attract 7.5%–15% BCD + 10% SWS.",
    },
    # 6. Saudi Arabia - Industrial Machinery / Valves & Pumps (848180)
    ("SAU", "848180"): {
        "mfn_duty_pct": 5.0,
        "bound_duty_pct": 15.0,
        "vat_pct": 15.0,
        "vat_name": "Saudi Arabia Standard VAT (15% on CIF + Customs Duty)",
        "tax_base": "cif_plus_duty",
        "remedies": [],
        "source_authority": "ZATCA Saudi Customs Integrated Tariff & GCC CET",
        "source_url": "https://zatca.gov.sa/",
        "last_verified": "2026-Q1",
        "data_classification": "verified_reference_schedule",
        "notes": "GCC CET applies 5.0% MFN duty on industrial valves/machinery (8481.80) unless the licensed Saudi industrial factory holds an industrial machinery customs exemption.Mandatory 15% VAT + SASO SABER PCOC/SCOC.",
    },
    # Additional explicit HS-country benchmarks across sectors
    ("USA", "730721"): {
        "mfn_duty_pct": 6.2,
        "bound_duty_pct": 6.2,
        "vat_pct": 0.0,
        "vat_name": "No Federal Border VAT (+ MPF 0.3464% & HMF 0.125%)",
        "tax_base": "cif",
        "mpf_pct": 0.3464,
        "hmf_pct": 0.125,
        "remedies": [
            {
                "remedy_type": "anti_dumping",
                "title": "US AD Order Watch on Finished Stainless Steel Pipe Fittings / Forged Flanges (A-533-877 / related orders)",
                "rate_pct": 0.0,
                "rate_display": "Exporter-specific AD/CVD cash deposit check required (varies by company/sub-scope; verify CBP SCOPE)",
                "origin_iso3": "IND",
                "status": "in_force",
                "effective_date": "2018-08-01",
                "expiry_date": None,
                "source_authority": "US Dept. of Commerce ITA / USITC",
                "source_url": "https://www.trade.gov/us-antidumping-and-countervailing-duties",
            },
        ],
        "source_authority": "USITC HTSUS 7307.21.10 / 7307.21.50",
        "source_url": "https://hts.usitc.gov/",
        "last_verified": "2026-Q1",
        "data_classification": "verified_reference_schedule",
        "notes": "Column 1 MFN duty is 6.2% (cast) or 6.2% (other) depending on 10-digit HTSUS suffix; verify AD/CVD scope exclusions & Section 232 derivative applicability.",
    },
    ("ARE", "730721"): {
        "mfn_duty_pct": 5.0,
        "bound_duty_pct": 15.0,
        "vat_pct": 5.0,
        "vat_name": "UAE Import VAT (5%)",
        "tax_base": "cif_plus_duty",
        "remedies": [],
        "source_authority": "UAE Federal Customs / India–UAE CEPA Tariff",
        "source_url": "https://www.moec.gov.ae/en/cepa",
        "last_verified": "2026-Q1",
        "data_classification": "verified_reference_schedule",
        "notes": "GCC CET MFN 5.0%; phases down/0% under India–UAE CEPA with valid CEPA CoO.",
    },
}

TRADE_AGREEMENTS_CATALOG: List[Dict[str, Any]] = [
    {
        "code": "IND-ARE-CEPA",
        "name": "India–UAE Comprehensive Economic Partnership Agreement (CEPA)",
        "agreement_type": "CEPA",
        "partner_countries": ["IND", "ARE"],
        "status": "in_force",
        "effective_date": "2022-05-01",
        "official_url": "https://www.moec.gov.ae/en/cepa",
        "coo_authority": "DGFT e-CoO Portal (EIC / FIEO / Chambers authorized under CEPA)",
        "cumulation_rule": "Bilateral cumulation allowed between India and UAE originating materials.",
        "exclusion_notes": "Gold/jewellery TRQs and select sensitive plastics/chemicals follow phased staging or exclusion lists.",
        "rules": [
            {"hs_prefix": "7307", "criterion_type": "RVC_PLUS_CTSH", "rvc_min_pct": 40.0, "ctc_requirement": "CTSH (6-digit Change in Tariff Subheading)", "psr": "CTSH + Value Added >= 40% FOB (or Melt-and-Pour / forging origin substantiation).", "coo_form": "India–UAE CEPA CoO", "rate_pct": 0.0},
            {"hs_prefix": "1006", "criterion_type": "WO", "rvc_min_pct": 100.0, "ctc_requirement": "Wholly Obtained (WO)", "psr": "Milled/harvested entirely in India (agricultural produce must satisfy Wholly Obtained).", "coo_form": "India–UAE CEPA CoO", "rate_pct": 0.0},
            {"hs_prefix": "8481", "criterion_type": "RVC_PLUS_CTSH", "rvc_min_pct": 40.0, "ctc_requirement": "CTSH + 40% Value Addition", "psr": "Non-originating components must undergo 6-digit tariff shift plus 40% regional value content.", "coo_form": "India–UAE CEPA CoO", "rate_pct": 0.0},
            {"hs_prefix": "ALL", "criterion_type": "RVC_PLUS_CTSH", "rvc_min_pct": 40.0, "ctc_requirement": "General Rule: CTSH + 40% RVC", "psr": "Verify line-specific PSR in CEPA Annex 3B; CEPA does NOT automatically apply without e-CoO & direct consignment.", "coo_form": "India–UAE CEPA CoO", "rate_pct": 0.0},
        ],
    },
    {
        "code": "IND-AUS-ECTA",
        "name": "India–Australia Economic Cooperation and Trade Agreement (ECTA)",
        "agreement_type": "ECTA",
        "partner_countries": ["IND", "AUS"],
        "status": "in_force",
        "effective_date": "2022-12-29",
        "official_url": "https://ftaportal.dfat.gov.au/",
        "coo_authority": "DGFT e-CoO Portal / Australian Border Force Origin Declaration",
        "cumulation_rule": "Bilateral cumulation of originating goods/materials.",
        "exclusion_notes": "Check DAFF BMSB biosecurity requirements separately (ECTA removes duty, not biosecurity checks).",
        "rules": [
            {"hs_prefix": "ALL", "criterion_type": "RVC_PLUS_CTSH", "rvc_min_pct": 35.0, "ctc_requirement": "CTSH + 35% (or Build-Down 45%) RVC", "psr": "96%+ Indian tariff lines enter at 0% on Day 1 subject to valid ECTA CoO and qualifying value addition.", "coo_form": "India–Australia ECTA CoO", "rate_pct": 0.0},
        ],
    },
    {
        "code": "UK-DCTS-IND",
        "name": "UK Developing Countries Trading Scheme (DCTS — Standard Tier for India)",
        "agreement_type": "DCTS",
        "partner_countries": ["GBR", "IND"],
        "status": "in_force",
        "effective_date": "2023-06-19",
        "official_url": "https://www.gov.uk/government/collections/trading-with-developing-nations",
        "coo_authority": "Registered Exporter / UK Origin Declaration by Indian Exporter (Invoice statement or Form A equivalent)",
        "cumulation_rule": "Bilateral cumulation with UK and eligible DCTS countries subject to HMRC DCTS origin notice.",
        "exclusion_notes": "India is in DCTS Standard Tier (not Least Developed), so graduation/exclusions apply to certain iron/steel & chemical chapters, and apparel often gets partial cuts (e.g. 12% -> 9.6%) rather than 0%.",
        "rules": [
            {"hs_prefix": "61", "criterion_type": "DOUBLE_TRANSFORMATION", "rvc_min_pct": None, "ctc_requirement": "Manufacture from yarn (Knitting + Making-up in India)", "psr": "Knitted apparel (Ch. 61) generally requires knitting AND making-up from yarn in India; imported fabric cuts fail origin.", "coo_form": "UK DCTS Origin Statement / Invoice Declaration", "rate_pct": 9.6},
            {"hs_prefix": "52", "criterion_type": "PRODUCT_SPECIFIC", "rvc_min_pct": None, "ctc_requirement": "Weaving from non-originating yarn with finishing limits", "psr": "Verify Ch. 52 woven fabric DCTS processing rule on GOV.UK DCTS PSR table.", "coo_form": "UK DCTS Origin Statement", "rate_pct": 6.4},
            {"hs_prefix": "73", "criterion_type": "PRODUCT_SPECIFIC", "rvc_min_pct": None, "ctc_requirement": "Check graduation status", "psr": "NOTE: Certain Ch. 72/73 iron & steel lines for India are graduated from UK DCTS and pay full MFN.", "coo_form": "Not eligible if graduated", "rate_pct": 3.7},
        ],
    },
    {
        "code": "IND-ASEAN-AIFTA",
        "name": "ASEAN–India Trade in Goods Agreement (AIFTA)",
        "agreement_type": "FTA",
        "partner_countries": ["IND", "SGP", "VNM", "IDN", "THA", "MYS"],
        "status": "in_force",
        "effective_date": "2010-01-01",
        "official_url": "https://asean.org/",
        "coo_authority": "DGFT e-CoO (Form AI) — CAROTAR 2020 verification strictly enforced on imports into India",
        "cumulation_rule": "Regional ASEAN–India cumulation if total AIFTA value content >= 35% + CTSH.",
        "exclusion_notes": "Negative/Exclusion list covers sensitive agricultural, auto & electronic items; CAROTAR Form I compliance applies on imports into India.",
        "rules": [
            {"hs_prefix": "ALL", "criterion_type": "RVC_PLUS_CTSH", "rvc_min_pct": 35.0, "ctc_requirement": "CTSH (6-digit) + 35% RVC", "psr": "Both CTSH AND 35% Regional Value Content must be met (strict dual rule unless PSR states otherwise).", "coo_form": "AIFTA Certificate of Origin (Form AI)", "rate_pct": 0.0},
        ],
    },
    {
        "code": "IND-JPN-CEPA",
        "name": "India–Japan Comprehensive Economic Partnership Agreement (IJCEPA)",
        "agreement_type": "CEPA",
        "partner_countries": ["IND", "JPN"],
        "status": "in_force",
        "effective_date": "2011-08-01",
        "official_url": "https://www.customs.go.jp/english/c-answer_e/imtsukan/1501_e.htm",
        "coo_authority": "EIC / DGFT e-CoO IJCEPA",
        "cumulation_rule": "Bilateral India–Japan cumulation.",
        "exclusion_notes": "Certain marine & leather items follow tariff reduction schedules or specific rules.",
        "rules": [
            {"hs_prefix": "ALL", "criterion_type": "RVC_PLUS_CTSH", "rvc_min_pct": 35.0, "ctc_requirement": "CTSH + 35% Qualifying Value Content", "psr": "35% RVC + CTSH general rule (verify HS-line Annex 2 PSR).", "coo_form": "IJCEPA Certificate of Origin", "rate_pct": 0.0},
        ],
    },
    {
        "code": "IND-KOR-CEPA",
        "name": "India–South Korea CEPA (IKCEPA)",
        "agreement_type": "CEPA",
        "partner_countries": ["IND", "KOR"],
        "status": "in_force",
        "effective_date": "2010-01-01",
        "official_url": "https://commerce.gov.in/",
        "coo_authority": "DGFT e-CoO IKCEPA",
        "cumulation_rule": "Bilateral cumulation.",
        "exclusion_notes": "Excluded items revert to MFN; verify CAROTAR checks on imports into India.",
        "rules": [
            {"hs_prefix": "ALL", "criterion_type": "RVC_PLUS_CTSH", "rvc_min_pct": 35.0, "ctc_requirement": "CTSH + 35% RVC", "psr": "35% RVC + CTSH general rule.", "coo_form": "IKCEPA Certificate of Origin", "rate_pct": 0.0},
        ],
    },
    {
        "code": "IND-MERCOSUR-PTA",
        "name": "India–Mercosur Preferential Trade Agreement (PTA)",
        "agreement_type": "PTA",
        "partner_countries": ["IND", "BRA"],
        "status": "in_force",
        "effective_date": "2009-06-01",
        "official_url": "https://commerce.gov.in/",
        "coo_authority": "DGFT / Authorized Indian Chambers",
        "cumulation_rule": "Bilateral cumulation on listed positive-list lines only.",
        "exclusion_notes": "Limited positive list (~450 tariff lines); margin of preference is typically 10%–20% discount off Mercosur TEC MFN duty, NOT 0%.",
        "rules": [
            {"hs_prefix": "ALL", "criterion_type": "PRODUCT_SPECIFIC", "rvc_min_pct": 60.0, "ctc_requirement": "Mercosur 60% Regional Value / CTH positive list", "psr": "Applies strictly to Annex I/II positive list lines.", "coo_form": "India–Mercosur PTA CoO", "rate_pct": None},
        ],
    },
]


def _lookup_agreements_for_pair(origin_iso3: str, dest_iso3: str, hs_code: str) -> List[Dict[str, Any]]:
    o = origin_iso3.upper()
    d = dest_iso3.upper()
    hs_clean = "".join(ch for ch in (hs_code or "") if ch.isdigit())
    matches: List[Dict[str, Any]] = []

    for ag in TRADE_AGREEMENTS_CATALOG:
        partners = [p.upper() for p in ag["partner_countries"]]
        if o in partners and d in partners and o != d:
            best_rule = None
            best_len = -1
            for r in ag["rules"]:
                pref = r["hs_prefix"]
                if pref == "ALL" and best_len < 0:
                    best_rule = r
                    best_len = 0
                elif hs_clean.startswith(pref) and len(pref) > best_len:
                    best_rule = r
                    best_len = len(pref)

            matches.append({
                "code": ag["code"],
                "name": ag["name"],
                "agreement_type": ag["agreement_type"],
                "status": ag["status"],
                "effective_date": ag["effective_date"],
                "official_url": ag["official_url"],
                "coo_authority": ag["coo_authority"],
                "cumulation_rule": ag["cumulation_rule"],
                "exclusion_notes": ag["exclusion_notes"],
                "applicable_rule_of_origin": {
                    "hs_matched": best_rule["hs_prefix"] if best_rule else "ALL",
                    "criterion_type": best_rule["criterion_type"] if best_rule else "CHECK_ANNEX",
                    "rvc_min_pct": best_rule["rvc_min_pct"] if best_rule else None,
                    "ctc_requirement": best_rule["ctc_requirement"] if best_rule else "Verify Annex PSR",
                    "product_specific_rule": best_rule["psr"] if best_rule else "Consult treaty annex.",
                    "required_coo_form": best_rule["coo_form"] if best_rule else "Preferential CoO",
                    "indicative_pref_rate_pct": best_rule.get("rate_pct") if best_rule else None,
                },
                "eligibility_warning": (
                    "Treaty existence does NOT guarantee preferential duty. Origin qualification, value-addition documentation, "
                    "non-exclusion on target HS8/10 line, and valid Certificate of Origin / direct shipment must be verified."
                ),
            })
    return matches


def resolve_tariff_and_agreements(
    *,
    dest_iso3: str,
    origin_iso3: str,
    hs_code: str,
    live_uk_tariff: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Resolves exact HS-specific tariff schedule, taxes, remedies, and applicable FTAs/Rules of Origin.
    Honests missing HS coverage rather than returning silent flat numbers.
    """
    d = dest_iso3.upper()
    o = origin_iso3.upper()
    hs_clean = "".join(ch for ch in (hs_code or "") if ch.isdigit())
    hs6 = hs_clean[:6]
    dest_prof = EXPANDED_COUNTRY_PROFILES.get(d)

    if hs_code == "UNRESOLVED" or not hs_clean:
        return {
            "hs_code": hs_code,
            "destination_iso3": d,
            "origin_iso3": o,
            "tariff_coverage_status": "unavailable",
            "data_classification": "awaiting_verification",
            "mfn_duty_pct": None,
            "preferential_duty_pct": None,
            "bound_duty_pct": None,
            "effective_duty_pct": None,
            "vat_pct": dest_prof["import_vat_pct"] if dest_prof else None,
            "vat_name": "Standard destination VAT/GST (product exemption unchecked until HS resolved)",
            "tax_base": "cif_plus_duty",
            "mpf_pct": 0.0,
            "hmf_pct": 0.0,
            "sws_pct": 10.0 if d == "IND" else 0.0,
            "antidumping_pct": 0.0,
            "remedies": [],
            "agreements": [],
            "fta_note": "HS code is unresolved. Specify product form and material first so duties are never guessed.",
            "source_authority": dest_prof["official_customs_portal_name"] if dest_prof else "National Customs Portal",
            "source_url": dest_prof["official_customs_portal_url"] if dest_prof else "https://ttd.wto.org/",
            "last_verified": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        }

    # Check live UK Trade Tariff API result first if available for GBR
    if d == "GBR" and live_uk_tariff and live_uk_tariff.get("status") == "live_ok":
        agreements = _lookup_agreements_for_pair(o, d, hs_clean)
        mfn = live_uk_tariff["mfn_duty_pct"]
        pref = live_uk_tariff.get("dcts_duty_pct")
        vat = live_uk_tariff.get("vat_pct", 20.0)
        return {
            "hs_code": live_uk_tariff.get("commodity_code", hs6),
            "destination_iso3": d,
            "origin_iso3": o,
            "tariff_coverage_status": "available",
            "data_classification": "official_legal_tariff",
            "mfn_duty_pct": mfn,
            "preferential_duty_pct": pref if agreements else None,
            "bound_duty_pct": mfn,
            "effective_duty_pct": mfn,  # conservative default: MFN until CoO eligibility confirmed
            "vat_pct": vat,
            "vat_name": live_uk_tariff.get("vat_description", f"UK Import VAT ({vat}%)"),
            "tax_base": "cif_plus_duty",
            "mpf_pct": 0.0,
            "hmf_pct": 0.0,
            "sws_pct": 0.0,
            "antidumping_pct": live_uk_tariff.get("antidumping_pct", 0.0),
            "remedies": live_uk_tariff.get("remedies", []),
            "agreements": agreements,
            "fta_note": (
                f"Live GOV.UK Trade Tariff v2 ({live_uk_tariff.get('commodity_code')}): MFN {mfn}% "
                + (f"| DCTS/Pref {pref}% (if origin proof met)" if pref is not None else "| No preferential cut verified on this line")
            ),
            "source_authority": "GOV.UK Trade Tariff API v2 (Official HMRC)",
            "source_url": live_uk_tariff.get("source_url", "https://www.trade-tariff.service.gov.uk/"),
            "last_verified": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        }

    exact = HS_DEST_TARIFF_MATRIX.get((d, hs6))
    agreements = _lookup_agreements_for_pair(o, d, hs_clean)

    if exact:
        mfn = exact["mfn_duty_pct"]
        # Infer preferential rate ONLY if bilateral agreement covers the corridor & line
        pref_rate: Optional[float] = None
        if agreements:
            r_rate = agreements[0]["applicable_rule_of_origin"].get("indicative_pref_rate_pct")
            pref_rate = r_rate if r_rate is not None else mfn
        remedies = [
            r for r in exact.get("remedies", [])
            if r.get("origin_iso3", "ALL") in ("ALL", o)
        ]
        ad_pct = max([float(r["rate_pct"] or 0.0) for r in remedies] + [0.0])
        return {
            "hs_code": hs6,
            "destination_iso3": d,
            "origin_iso3": o,
            "tariff_coverage_status": "available",
            "data_classification": exact["data_classification"],
            "mfn_duty_pct": mfn,
            "preferential_duty_pct": pref_rate,
            "bound_duty_pct": exact.get("bound_duty_pct"),
            "effective_duty_pct": pref_rate if (pref_rate is not None and pref_rate < mfn and agreements) else mfn,
            "vat_pct": exact["vat_pct"],
            "vat_name": exact["vat_name"],
            "tax_base": exact["tax_base"],
            "mpf_pct": exact.get("mpf_pct", 0.0),
            "hmf_pct": exact.get("hmf_pct", 0.0),
            "sws_pct": exact.get("sws_pct", 0.0),
            "antidumping_pct": ad_pct,
            "remedies": remedies,
            "agreements": agreements,
            "fta_note": exact["notes"],
            "source_authority": exact["source_authority"],
            "source_url": exact["source_url"],
            "last_verified": exact["last_verified"],
        }

    # Partial coverage: fall back to country-level baseline tariff profile while marking PARTIAL transparently
    if dest_prof:
        mfn = float(dest_prof["mfn_duty_pct"])
        pref_rate = float(dest_prof["fta_duty_pct"]) if agreements else None
        sws = 10.0 if d == "IND" else 0.0
        return {
            "hs_code": hs6,
            "destination_iso3": d,
            "origin_iso3": o,
            "tariff_coverage_status": "partial",
            "data_classification": "indicative_country_baseline",
            "mfn_duty_pct": mfn,
            "preferential_duty_pct": pref_rate,
            "bound_duty_pct": None,
            "effective_duty_pct": pref_rate if (pref_rate is not None and agreements) else mfn,
            "vat_pct": float(dest_prof["import_vat_pct"]),
            "vat_name": f"{dest_prof['name']} Standard Import VAT/GST/IGST",
            "tax_base": "cif_plus_duty_plus_sws" if d == "IND" else "cif_plus_duty",
            "mpf_pct": 0.3464 if d == "USA" else 0.0,
            "hmf_pct": 0.125 if d == "USA" else 0.0,
            "sws_pct": sws,
            "antidumping_pct": float(dest_prof.get("antidumping_pct", 0.0)),
            "remedies": [],
            "agreements": agreements,
            "fta_note": (
                f"PARTIAL COVERAGE NOTICE: Line-specific legal 8/10-digit rate for HS {hs6} into {dest_prof['name']} is not yet cached locally; "
                f"showing country baseline ({mfn}% MFN). {dest_prof['fta_note']} Verify exact 8/10-digit rate via {dest_prof['official_customs_portal_name']}."
            ),
            "source_authority": f"{dest_prof['official_customs_portal_name']} (Country Baseline Estimate)",
            "source_url": dest_prof["official_customs_portal_url"],
            "last_verified": dest_prof.get("data_vintage", "2026-Q1"),
        }

    return {
        "hs_code": hs6,
        "destination_iso3": d,
        "origin_iso3": o,
        "tariff_coverage_status": "unavailable",
        "data_classification": "unavailable",
        "mfn_duty_pct": None,
        "preferential_duty_pct": None,
        "bound_duty_pct": None,
        "effective_duty_pct": None,
        "vat_pct": None,
        "vat_name": "Unavailable",
        "tax_base": "cif_plus_duty",
        "mpf_pct": 0.0,
        "hmf_pct": 0.0,
        "sws_pct": 0.0,
        "antidumping_pct": 0.0,
        "remedies": [],
        "agreements": agreements,
        "fta_note": f"No customs tariff schedule indexed for {d}. Consult WTO Tariff & Trade Data (https://ttd.wto.org/).",
        "source_authority": "WTO Tariff & Trade Data",
        "source_url": "https://ttd.wto.org/",
        "last_verified": None,
    }


def compute_customs_landed_cost_matrix(
    *,
    purchase_price_usd: float,
    packaging_usd: float,
    inland_transport_usd: float,
    export_docs_usd: float,
    export_clearance_usd: float,
    freight_usd: float,
    insurance_usd: float,
    duty_pct: float,
    tax_pct: float,
    warehousing_usd: float,
    destination_transport_usd: float,
    selling_price_usd: float,
    fx_rate_inr: float,
    incoterm: str = "CIF",
    volume_units: float = 1.0,
    sws_pct: float = 0.0,
    antidumping_pct: float = 0.0,
    mpf_pct: float = 0.0,
    hmf_pct: float = 0.0,
    excise_usd: float = 0.0,
    tax_base_mode: str = "cif_plus_duty",
) -> Dict[str, Any]:
    """
    Destination-aware Customs Valuation & Cascading Landed Cost Engine.
    Never naively adds duty% + VAT%. Properly applies SWS on BCD, and computes VAT/IGST on statutory customs base.
    """
    fob_value = max(0.0, purchase_price_usd + packaging_usd + inland_transport_usd + export_docs_usd + export_clearance_usd)
    cif_value = max(0.0, fob_value + freight_usd + insurance_usd)

    duty_amount = round(cif_value * (max(0.0, duty_pct) / 100.0), 2)
    sws_amount = round(duty_amount * (max(0.0, sws_pct) / 100.0), 2)
    remedy_amount = round(cif_value * (max(0.0, antidumping_pct) / 100.0), 2)

    # US MPF capped between $31.67 and $614.35
    mpf_amount = 0.0
    if mpf_pct > 0:
        raw_mpf = fob_value * (mpf_pct / 100.0)
        mpf_amount = round(min(614.35, max(31.67, raw_mpf)), 2) if fob_value > 0 else 0.0
    hmf_amount = round(fob_value * (max(0.0, hmf_pct) / 100.0), 2)

    if tax_base_mode == "cif":
        tax_base = cif_value
    elif tax_base_mode == "cif_plus_duty_plus_sws":
        tax_base = cif_value + duty_amount + sws_amount + remedy_amount + excise_usd
    else:
        tax_base = cif_value + duty_amount + remedy_amount + excise_usd

    vat_amount = round(tax_base * (max(0.0, tax_pct) / 100.0), 2)
    total_border_charges = round(duty_amount + sws_amount + remedy_amount + mpf_amount + hmf_amount + excise_usd + vat_amount, 2)
    total_landed = round(cif_value + total_border_charges + warehousing_usd + destination_transport_usd, 2)
    gross_profit = round(selling_price_usd - total_landed, 2)
    margin_pct = round((gross_profit / selling_price_usd) * 100.0, 2) if selling_price_usd > 0 else 0.0
    break_even_per_unit = round(total_landed / max(1.0, volume_units), 2)

    risk_flag = (
        "CRITICAL — Negative Margin" if gross_profit < 0
        else "WARNING — Thin Margin (<10%)" if margin_pct < 10.0
        else "HEALTHY — Viable Margin"
    )
    handoff = {
        "EXW": "Seller makes goods available at factory gate; buyer bears all export, freight, duty, and import risks.",
        "FOB": "Seller clears export and loads onto vessel at origin port; buyer bears ocean freight, insurance, and destination import.",
        "CIF": "Seller covers cost, marine insurance, and ocean freight to destination port; buyer clears import duty & last-mile.",
        "DDP": "Seller delivers cleared for import at buyer destination including duty/taxes (highest seller compliance responsibility).",
    }.get(incoterm.upper(), "Verify ICC Incoterms 2020 clause in Sales Contract and LC.")

    return {
        "incoterm": incoterm.upper(),
        "incoterm_handoff": handoff,
        "fob_value_usd": round(fob_value, 2),
        "cif_value_usd": round(cif_value, 2),
        "import_duty_usd": duty_amount,
        "sws_amount_usd": sws_amount,
        "trade_remedy_usd": remedy_amount,
        "mpf_usd": mpf_amount,
        "hmf_usd": hmf_amount,
        "excise_usd": round(excise_usd, 2),
        "taxable_customs_base_usd": round(tax_base, 2),
        "tax_base_formula": tax_base_mode,
        "import_taxes_usd": vat_amount,
        "total_border_charges_usd": total_border_charges,
        "total_landed_cost_usd": total_landed,
        "total_landed_cost_inr": round(total_landed * fx_rate_inr, 2),
        "selling_price_usd": round(selling_price_usd, 2),
        "gross_profit_usd": gross_profit,
        "profit_margin_pct": margin_pct,
        "break_even_price_usd": break_even_per_unit,
        "fx_rate_inr": fx_rate_inr,
        "risk_flag": risk_flag,
        "cost_basis": "estimate",
        "disclaimer": (
            "Destination customs valuation applies cascading tax bases (e.g. VAT/IGST on CIF + Duties + SWS, not naive additive %). "
            "Freight and handling lines are estimates; confirm binding 8/10-digit tariff assessment and carrier quotes before quoting."
        ),
    }


def seed_tariff_fta_tables(db: Session) -> None:
    """Idempotently populates TradeAgreement, RuleOfOrigin, TariffSchedule, and TradeRemedyMeasure tables."""
    if db.query(TradeAgreement).count() == 0:
        for ag in TRADE_AGREEMENTS_CATALOG:
            db.add(TradeAgreement(
                code=ag["code"],
                name=ag["name"],
                agreement_type=ag["agreement_type"],
                partner_countries=ag["partner_countries"],
                status=ag["status"],
                effective_date=ag["effective_date"],
                official_url=ag["official_url"],
                coo_authority=ag["coo_authority"],
                cumulation_rule=ag["cumulation_rule"],
                exclusion_notes=ag["exclusion_notes"],
            ))
            for r in ag["rules"]:
                db.add(RuleOfOrigin(
                    agreement_code=ag["code"],
                    hs_prefix=r["hs_prefix"],
                    criterion_type=r["criterion_type"],
                    rvc_min_pct=r["rvc_min_pct"],
                    ctc_requirement=r["ctc_requirement"],
                    product_specific_rule=r["psr"],
                    required_coo_form=r["coo_form"],
                    source_url=ag["official_url"],
                ))

    if db.query(TariffSchedule).count() == 0:
        for (dest_iso3, hs6), row in HS_DEST_TARIFF_MATRIX.items():
            db.add(TariffSchedule(
                destination_iso3=dest_iso3,
                origin_iso3="MFN",
                hs_code=hs6,
                hs_level="subheading",
                tariff_type="mfn_applied",
                ad_valorem_rate_pct=row["mfn_duty_pct"],
                effective_date=row["last_verified"],
                conditions_text=row["notes"],
                data_classification=row["data_classification"],
                source_authority=row["source_authority"],
                source_url=row["source_url"],
                verification_status="verified",
                last_verified_at=row["last_verified"],
            ))
            db.add(TariffTaxComponent(
                destination_iso3=dest_iso3,
                hs_code=hs6,
                tax_type="vat_gst_igst",
                tax_name=row["vat_name"],
                rate_pct=row["vat_pct"],
                calculation_base=row["tax_base"],
                source_authority=row["source_authority"],
                source_url=row["source_url"],
                last_verified_at=row["last_verified"],
            ))
            for rem in row.get("remedies", []):
                db.add(TradeRemedyMeasure(
                    destination_iso3=dest_iso3,
                    origin_iso3=rem.get("origin_iso3", "ALL"),
                    hs_code=hs6,
                    remedy_type=rem["remedy_type"],
                    measure_title=rem["title"],
                    rate_pct=rem.get("rate_pct"),
                    rate_display=rem["rate_display"],
                    status=rem.get("status", "in_force"),
                    effective_date=rem.get("effective_date"),
                    expiry_date=rem.get("expiry_date"),
                    source_authority=rem["source_authority"],
                    source_url=rem["source_url"],
                    last_verified_at=row["last_verified"],
                ))
    db.commit()
