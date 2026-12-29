"""
Comprehensive End-to-End Test Suite for the Global Trade Intelligence Engine & Musafir Universal Trade Expert.
Covers all 6 mandatory acceptance corridors, HS resolution/concordance/ambiguity, customs valuation math,
FTA Rules of Origin non-assumption, honest coverage gaps, source registry, and Musafir tool endpoints.
"""
from app.services.global_trade_catalog import (
    EXPANDED_COUNTRY_PROFILES,
    GLOBAL_PRODUCTS_CATALOG,
    SECTORS_TAXONOMY,
    resolve_hs_or_clarify,
)
from app.services.tariff_fta_engine import compute_customs_landed_cost_matrix, resolve_tariff_and_agreements


def _auth_headers(client, suffix: str = "gt1") -> dict[str, str]:
    email = f"trade_intel_{suffix}@example.com"
    r = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "StrongPassword123!",
            "full_name": "Global Trade Lead",
            "organisation_name": f"TradeCheck Global {suffix}",
            "country": "India",
            "iec_code": "AABCT4321E",
        },
    )
    if r.status_code != 201:
        r = client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "StrongPassword123!"},
        )
    data = r.json()
    org_id = data["organisations"][0]["id"]
    return {
        "Authorization": f"Bearer {data['access_token']}",
        "X-Organisation-Id": org_id,
    }


def test_global_sector_taxonomy_and_ambiguous_hs_disambiguation():
    # Verify all A-J sectors are represented in catalog taxonomy
    sector_codes = {s["code"] for s in SECTORS_TAXONOMY}
    assert sector_codes == {"A", "B", "C", "D", "E", "F", "G", "H", "I", "J"}
    assert len(GLOBAL_PRODUCTS_CATALOG) >= 30
    assert len(EXPANDED_COUNTRY_PROFILES) >= 25

    # Ambiguous query must trigger clarification rather than guessing an unverified duty
    res_steel = resolve_hs_or_clarify("steel")
    assert res_steel["needs_clarification"] is True
    assert len(res_steel["clarification_questions"]) >= 2
    assert len(res_steel["candidate_hs_codes"]) >= 3

    # HS2017 -> HS2022 concordance mapping for Solar PV modules (854140 -> 854143)
    res_solar = resolve_hs_or_clarify("854140", hs_version="HS2017")
    assert res_solar["hs_code"] == "854143"
    assert res_solar["concordance_note"] is not None

    # Completely unknown query must return UNRESOLVED + clarification instead of fake HS code
    res_unk = resolve_hs_or_clarify("quantum flux capacitor xyz")
    assert res_unk["hs_code"] == "UNRESOLVED"
    assert res_unk["needs_clarification"] is True


def test_cascading_customs_valuation_vs_naive_addition():
    # India import of electronic sub-assembly: 10% BCD + 10% SWS on BCD + 18% IGST on (CIF + BCD + SWS)
    calc = compute_customs_landed_cost_matrix(
        purchase_price_usd=9000.0,
        packaging_usd=0.0,
        inland_transport_usd=0.0,
        export_docs_usd=0.0,
        export_clearance_usd=0.0,
        freight_usd=900.0,
        insurance_usd=100.0,
        duty_pct=10.0,
        tax_pct=18.0,
        warehousing_usd=0.0,
        destination_transport_usd=0.0,
        selling_price_usd=15000.0,
        fx_rate_inr=84.0,
        sws_pct=10.0,
        tax_base_mode="cif_plus_duty_plus_sws",
    )
    assert calc["cif_value_usd"] == 10000.0
    assert calc["import_duty_usd"] == 1000.0
    assert calc["sws_amount_usd"] == 100.0
    assert calc["taxable_customs_base_usd"] == 11100.0
    # 18% of 11,100 = 1,998 (NOT naive 28% of 10,000)
    assert calc["import_taxes_usd"] == 1998.0


def test_fta_rules_of_origin_never_assumed_blindly():
    # UAE has India-UAE CEPA, Germany does not
    are_bundle = resolve_tariff_and_agreements(dest_iso3="ARE", origin_iso3="IND", hs_code="100630")
    assert len(are_bundle["agreements"]) >= 1
    assert "does NOT guarantee preferential duty" in are_bundle["agreements"][0]["eligibility_warning"]

    deu_bundle = resolve_tariff_and_agreements(dest_iso3="DEU", origin_iso3="IND", hs_code="730721")
    assert deu_bundle["agreements"] == []
    assert deu_bundle["mfn_duty_pct"] == 3.7
    assert any("cbam" in r["remedy_type"] or "CBAM" in r["title"] for r in deu_bundle["remedies"])


def test_six_mandatory_corridors_and_source_registry_api(client):
    headers = _auth_headers(client, "corridors")

    # 0. Catalog & Product Search + Source Registry + HS Resolve
    cat = client.get("/api/v1/opportunity-map/catalog", headers=headers)
    assert cat.status_code == 200
    assert len(cat.json()["sectors"]) == 10
    assert len(cat.json()["countries"]) >= 25

    sr = client.get("/api/v1/opportunity-map/source-registry", headers=headers)
    assert sr.status_code == 200
    src_ids = {s["source_id"] for s in sr.json()["sources"]}
    assert {"SRC-UN-COMTRADE", "SRC-UK-TARIFF", "SRC-WB-MACRO", "SRC-WTO-TTD", "SRC-EC-A2M", "SRC-USITC-HTS", "SRC-DGFT-CBIC", "SRC-SASO-SABER"}.issubset(src_ids)

    # Scenario 1: India -> Germany: Stainless Steel Flanges
    s1 = client.get("/api/v1/opportunity-map/country/DEU?product=steel-flanges&origin=IND", headers=headers)
    assert s1.status_code == 200
    j1 = s1.json()
    assert j1["tariffs_rules"]["mfn_duty_pct"] == 3.7
    assert j1["tariffs_rules"]["import_vat_pct"] == 19.0
    assert j1["tariffs_rules"]["tariff_coverage_status"] == "available"
    assert any("CBAM" in m["title"] for m in j1["tariffs_rules"]["ntm_measures"])

    # Scenario 2: India -> UAE: Basmati Rice
    s2 = client.get("/api/v1/opportunity-map/country/ARE?product=basmati-rice&origin=IND", headers=headers)
    assert s2.status_code == 200
    j2 = s2.json()
    assert j2["tariffs_rules"]["mfn_duty_pct"] == 0.0
    assert len(j2["tariffs_rules"]["agreements"]) >= 1
    assert any("MOCCAE" in m["title"] for m in j2["tariffs_rules"]["ntm_measures"])

    # Scenario 3: India -> USA: Pharmaceutical Formulations
    s3 = client.get("/api/v1/opportunity-map/country/USA?product=pharma-formulations&origin=IND", headers=headers)
    assert s3.status_code == 200
    j3 = s3.json()
    assert j3["tariffs_rules"]["mfn_duty_pct"] == 0.0
    assert j3["tariffs_rules"]["mpf_pct"] == 0.3464
    assert any("USFDA" in m["title"] for m in j3["tariffs_rules"]["ntm_measures"])

    # Scenario 4: India -> UK: Cotton Textiles
    s4 = client.get("/api/v1/opportunity-map/country/GBR?product=cotton-apparel&origin=IND", headers=headers)
    assert s4.status_code == 200
    j4 = s4.json()
    assert j4["tariffs_rules"]["import_vat_pct"] == 20.0
    assert len(j4["tariffs_rules"]["agreements"]) >= 1

    # Scenario 5: China -> India: Electronic Components (Import Direction)
    s5 = client.get("/api/v1/opportunity-map/country/IND?product=electronics-modules&origin=CHN", headers=headers)
    assert s5.status_code == 200
    j5 = s5.json()
    assert j5["origin"]["iso3"] == "CHN"
    assert j5["tariffs_rules"]["mfn_duty_pct"] == 0.0  # ITA-1 HS 854239
    assert j5["tariffs_rules"]["import_vat_pct"] == 18.0  # IGST 18%
    assert j5["tariffs_rules"]["tax_base"] == "cif_plus_duty_plus_sws"

    # Scenario 6: India -> Saudi Arabia: Industrial Machinery
    s6 = client.get("/api/v1/opportunity-map/country/SAU?product=industrial-machinery-valves&origin=IND", headers=headers)
    assert s6.status_code == 200
    j6 = s6.json()
    assert j6["tariffs_rules"]["mfn_duty_pct"] == 5.0
    assert j6["tariffs_rules"]["import_vat_pct"] == 15.0
    assert any("SABER" in m["title"] for m in j6["tariffs_rules"]["ntm_measures"])


def test_musafir_universal_trade_expert_chat_and_live_tools(client):
    headers = _auth_headers(client, "musafir_gt")

    # 1. Ambiguous prompt through /musafir/chat must ask clarification
    r_amb = client.post(
        "/api/v1/musafir/chat",
        headers=headers,
        json={"message": "What is the import duty on exporting steel to Germany?"},
    )
    assert r_amb.status_code == 200
    msg_amb = r_amb.json()["message"]["content"]
    assert "clarify" in msg_amb.lower() or "candidate" in msg_amb.lower()

    # 2. Specific Hinglish/Gujlish query (China -> India electronic components)
    r_elec = client.post(
        "/api/v1/musafir/chat",
        headers=headers,
        json={
            "conversation_id": r_amb.json()["conversation_id"],
            "message": "China mathi India ma electronic components import karva che, IGST ane duty ketli lage?",
        },
    )
    assert r_elec.status_code == 200
    msg_elec = r_elec.json()["message"]["content"]
    assert "854239" in msg_elec
    assert "18" in msg_elec

    # 3. Gemini Live /musafir/trade-tool endpoint (resolve_hs_code & calculate_landed_cost)
    r_tool1 = client.post(
        "/api/v1/musafir/trade-tool",
        headers=headers,
        json={"tool_name": "resolve_hs_code", "args": {"product_description": "Basmati Rice"}},
    )
    assert r_tool1.status_code == 200
    assert r_tool1.json()["hs_code"] == "100630"

    r_tool2 = client.post(
        "/api/v1/musafir/trade-tool",
        headers=headers,
        json={
            "tool_name": "calculate_landed_cost",
            "args": {"destination": "SAU", "origin": "IND", "product_or_hs": "848180", "fob_value_usd": 10000},
        },
    )
    assert r_tool2.status_code == 200
    assert r_tool2.json()["duty_rate_used_pct"] == 5.0
    assert r_tool2.json()["import_taxes_usd"] > 0

    # 4. Opportunity Map /musafir-ask with coverage + source provenance
    r_map_ask = client.post(
        "/api/v1/opportunity-map/musafir-ask",
        headers=headers,
        json={
            "product": "pharma-formulations",
            "origin": "IND",
            "destination_iso3": "USA",
            "question": "Explain USFDA requirements and tariff rate for pharmaceuticals",
        },
    )
    assert r_map_ask.status_code == 200
    assert "300490" in r_map_ask.json()["answer"] or "FDA" in r_map_ask.json()["answer"]


def test_production_safety_cors_health_and_persistent_scenarios(client):
    from app.core.config import Settings

    # 1. Health endpoint
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"

    # 2. CORS origin normalization strips trailing slashes & whitespace cleanly
    s = Settings(
        APP_ENV="production",
        DEBUG=False,
        SECRET_KEY="A" * 48,
        SIGNING_SECRET="B" * 48,
        DATABASE_URL="postgresql+psycopg://u:p@db.example.com:5432/postgres?sslmode=require",
        CORS_ORIGINS=" https://tradecheck.vercel.app/ , https://tradecheck.ai/ ",
        CORS_ORIGIN_REGEX=r"https://.*\.vercel\.app",
    )
    assert s.cors_origin_list == ["https://tradecheck.vercel.app", "https://tradecheck.ai"]

    # 3. Saved scenarios & market alerts persist in DB cleanly
    headers = _auth_headers(client, "prod_persist")
    sc = client.post(
        "/api/v1/opportunity-map/scenarios",
        headers=headers,
        json={
            "name": "Germany Steel Baseline",
            "product": "steel-flanges",
            "origin": "IND",
            "timeframe": "12m",
            "tariff_override_pct": 3.7,
        },
    )
    assert sc.status_code == 201
    lst = client.get("/api/v1/opportunity-map/scenarios", headers=headers)
    assert lst.status_code == 200
    assert any(item["name"] == "Germany Steel Baseline" for item in lst.json()["scenarios"])

    al = client.post(
        "/api/v1/opportunity-map/alerts",
        headers=headers,
        json={"product": "steel-flanges", "country_iso3": "DEU", "country_name": "Germany", "active": True},
    )
    assert al.status_code == 200
    assert any(a["country_iso3"] == "DEU" for a in al.json()["alerts"])
