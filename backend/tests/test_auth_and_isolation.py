def test_auth_lifecycle_and_org_isolation(client):
    # 1. Register Org A owner
    r1 = client.post("/api/v1/auth/register", json={
        "email": "owner_a@bharatprecision.in",
        "full_name": "Aarav Mehta",
        "password": "StrongPassword!123",
        "organisation_name": "Bharat Precision Exports Pvt. Ltd.",
        "country": "India",
        "iec_code": "AABCB1234E",
    })
    assert r1.status_code == 201, r1.text
    data_a = r1.json()
    token_a = data_a["access_token"]
    org_a_id = data_a["organisations"][0]["id"]
    ver_tok = data_a["email_verification_token_preview"]

    # Verify email
    rv = client.post("/api/v1/auth/verify-email", json={"token": ver_tok})
    assert rv.status_code == 200
    assert rv.json()["status"] == "verified"

    # Empty org analytics must report zeros, never fake numbers
    ra = client.get("/api/v1/analytics/overview", headers={"Authorization": f"Bearer {token_a}"})
    assert ra.status_code == 200
    assert ra.json()["kpis"]["total_transactions"] == 0
    assert ra.json()["kpis"]["documents_processed"] == 0

    # Create transaction in Org A
    tx_resp = client.post(
        "/api/v1/transactions",
        headers={"Authorization": f"Bearer {token_a}", "X-Organisation-Id": org_a_id},
        json={
            "title": "CNC Flanges Export to Hamburg",
            "trade_direction": "export",
            "buyer_name": "RheinMetallik GmbH",
            "seller_name": "Bharat Precision Exports Pvt. Ltd.",
            "origin_country": "India",
            "destination_country": "Germany",
            "currency": "USD",
            "declared_value": 48500.0,
            "incoterms": "CIF",
        },
    )
    assert tx_resp.status_code == 201
    tx_a_id = tx_resp.json()["id"]

    # 2. Register Org B owner
    r2 = client.post("/api/v1/auth/register", json={
        "email": "owner_b@otherexports.in",
        "full_name": "Priya Nair",
        "password": "StrongPassword!456",
        "organisation_name": "Other Exports Ltd.",
        "country": "India",
    })
    assert r2.status_code == 201
    token_b = r2.json()["access_token"]
    org_b_id = r2.json()["organisations"][0]["id"]

    # 3. Cross-org isolation tests: Org B cannot access Org A transaction or pass Org A header
    bad_hdr = client.get(
        f"/api/v1/transactions/{tx_a_id}",
        headers={"Authorization": f"Bearer {token_b}", "X-Organisation-Id": org_a_id},
    )
    assert bad_hdr.status_code == 403

    bad_tx = client.get(
        f"/api/v1/transactions/{tx_a_id}",
        headers={"Authorization": f"Bearer {token_b}", "X-Organisation-Id": org_b_id},
    )
    assert bad_tx.status_code == 404

    # 4. Unauthenticated request blocked
    unauth = client.get("/api/v1/transactions")
    assert unauth.status_code == 401
