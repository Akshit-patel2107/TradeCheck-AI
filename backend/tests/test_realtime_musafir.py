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
    assert "Hey! Good to hear from you." in g_msg["content"]
    assert g_msg["provider_used"] == "conversational_fastpath"
    assert g_msg["expression"] == "happy"
    assert g_msg["intelligence_panel"] == []
    assert greet_ms < 1500

    # Verify LRU TTS cache delivers instant (<25ms) hit on repeated phrase
    first_tts = synthesize_speech("Hey! Good to hear from you. What would you like to explore today?", "en")
    assert first_tts.ok and first_tts.audio_bytes
    t_cache = time.perf_counter()
    cached_tts = synthesize_speech("Hey! Good to hear from you. What would you like to explore today?", "en")
    cache_ms = (time.perf_counter() - t_cache) * 1000
    assert cached_tts.ok and ":cached" in cached_tts.provider
    assert cache_ms < 25.0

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
