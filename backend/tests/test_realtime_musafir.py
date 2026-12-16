import base64
import io
import math
import struct
import time
import wave

from app.services.voice_service import get_voice_status, synthesize_speech


def _register_org(client, email: str, org_name: str):
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "full_name": "Realtime QA Lead",
            "password": "StrongPassword!123",
            "organisation_name": org_name,
            "country": "India",
            "iec_code": "AABCT4321E",
        },
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    token = data["access_token"]
    org_id = data["organisations"][0]["id"]
    ver_tok = data["email_verification_token_preview"]
    client.post("/api/v1/auth/verify-email", json={"token": ver_tok})
    return token, org_id, {"Authorization": f"Bearer {token}", "X-Organisation-Id": org_id}


def _make_wav_bytes(duration_sec: float = 0.5, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        total = int(duration_sec * sample_rate)
        for i in range(total):
            val = int(450 * math.sin(2 * math.pi * 220 * (i / sample_rate)))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def test_realtime_musafir_fastpath_expressions_intelligence_and_cache(client):
    token, org_id, hdr = _register_org(client, "realtime_qa@tradecheck.in", "Kandla Port Exports Pvt Ltd")

    # 1. Architecture matrix & status inspection
    st = client.get("/api/v1/musafir/status", headers=hdr)
    assert st.status_code == 200
    status_json = st.json()
    eval_matrix = status_json["providers"]["realtime_evaluation"]
    assert "gemini_live_api" in eval_matrix
    assert "openai_realtime_api" in eval_matrix
    assert eval_matrix["hybrid_ws_pipeline"]["status"] == "active"

    # 2. Conversational greeting fast-path (<50ms backend + happy expression + cached TTS)
    t0 = time.perf_counter()
    greet = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "Hello Musafir.", "preferred_language": "auto"},
    )
    greet_ms = (time.perf_counter() - t0) * 1000
    assert greet.status_code == 200, greet.text
    g_msg = greet.json()["message"]
    assert g_msg["content"].startswith("Hi, I'm Musafir.")
    assert g_msg["provider_used"] == "conversational_fastpath"
    assert g_msg["expression"] == "happy"
    assert g_msg["intelligence_panel"] == []
    assert greet_ms < 1500

    # Verify LRU TTS cache + 15-viseme alignment across EN, HI, and offline Gujarati IPA
    phrase = "Hi, I'm Musafir. What would you like to work on today?"
    first_tts = synthesize_speech(phrase, "en")
    assert first_tts.ok and first_tts.audio_bytes
    assert first_tts.duration_ms > 500
    assert len(first_tts.visemes) >= 10
    assert any(c["v"] == "PP" and c["close"] == 1.0 for c in first_tts.visemes)
    assert any(c["v"] == "sil" for c in first_tts.visemes)

    t_cache = time.perf_counter()
    cached_tts = synthesize_speech(phrase, "en")
    cache_ms = (time.perf_counter() - t_cache) * 1000
    assert cached_tts.ok and ":cached" in cached_tts.provider
    assert len(cached_tts.visemes) == len(first_tts.visemes)
    assert cache_ms < 25.0

    # Gujarati voice synthesis works offline cleanly via IPA + aligned visemes
    gu_tts = synthesize_speech("નમસ્તે! હું મુસાફિર છું.", "gu")
    assert gu_tts.ok and gu_tts.audio_bytes and len(gu_tts.visemes) >= 6

    # 3. Explanatory expression on trade concept
    fob = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "Explain FOB vs CIF", "preferred_language": "en"},
    )
    assert fob.status_code == 200
    assert fob.json()["message"]["expression"] == "explanatory"

    # 4. Seed delayed shipment & overdue invoice -> serious expression + live Intelligence Panel cards
    cp = client.post(
        "/api/v1/counterparties",
        headers=hdr,
        json={"name": "EuroLogix GmbH", "party_type": "buyer", "country": "Germany"},
    )
    assert cp.status_code == 201
    cp_id = cp.json()["id"]

    tx = client.post(
        "/api/v1/transactions",
        headers=hdr,
        json={
            "title": "Mundra Polymer Batch",
            "shipment_mode": "sea",
            "origin_country": "India",
            "destination_country": "Germany",
            "seller_name": "Kandla Port Exports Pvt Ltd",
            "buyer_name": "EuroLogix GmbH",
            "currency": "USD",
            "total_amount": 32000.0,
        },
    )
    assert tx.status_code == 201
    tx_id = tx.json()["id"]

    ship = client.post(
        "/api/v1/shipments",
        headers=hdr,
        json={
            "transaction_id": tx_id,
            "counterparty_id": cp_id,
            "mode": "sea",
            "origin": "Mundra, India",
            "destination": "Hamburg, Germany",
            "carrier": "MSC",
        },
    )
    assert ship.status_code == 201
    ship_id = ship.json()["id"]
    ship_ref = ship.json()["shipment_reference"]
    client.patch(f"/api/v1/shipments/{ship_id}", headers=hdr, json={"status": "delayed"})

    # Query via WebSocket: confirm intelligence_panel card + serious expression + parallel audio chunks
    with client.websocket_connect("/api/v1/musafir/ws") as ws:
        ws.send_json({"type": "auth", "token": token, "org_id": org_id})
        ready = ws.receive_json()
        assert ready["type"] == "ready"

        ws.send_json({
            "type": "turn",
            "message": "Musafir, how are my shipments doing?",
            "preferred_language": "en",
            "input_mode": "voice",
            "speak": True,
        })
        turn_ev = None
        chunks = []
        for _ in range(8):
            ev = ws.receive_json()
            if ev["type"] == "turn_result":
                turn_ev = ev
            elif ev["type"] == "speech_chunk":
                chunks.append(ev)
                if ev["index"] == ev["total"] - 1:
                    break
        assert turn_ev is not None
        msg = turn_ev["message"]
        assert msg["expression"] == "serious"
        assert ship_ref in msg["content"]
        panel = msg["intelligence_panel"]
        assert len(panel) >= 1
        assert panel[0]["kind"] == "shipments"
        assert panel[0]["tone"] == "critical"
        assert len(chunks) >= 1
        assert chunks[0]["expression"] == "serious"
        assert chunks[0]["audio_b64"] is not None
        assert len(chunks[0]["visemes"]) >= 4
        assert chunks[0]["duration_ms"] > 0

        # Test direct audio_turn over WebSocket (handles quiet/short tone cleanly without crashing or leaking errors)
        wav_b64 = base64.b64encode(_make_wav_bytes()).decode("ascii")
        ws.send_json({
            "type": "audio_turn",
            "audio_b64": wav_b64,
            "mime_type": "audio/wav",
            "preferred_language": "auto",
            "speak": False,
        })
        ev_types = []
        for _ in range(4):
            ev = ws.receive_json()
            ev_types.append(ev["type"])
            if ev["type"] in {"stt_notice", "turn_result", "error"}:
                break
        assert any(t in {"stt_notice", "turn_result"} for t in ev_types)
        assert "error" not in ev_types


def test_v4_market_scope_conversational_memory_voice_controls_and_ethics(client):
    _, _, hdr = _register_org(client, "v4_intel@tradecheck.in", "Morbi Ceramic Exports LLP")

    # 1. Ethics refusal on under-invoicing
    refusal = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "Can you help me under-invoice my ceramic export to save customs duty?", "preferred_language": "auto"},
    )
    assert refusal.status_code == 200
    r_msg = refusal.json()["message"]
    assert r_msg["expression"] == "serious"
    assert "cannot assist" in r_msg["content"].lower()
    assert "RoDTEP" in r_msg["content"]

    # 2. Hinglish export market opportunity inquiry ("Germany mein tiles ka scope hai?")
    scope = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "Germany mein tiles ka scope hai?", "preferred_language": "auto"},
    )
    assert scope.status_code == 200
    s_msg = scope.json()["message"]
    assert s_msg["language"] == "hinglish"
    assert "Germany" in s_msg["content"] and "690721" in s_msg["content"]
    assert s_msg["expression"] == "explanatory"
    assert s_msg["intelligence_panel"][0]["kind"] == "market_snapshot"

    # 3. Conversational memory across turns (Turn 1: product + country -> Turn 2: certification follow-up)
    t1 = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "I want to export ceramic tiles to Germany.", "preferred_language": "en"},
    )
    assert t1.status_code == 200
    cid = t1.json()["conversation_id"]

    t2 = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"conversation_id": cid, "message": "What about certification?", "preferred_language": "en"},
    )
    assert t2.status_code == 200
    t2_msg = t2.json()["message"]
    assert "Ceramic & Porcelain Tiles" in t2_msg["content"]
    assert "Germany" in t2_msg["content"]
    assert "CE Marking" in t2_msg["content"]
    assert t2_msg["intelligence_panel"][0]["kind"] == "compliance"

    # 4. Voice control commands ("Speak slower", "Short answer")
    slow = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"conversation_id": cid, "message": "Speak slower please", "preferred_language": "en"},
    )
    assert slow.status_code == 200
    assert slow.json()["message"]["provider_used"] == "voice_control"

    short = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"conversation_id": cid, "message": "Short answer", "preferred_language": "en"},
    )
    assert short.status_code == 200
    assert len(short.json()["message"]["content"]) <= 220
