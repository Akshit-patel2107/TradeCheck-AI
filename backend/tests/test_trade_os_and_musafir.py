from datetime import date, timedelta


def _register_org(client, email: str, org_name: str):
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "full_name": "Trade Lead",
            "password": "StrongPassword!123",
            "organisation_name": org_name,
            "country": "India",
            "iec_code": "AABCT1234E",
        },
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    token = data["access_token"]
    org_id = data["organisations"][0]["id"]
    ver_tok = data["email_verification_token_preview"]
    client.post("/api/v1/auth/verify-email", json={"token": ver_tok})
    return token, org_id, {"Authorization": f"Bearer {token}", "X-Organisation-Id": org_id}


def test_end_to_end_trade_os_and_musafir_and_isolation(client):
    tok_a, org_a, hdr_a = _register_org(client, "ops_a@gujceramics.in", "Gujarat Ceramics Exports Pvt Ltd")
    _, org_b, hdr_b = _register_org(client, "ops_b@othertrade.in", "Other Trade House Ltd")

    # 1. GLOBAL TRADE & HS INTELLIGENCE -> OPPORTUNITY -> TRANSACTION
    hs = client.post(
        "/api/v1/trade-intel/hs-assist",
        headers=hdr_a,
        json={"product_name": "Porcelain Ceramic Floor Tiles", "material": "Vitrified clay"},
    )
    assert hs.status_code == 200, hs.text
    hs_data = hs.json()
    assert len(hs_data["candidates"]) >= 1
    assert hs_data["candidates"][0]["candidate_code"] == "69072100"

    prod = client.post(
        "/api/v1/products",
        headers=hdr_a,
        json={
            "sku": "TILE-600X600",
            "name": "Porcelain Ceramic Floor Tiles",
            "hs_code_candidate": "69072100",
            "default_currency": "USD",
            "default_unit_cost": 8.5,
        },
    )
    assert prod.status_code == 201, prod.text
    prod_id = prod.json()["id"]

    mr = client.post(
        "/api/v1/trade-intel/market-research",
        headers=hdr_a,
        json={
            "product_name": "Ceramic Floor Tiles",
            "origin_country": "India",
            "target_country": "United States",
            "trade_direction": "export",
        },
    )
    assert mr.status_code == 201, mr.text
    assert mr.json()["status"] == "requires_verification"
    assert len(mr.json()["source_references"]) >= 1

    # 2. COUNTERPARTY INTELLIGENCE + VERIFICATION + APPROVAL-GATED OUTREACH
    cp_good = client.post(
        "/api/v1/counterparties",
        headers=hdr_a,
        json={
            "party_type": "buyer",
            "name": "Pacific Tile Distributors LLC",
            "country": "United States",
            "website": "https://pacifictile.example",
            "contact_email": "procurement@pacifictile.example",
            "registration_number": "US-DE-998120",
        },
    )
    assert cp_good.status_code == 201, cp_good.text
    cp_good_id = cp_good.json()["id"]

    cp_risky = client.post(
        "/api/v1/counterparties",
        headers=hdr_a,
        json={
            "party_type": "prospect",
            "name": "Unverified Broker Co",
            "country": "UAE",
            "website": "https://brokertrade.example",
            "contact_email": "dealer123@gmail.com",
        },
    )
    assert cp_risky.status_code == 201, cp_risky.text
    cp_risky_id = cp_risky.json()["id"]
    ver_risky = client.post(f"/api/v1/counterparties/{cp_risky_id}/verify", headers=hdr_a)
    assert ver_risky.status_code == 200
    assert ver_risky.json()["counterparty"]["verification_status"] == "potential_risk"

    qt = client.post(
        f"/api/v1/counterparties/{cp_good_id}/quotes",
        headers=hdr_a,
        json={"product_name": "Ceramic Floor Tiles", "currency": "USD", "unit_price": 12.0, "moq": 500},
    )
    assert qt.status_code == 201

    outreach = client.post(
        f"/api/v1/counterparties/{cp_good_id}/draft-outreach",
        headers=hdr_a,
        json={"subject": "Export Quote Follow-up", "message_body": "Please review our updated FOB Mundra quotation."},
    )
    assert outreach.status_code == 201
    assert outreach.json()["status"] == "pending"

    opp = client.post(
        "/api/v1/opportunities",
        headers=hdr_a,
        json={
            "title": "US East Coast Tile Container Order",
            "counterparty_id": cp_good_id,
            "product_id": prod_id,
            "origin_country": "India",
            "target_country": "United States",
            "estimated_value": 20000.0,
            "currency": "USD",
        },
    )
    assert opp.status_code == 201, opp.text
    opp_id = opp.json()["id"]

    conv_tx = client.post(f"/api/v1/opportunities/{opp_id}/convert-to-transaction", headers=hdr_a)
    assert conv_tx.status_code == 201, conv_tx.text
    tx_id = conv_tx.json()["transaction_id"]

    # 3. LOGISTICS, MILESTONES, DEMURRAGE & AUTO DELAY TASK
    ship = client.post(
        "/api/v1/shipments",
        headers=hdr_a,
        json={
            "transaction_id": tx_id,
            "counterparty_id": cp_good_id,
            "mode": "sea",
            "origin": "Mundra, India",
            "destination": "Savannah, USA",
            "carrier": "Maersk",
            "container_number": "MSKU9012345",
            "estimated_arrival": (date.today() - timedelta(days=8)).isoformat(),
            "demurrage_daily_rate": 150.0,
            "free_days": 5,
        },
    )
    assert ship.status_code == 201, ship.text
    ship_id = ship.json()["id"]
    assert ship.json()["demurrage_estimate"] == 450.0

    ms = client.post(
        f"/api/v1/shipments/{ship_id}/milestones",
        headers=hdr_a,
        json={"stage_key": "departure", "title": "Vessel Sailed Mundra", "location": "Mundra Port"},
    )
    assert ms.status_code == 201
    assert len(ms.json()["milestones"]) == 2

    delay = client.patch(f"/api/v1/shipments/{ship_id}", headers=hdr_a, json={"status": "delayed"})
    assert delay.status_code == 200
    assert delay.json()["status"] == "delayed"

    # 4. RECEIVABLES, PARTIAL PAYMENT, FX GAIN/LOSS, eBRC & RECOVERY APPROVAL
    past_due = (date.today() - timedelta(days=10)).isoformat()
    inv_date = (date.today() - timedelta(days=40)).isoformat()
    rec = client.post(
        "/api/v1/finance/receivables",
        headers=hdr_a,
        json={
            "transaction_id": tx_id,
            "shipment_id": ship_id,
            "counterparty_id": cp_good_id,
            "invoice_number": "EXP-2026-881",
            "buyer_name": "Pacific Tile Distributors LLC",
            "currency": "USD",
            "total_amount": 20000.0,
            "invoice_date": inv_date,
            "due_date": past_due,
            "invoice_fx_rate": 84.0,
            "ad_bank_name": "HDFC Bank Trade Desk",
        },
    )
    assert rec.status_code == 201, rec.text
    rec_id = rec.json()["id"]
    assert rec.json()["status"] == "overdue"
    assert rec.json()["overdue_days"] >= 10

    pay = client.post(
        f"/api/v1/finance/receivables/{rec_id}/payments",
        headers=hdr_a,
        json={
            "amount": 5000.0,
            "currency": "USD",
            "actual_fx_rate": 85.0,
            "reference_number": "SWIFT-TRF-001",
        },
    )
    assert pay.status_code == 201, pay.text
    assert pay.json()["amount_received"] == 5000.0
    assert pay.json()["outstanding_amount"] == 15000.0
    # 5000 * (85.0 - 84.0) = +5000 INR FX gain
    assert pay.json()["fx_gain_loss_inr"] == 5000.0

    ebrc = client.patch(
        f"/api/v1/finance/receivables/{rec_id}/ebrc",
        headers=hdr_a,
        json={"ebrc_status": "submitted_to_ad_bank", "firc_or_brc_ref": "IRM-99123"},
    )
    assert ebrc.status_code == 200
    assert ebrc.json()["ebrc_status"] == "submitted_to_ad_bank"

    # 5. 13-CATEGORY LANDED COST & PROFITABILITY ACCURACY
    c1 = client.post(
        "/api/v1/finance/costs",
        headers=hdr_a,
        json={
            "transaction_id": tx_id,
            "cost_category": "manufacturing",
            "description": "Factory procurement batch",
            "amount": 1000000.0,
            "currency": "INR",
            "fx_rate_to_inr": 1.0,
            "fx_source": "Domestic INR",
        },
    )
    assert c1.status_code == 201

    c2 = client.post(
        "/api/v1/finance/costs",
        headers=hdr_a,
        json={
            "transaction_id": tx_id,
            "cost_category": "freight",
            "description": "Maersk Ocean Freight",
            "amount": 2000.0,
            "currency": "USD",
            "fx_rate_to_inr": 84.0,
            "fx_source": "Booking rate",
        },
    )
    assert c2.status_code == 201

    prof = client.get(f"/api/v1/finance/profitability/{tx_id}?units=1000", headers=hdr_a)
    assert prof.status_code == 200, prof.text
    p_data = prof.json()
    # Expected Revenue = 20000 * 84 = 1,680,000; Total Cost = 1,000,000 + 168,000 = 1,168,000; Profit = 512,000
    assert p_data["expected_revenue_inr"] == 1680000.0
    assert p_data["total_cost_inr"] == 1168000.0
    assert p_data["expected_profit_inr"] == 512000.0
    assert p_data["unit_cost_inr"] == 1168.0

    # 6. RISK RADAR SCAN + INSURANCE POLICY + CLAIM
    scan = client.post("/api/v1/risk-alerts/scan", headers=hdr_a)
    assert scan.status_code == 200
    assert scan.json()["new_alerts_created"] >= 1

    pol = client.post(
        "/api/v1/insurance/policies",
        headers=hdr_a,
        json={
            "policy_number": "ECGC-MAR-2026-11",
            "insurer_name": "ECGC / New India Assurance",
            "insured_amount": 25000.0,
            "valid_from": inv_date,
            "valid_to": (date.today() + timedelta(days=180)).isoformat(),
            "linked_shipment_id": ship_id,
        },
    )
    assert pol.status_code == 201
    pol_id = pol.json()["id"]

    clm = client.post(
        "/api/v1/insurance/claims",
        headers=hdr_a,
        json={
            "policy_id": pol_id,
            "shipment_id": ship_id,
            "claim_type": "damage",
            "incident_date": date.today().isoformat(),
            "description": "3 pallets chipped during port transshipment",
            "estimated_loss_amount": 900.0,
        },
    )
    assert clm.status_code == 201

    # 7. MUSAFIR AI ASSISTANT (EN/HI/GU, PERSISTENT MEMORY, WORKSPACE TOOLS, APPROVAL GATE, BARGE-IN TTS FALLBACK, VIEWER RBAC)
    st = client.get("/api/v1/musafir/status", headers=hdr_a)
    assert st.status_code == 200
    assert st.json()["avatar_asset"] == "/assets/musafir-avatar.jpg"
    assert st.json()["rig_mode"] == "photoreal_landmark_canvas"
    assert st.json()["streaming_transport"] == "websocket_parallel_sentence_pipeline"
    assert {"auto", "en", "hi", "gu", "hinglish", "gujlish", "mixed"}.issubset(set(st.json()["supported_languages"]))

    # Executive daily briefing & trade concept understanding
    brief = client.post(
        "/api/v1/musafir/chat",
        headers=hdr_a,
        json={"message": "Hello MUSAFIR, how is my business doing today?", "preferred_language": "en"},
    )
    assert brief.status_code == 200, brief.text
    assert any(tc["tool"] == "get_business_overview" for tc in brief.json()["message"]["tool_calls_log"])
    assert len(brief.json()["speech_sentences"]) >= 1

    fob = client.post(
        "/api/v1/musafir/chat",
        headers=hdr_a,
        json={"message": "Explain FOB vs CIF in simple terms", "preferred_language": "en"},
    )
    assert fob.status_code == 200
    assert "FOB" in fob.json()["message"]["content"] and "CIF" in fob.json()["message"]["content"]

    # Realtime WebSocket turn + sentence chunking + barge-in interrupt + invalid auth guard
    with client.websocket_connect("/api/v1/musafir/ws") as ws:
        ws.send_json({"type": "auth", "token": tok_a, "org_id": org_a})
        ready = ws.receive_json()
        assert ready["type"] == "ready"
        ws.send_json({"type": "turn", "message": "Show overdue export invoices", "preferred_language": "en", "speak": True})
        seen_types = []
        for _ in range(6):
            ev = ws.receive_json()
            seen_types.append(ev["type"])
            if ev["type"] == "speech_chunk" and ev["index"] == ev["total"] - 1:
                break
        assert "turn_result" in seen_types
        assert "speech_chunk" in seen_types
        ws.send_json({"type": "interrupt"})
        intr = ws.receive_json()
        assert intr == {"type": "state", "state": "interrupted"}

    with client.websocket_connect("/api/v1/musafir/ws") as bad_ws:
        bad_ws.send_json({"type": "auth", "token": "invalid.jwt.token", "org_id": org_a})
        err_ev = bad_ws.receive_json()
        assert err_ev["type"] == "error"

    # Query overdue invoices in English
    chat1 = client.post(
        "/api/v1/musafir/chat",
        headers=hdr_a,
        json={"message": "Show overdue export invoices", "preferred_language": "en", "input_mode": "voice"},
    )
    assert chat1.status_code == 200, chat1.text
    conv_id = chat1.json()["conversation_id"]
    msg1 = chat1.json()["message"]
    assert "Pacific Tile Distributors LLC" in msg1["content"]
    assert "15,000.00" in msg1["content"]
    assert any(tc["tool"] == "get_receivables" for tc in msg1["tool_calls_log"])

    # Follow-up in Hindi within same persistent thread
    chat2 = client.post(
        "/api/v1/musafir/chat",
        headers=hdr_a,
        json={"conversation_id": conv_id, "message": "कौन से शिपमेंट delayed हैं?", "preferred_language": "hi"},
    )
    assert chat2.status_code == 200, chat2.text
    assert any(tc["tool"] == "get_shipments" for tc in chat2.json()["message"]["tool_calls_log"])

    # Ask MUSAFIR in Gujarati
    chat3 = client.post(
        "/api/v1/musafir/chat",
        headers=hdr_a,
        json={"conversation_id": conv_id, "message": "મારા નફો અને profitability બતાવો", "preferred_language": "gu"},
    )
    assert chat3.status_code == 200, chat3.text
    assert any(tc["tool"] == "get_profitability" for tc in chat3.json()["message"]["tool_calls_log"])

    # Ask MUSAFIR to prepare payment reminder -> MUST stage pending approval, never auto-send
    chat4 = client.post(
        "/api/v1/musafir/chat",
        headers=hdr_a,
        json={
            "conversation_id": conv_id,
            "message": "Prepare a payment reminder for EXP-2026-881",
            "preferred_language": "en",
        },
    )
    assert chat4.status_code == 200, chat4.text
    pending_id = chat4.json()["message"]["pending_approval_id"]
    assert pending_id is not None

    # Verify history persisted
    hist = client.get(f"/api/v1/musafir/conversations/{conv_id}/messages", headers=hdr_a)
    assert hist.status_code == 200
    assert len(hist.json()) == 8  # 4 user + 4 assistant messages

    # Confirm staged approval (honest approved_manual since SMTP isn't configured)
    dec = client.post(
        f"/api/v1/approvals/{pending_id}/decide",
        headers=hdr_a,
        json={"decision": "approve", "decision_note": "Approved after verifying SWIFT balance"},
    )
    assert dec.status_code == 200, dec.text
    assert dec.json()["status"] in {"executed", "approved_manual"}

    # Voice TTS offline-safe check + Real STT audio test + Speech sanitizer check + Context follow-up test
    tts = client.post("/api/v1/musafir/tts", headers=hdr_a, json={"text": "Hello, checking invoice status.", "language": "en"})
    assert tts.status_code == 200
    if tts.headers.get("content-type", "").startswith("audio/"):
        assert len(tts.content) > 500
    else:
        t_json = tts.json()
        assert t_json.get("voice_unavailable") is True
        assert "API_KEY" not in t_json.get("user_message", "")

    from pathlib import Path
    from app.services.voice_service import sanitize_for_speech

    sanitized = sanitize_for_speech("Traceback (most recent call last): GEMINI_API_KEY HTTP 500 Endpoint unavailable")
    assert "GEMINI_API_KEY" not in sanitized and "Traceback" not in sanitized and "Endpoint" not in sanitized

    sample_mp3 = Path(__file__).resolve().parents[1] / "scripts" / "voice_samples" / "prabhat_en.mp3"
    if sample_mp3.exists():
        stt_res = client.post(
            "/api/v1/musafir/stt",
            headers=hdr_a,
            data={"language": "en"},
            files={"file": ("prabhat_en.mp3", sample_mp3.read_bytes(), "audio/mpeg")},
        )
        assert stt_res.status_code == 200, stt_res.text
        assert stt_res.json()["transcribed"] is True
        assert "shipment" in stt_res.json()["text"].lower()

    profit_q = client.post(
        "/api/v1/musafir/chat",
        headers=hdr_a,
        json={"message": "Explain how an exporter can calculate the actual profit from an international shipment", "preferred_language": "en"},
    )
    assert profit_q.status_code == 200
    p_conv = profit_q.json()["conversation_id"]
    assert "margin" in profit_q.json()["message"]["content"].lower() or "profit" in profit_q.json()["message"]["content"].lower()

    follow_q = client.post(
        "/api/v1/musafir/chat",
        headers=hdr_a,
        json={"conversation_id": p_conv, "message": "Can you explain that in simpler language?", "preferred_language": "en"},
    )
    assert follow_q.status_code == 200
    assert "Put simply:" in follow_q.json()["message"]["content"]
    assert "profit" in follow_q.json()["message"]["content"].lower()

    # Viewer RBAC check: invite viewer into Org A, register viewer, accept invitation, and verify 403/guard
    viewer_inv = client.post(
        "/api/v1/organisations/invite",
        headers=hdr_a,
        json={"email": "viewer_a@gujceramics.in", "role": "viewer"},
    )
    assert viewer_inv.status_code in {200, 201}, viewer_inv.text
    inv_tok = viewer_inv.json()["token"]
    v_tok, _, _ = _register_org(client, "viewer_a@gujceramics.in", "Viewer Own Org")
    acc = client.post(
        f"/api/v1/organisations/invitations/{inv_tok}/accept",
        headers={"Authorization": f"Bearer {v_tok}"},
    )
    assert acc.status_code == 200, acc.text
    v_hdr = {"Authorization": f"Bearer {v_tok}", "X-Organisation-Id": org_a}
    v_fin = client.post(
        "/api/v1/finance/receivables",
        headers=v_hdr,
        json={"invoice_number": "X99", "buyer_name": "Y", "currency": "USD", "total_amount": 100, "invoice_date": inv_date, "due_date": past_due},
    )
    assert v_fin.status_code == 403
    v_musafir = client.post(
        "/api/v1/musafir/chat",
        headers=v_hdr,
        json={"message": "Send payment reminder for EXP-2026-881", "preferred_language": "en"},
    )
    assert v_musafir.status_code == 200
    assert v_musafir.json()["message"]["pending_approval_id"] is None

    # 8. MULTI-TENANT ISOLATION ACROSS ALL NEW MODULES
    assert client.get("/api/v1/shipments", headers=hdr_b).json() == []
    assert client.get("/api/v1/finance/receivables", headers=hdr_b).json() == []
    assert client.get("/api/v1/counterparties", headers=hdr_b).json() == []
    assert client.get("/api/v1/opportunities", headers=hdr_b).json() == []
    assert client.get("/api/v1/approvals", headers=hdr_b).json() == []
    assert client.get("/api/v1/musafir/conversations", headers=hdr_b).json() == []
    assert client.get(f"/api/v1/musafir/conversations/{conv_id}/messages", headers=hdr_b).status_code == 404
    assert client.post(f"/api/v1/approvals/{pending_id}/decide", headers=hdr_b, json={"decision": "reject"}).status_code == 404
