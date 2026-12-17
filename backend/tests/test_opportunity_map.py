def _register_and_auth(client, email="oppmap@test.in", org="Global Trade Test Org"):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "Password123!",
            "full_name": "Map Tester",
            "organisation_name": org,
            "country": "India",
        },
    )
    assert reg.status_code == 201, reg.text
    data = reg.json()
    return {
        "Authorization": f"Bearer {data['access_token']}",
        "X-Organisation-Id": data["organisations"][0]["id"],
    }


def test_opportunity_map_catalog_overview_and_country_tabs(client):
    headers = _register_and_auth(client)

    cat = client.get("/api/v1/opportunity-map/catalog", headers=headers)
    assert cat.status_code == 200
    assert len(cat.json()["products"]) >= 6
    assert len(cat.json()["countries"]) >= 12

    ov = client.get(
        "/api/v1/opportunity-map/overview?product=steel-flanges&origin=IND&timeframe=12m",
        headers=headers,
    )
    assert ov.status_code == 200
    ov_data = ov.json()
    assert len(ov_data["top_10"]) == 10
    assert len(ov_data["trade_arcs"]) > 0
    assert ov_data["kpis"]["avg_opportunity_score"] > 0

    # Fast peek mode
    peek = client.get(
        "/api/v1/opportunity-map/country/DEU?product=steel-flanges&origin=IND&mode=peek",
        headers=headers,
    )
    assert peek.status_code == 200
    assert peek.json()["iso3"] == "DEU"
    assert peek.json()["limited_data"] is False
    assert peek.json()["score"] is not None

    # Full 10-tab country intelligence
    full = client.get(
        "/api/v1/opportunity-map/country/ARE?product=ceramic-tiles&origin=IND&mode=full",
        headers=headers,
    )
    assert full.status_code == 200
    fd = full.json()
    for section in [
        "overview",
        "demand",
        "supply_gap",
        "tariffs_rules",
        "logistics",
        "cost_profit",
        "competitors",
        "buyers_suppliers",
        "news",
        "sources_confidence",
    ]:
        assert section in fd
    assert fd["tariffs_rules"]["fta_duty_pct"] == 0.0
    assert "CUSTOMS DISCLAIMER" in fd["tariffs_rules"]["customs_disclaimer"]
    assert len(fd["sources_confidence"]["why_this_score"]["factors"]) == 7

    # Missing country returns limited_data notice instead of fabricated values
    missing = client.get(
        "/api/v1/opportunity-map/country/ZZZ?product=steel-flanges&origin=IND&mode=full",
        headers=headers,
    )
    assert missing.status_code == 200
    assert missing.json()["limited_data"] is True
    assert missing.json()["score_bundle"]["score"] is None
    assert "No reliable data" in missing.json()["overview"]["bullets"][0]


def test_opportunity_map_landed_cost_compare_reports_and_musafir(client):
    headers = _register_and_auth(client, email="oppmap2@test.in", org="Export Cost Org")

    cost = client.post(
        "/api/v1/opportunity-map/landed-cost",
        headers=headers,
        json={
            "origin": "IND",
            "destination_iso3": "DEU",
            "incoterm": "CIF",
            "purchase_price_usd": 40000,
            "freight_usd": 2800,
            "duty_pct": 3.7,
            "tax_pct": 19.0,
            "selling_price_usd": 65000,
            "fx_rate_inr": 84.5,
            "volume_units": 10,
        },
    )
    assert cost.status_code == 200
    cdata = cost.json()
    assert cdata["total_landed_cost_usd"] > 42800
    assert cdata["cost_basis"] == "estimate"

    cmp_res = client.post(
        "/api/v1/opportunity-map/compare",
        headers=headers,
        json={"product": "steel-flanges", "origin": "IND", "countries": ["DEU", "USA", "ARE", "AUS"]},
    )
    assert cmp_res.status_code == 200
    assert len(cmp_res.json()["items"]) == 4

    rep_pdf = client.post(
        "/api/v1/opportunity-map/decision-report",
        headers=headers,
        json={"product": "steel-flanges", "origin": "IND", "destination_iso3": "DEU", "format": "pdf"},
    )
    assert rep_pdf.status_code == 200
    assert rep_pdf.headers["content-type"] == "application/pdf"
    assert rep_pdf.content[:4] == b"%PDF"

    chk_pdf = client.post(
        "/api/v1/opportunity-map/compliance-checklist/pdf",
        headers=headers,
        json={
            "country_name": "Germany",
            "product_name": "Stainless Steel Flanges",
            "hs_code": "73072100",
            "items": [{"label": "EU CBAM Reporting", "category": "Certification", "checked": True, "source": "EU Customs"}],
        },
    )
    assert chk_pdf.status_code == 200
    assert chk_pdf.content[:4] == b"%PDF"

    ask = client.post(
        "/api/v1/opportunity-map/musafir-ask",
        headers=headers,
        json={"question": "What are the duties and transit days?", "product": "steel-flanges", "origin": "IND", "destination_iso3": "ARE"},
    )
    assert ask.status_code == 200
    assert "SRC-UN-COMTRADE" in ask.json()["cited_sources"]
