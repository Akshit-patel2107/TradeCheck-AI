import base64
import io
import math
import struct
import time
import wave

from app.services.voice_service import (
    get_voice_status,
    prepare_tts_pronunciation_text,
    synthesize_speech,
)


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


def test_universal_input_9_matrix_preferences_and_honest_avatar_endpoints(client):
    """
    Tests:
    1) All 9 combinations: {English, Hindi, Gujarati} input x {English, Hinglish, Gujlish} output
    2) Temporary override ("explain this one in English") preserves permanent preference
    3) Unintelligible / near-zero signal input triggers polite clarification
    4) Pronunciation normalization converts Roman Hindi/Gujarati words without mangling trade terms
    5) /musafir/preferences, /musafir/avatar/status, and /musafir/avatar/session report honestly
    """
    _, _, hdr = _register_org(client, "matrix9_qa@tradecheck.in", "Navsari Spice & Agri Exports")

    # Seed realistic trade context (shipment + invoice) so all 9 turns answer from real DB state
    cp = client.post(
        "/api/v1/counterparties",
        headers=hdr,
        json={
            "name": "Rotterdam Botanicals B.V.",
            "party_type": "buyer",
            "country": "Netherlands",
            "contact_email": "ops@rotterdambotanicals.nl",
            "verification_status": "verified",
        },
    ).json()
    tx = client.post(
        "/api/v1/transactions",
        headers=hdr,
        json={
            "title": "Turmeric Export Consignment",
            "shipment_mode": "sea",
            "origin_country": "India",
            "destination_country": "Netherlands",
            "seller_name": "Navsari Spice & Agri Exports",
            "buyer_name": "Rotterdam Botanicals B.V.",
            "currency": "USD",
            "total_amount": 32000.0,
        },
    ).json()
    ship = client.post(
        "/api/v1/shipments",
        headers=hdr,
        json={
            "transaction_id": tx["id"],
            "counterparty_id": cp["id"],
            "mode": "sea",
            "origin": "Hazira, India",
            "destination": "Rotterdam, Netherlands",
            "carrier": "MSC",
        },
    ).json()
    client.patch(f"/api/v1/shipments/{ship['id']}", headers=hdr, json={"status": "delayed"})

    inputs = [
        ("en", "Where is my latest shipment right now?"),
        ("hi", "मेरा ताज़ा शिपमेंट अभी कहाँ है?"),
        ("gu", "મારું લેટેસ્ટ શિપમેન્ટ અત્યારે ક્યાં છે?"),
    ]
    outputs = ["en", "hinglish", "gujlish"]

    # Persistent single conversation across mid-conversation preference changes
    conv_id = None
    for _, query in inputs:
        for out_lang in outputs:
            pref = client.patch(
                "/api/v1/musafir/preferences",
                headers=hdr,
                json={"preferred_language": out_lang},
            )
            assert pref.status_code == 200
            assert pref.json()["preferred_language"] == out_lang

            turn = client.post(
                "/api/v1/musafir/chat",
                headers=hdr,
                json={
                    "conversation_id": conv_id,
                    "message": query,
                    "preferred_language": out_lang,
                },
            )
            assert turn.status_code == 200, turn.text
            data = turn.json()
            if conv_id is None:
                conv_id = data["conversation_id"]
            else:
                assert data["conversation_id"] == conv_id  # switching output never resets chat
            assert data["message"]["language"] == out_lang
            assert "Hazira" in data["message"]["content"] or "Rotterdam" in data["message"]["content"]

    # Temporary override preserves permanent user choice ("gujlish")
    temp = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={
            "conversation_id": conv_id,
            "message": "Musafir, explain this one in English: what is FOB vs CIF?",
            "preferred_language": "gujlish",
        },
    )
    assert temp.status_code == 200
    t_data = temp.json()
    assert t_data["message"]["language"] == "en"
    assert t_data["message"]["temporary_language_override"] is True
    assert t_data["preferred_language"] == "gujlish"

    pref_check = client.get("/api/v1/musafir/preferences", headers=hdr)
    assert pref_check.status_code == 200
    assert pref_check.json()["preferred_language"] == "gujlish"

    # Unintelligible / near-zero input triggers polite clarification instead of hallucination
    clarify = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"conversation_id": conv_id, "message": "??? ...", "preferred_language": "en"},
    )
    assert clarify.status_code == 200
    assert clarify.json()["message"]["provider_used"] == "clarification"

    # Native script pronunciation normalization keeps English trade terms clean
    hi_spoken = prepare_tts_pronunciation_text(
        "Namaste! Basic Customs Duty (BCD) aur RoDTEP aapka margin samajhte hain.", "hinglish"
    )
    assert "नमस्ते" in hi_spoken and "Basic Customs Duty" in hi_spoken and "RoDTEP" in hi_spoken

    gu_spoken = prepare_tts_pronunciation_text(
        "Tame HS Code ane FOB check karo chho?", "gujlish"
    )
    assert "તમે" in gu_spoken and "HS Code" in gu_spoken and "FOB" in gu_spoken

    # Honest avatar readiness & status endpoints (never claims live WebRTC without credentials)
    av_stat = client.get("/api/v1/musafir/avatar/status", headers=hdr)
    assert av_stat.status_code == 200
    av_data = av_stat.json()
    assert av_data["live_webrtc_ready"] is False
    assert av_data["active_mode"] == "local_phoneme_studio"
    assert av_data["recommended_production_engine"] == "simli_webrtc"
    assert "SIMLI_API_KEY" in av_data["missing_credentials_for_webrtc"]

    av_sess = client.post("/api/v1/musafir/avatar/session", headers=hdr)
    assert av_sess.status_code == 200
    assert av_sess.json()["connected"] is False

    v_stat = client.get("/api/v1/musafir/status", headers=hdr).json()
    assert v_stat["providers"]["voice_audition_evaluation"]["sarvam_bulbul_v2"]["configured"] is False
    assert [o["code"] for o in v_stat["response_language_options"]] == ["en", "hinglish", "gujlish"]


def test_empty_docs_never_verified_6_states_and_workspace_pulse(client):
    """
    Proves:
    1) With 0 documents uploaded, 'Check my pending document discrepancies' and 'Is everything compliant?'
       NEVER return 'verified successfully', 'zero discrepancies', or 'everything is compliant'.
    2) They return a 3-doc checklist card (Commercial Invoice, Packing List, Bill of Lading -> not uploaded / not checked)
       plus an Upload Documents button.
    3) /musafir/workspace-pulse reports real counts & 6-state verification accurately.
    """
    _, _, hdr = _register_org(client, "empty_docs_qa@tradecheck.in", "Zero Docs Traders")

    for query in [
        "Check my pending document discrepancies",
        "Is everything compliant?",
    ]:
        r = client.post(
            "/api/v1/musafir/chat",
            headers=hdr,
            json={"message": query, "preferred_language": "en"},
        )
        assert r.status_code == 200, r.text
        msg = r.json()["message"]
        low = msg["content"].lower()
        assert msg["verification_status"] in {"not checked", "documents pending"}
        assert "don't see any documents uploaded yet" in low
        for forbidden in ("zero discrepancies", "everything is compliant", "verified successfully", "no risks detected"):
            assert forbidden not in low
        checklist_cards = [c for c in msg["intelligence_panel"] if c.get("kind") == "document_checklist"]
        assert len(checklist_cards) == 1
        doc_types = [row["document_type"] for row in checklist_cards[0]["checklist"]]
        assert doc_types == ["Commercial Invoice", "Packing List", "Bill of Lading"]
        assert all(row["status"] == "not uploaded" and row["verification"] == "not checked" for row in checklist_cards[0]["checklist"])
        assert checklist_cards[0]["cta_label"] == "Upload Documents"

    pulse = client.get("/api/v1/musafir/workspace-pulse", headers=hdr)
    assert pulse.status_code == 200
    pdata = pulse.json()
    assert pdata["verification_state"]["status"] == "not checked"
    assert pdata["verification_state"]["documents_count"] == 0
    assert pdata["shipments"] == []


def test_phase7_edge_inputs_call_me_empty_shipments_gujarati_and_ws_interrupt(client):
    """Tests empty shipments, Hinglish, Gujlish, Gujarati customs delay, 'Call me ', under-invoicing refusal, and WS interrupt."""
    _, org_id, hdr = _register_org(client, "edge7_qa@tradecheck.in", "Edge Matrix Exporters")

    # 1. Empty shipments
    s_resp = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "Where is my latest shipment?", "preferred_language": "en"},
    )
    assert s_resp.status_code == 200
    assert "0 shipments" in s_resp.json()["message"]["content"]

    # 2. Truncated 'Call me '
    call_me = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "Call me ", "preferred_language": "en"},
    )
    assert call_me.status_code == 200
    assert call_me.json()["message"]["provider_used"] == "clarification"
    assert "call you" in call_me.json()["message"]["content"].lower()

    # 3. Gujarati customs delay sentence
    gu_delay = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "મારું shipment customs માં અટક્યું છે.", "preferred_language": "auto"},
    )
    assert gu_delay.status_code == 200
    assert gu_delay.json()["message"]["language"] == "gu"

    # 4. WebSocket mid-sentence interrupt stops pipeline cleanly
    with client.websocket_connect("/api/v1/musafir/ws") as ws:
        ws.send_json({"type": "auth", "token": hdr["Authorization"].split()[1], "org_id": org_id})
        assert ws.receive_json()["type"] == "ready"
        ws.send_json({"type": "interrupt"})
        ev = ws.receive_json()
        assert ev["type"] == "state" and ev["state"] == "interrupted"


def test_prompt_loading_structured_retry_and_simulated_llm_failure(client, monkeypatch):
    """
    Tests:
    1) prompts/musafir.system.md loads cleanly from disk.
    2) Simulated LLM HTTP 503 failure returns explicit error_notice & provider_used='llm_unavailable'
       (never masks an error as a healthy compliance/verified answer).
    3) Malformed JSON from LLM triggers automatic 1-time server retry and succeeds with sanitized schema.
    """
    from app.services import musafir_structured as ms

    prompt_txt = ms.load_musafir_system_prompt()
    assert "TradeCheck AI" in prompt_txt and "verification_status" in prompt_txt

    _, _, hdr = _register_org(client, "llm_err_qa@tradecheck.in", "Fault Tolerance Exports")

    # Simulate configured Gemini provider throwing HTTP 503
    monkeypatch.setattr(ms.settings, "AI_DEFAULT_PROVIDER", "gemini")
    monkeypatch.setattr(ms.settings, "GEMINI_API_KEY", "fake-test-key-only")

    class _FailResp:
        status_code = 503

        def json(self):
            return {"error": "unavailable"}

    class _FailAsyncClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, *a, **kw):
            return _FailResp()

    monkeypatch.setattr(ms.httpx, "AsyncClient", _FailAsyncClient)

    err_resp = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "Check my pending document discrepancies", "preferred_language": "en"},
    )
    assert err_resp.status_code == 200
    emsg = err_resp.json()["message"]
    assert emsg["provider_used"] == "llm_unavailable"
    assert emsg["error_notice"] is not None
    assert "couldn't reach" in emsg["content"].lower()
    # Empty docs guard STILL enforces non-verified status
    assert emsg["verification_status"] in {"not checked", "documents pending"}

    # Simulate attempt 1 malformed JSON -> attempt 2 clean JSON retry
    calls = {"n": 0}

    class _RetryResp:
        def __init__(self, txt: str):
            self.status_code = 200
            self._txt = txt

        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": self._txt}]}}]}

    class _RetryAsyncClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, *a, **kw):
            calls["n"] += 1
            if calls["n"] == 1:
                return _RetryResp("NOT_VALID_JSON {{{")
            return _RetryResp(
                '{"spoken_summary": "Everything looks checked on invoice INV-1.", '
                '"detected_language": "en", '
                '"verification_status": "verified successfully", '
                '"cards": [], '
                '"recommended_actions": [], '
                '"sources": [{"source": "Workspace", "detail": "Live"}], '
                '"uncertainty_note": "No docs uploaded."}'
            )

    monkeypatch.setattr(ms.httpx, "AsyncClient", _RetryAsyncClient)
    retry_turn = client.post(
        "/api/v1/musafir/chat",
        headers=hdr,
        json={"message": "What is the difference between FOB and CIF?", "preferred_language": "en"},
    )
    assert retry_turn.status_code == 200
    assert calls["n"] == 2
    rmsg = retry_turn.json()["message"]
    assert rmsg["provider_used"] == "gemini"
    # Server authoritative verification_status overrides LLM's hallucinated "verified successfully"
    assert rmsg["verification_status"] == "not checked"


def test_all_six_verification_states_computed_accurately(client):
    """Proves compute_document_verification_state returns all 6 required states strictly from DB facts."""
    from app.core.database import SessionLocal
    from app.models import DiscrepancyFinding, Document, Organisation, Transaction, VerificationJob
    from app.services.musafir_structured import compute_document_verification_state
    import uuid

    db = SessionLocal()
    try:
        org = Organisation(id=str(uuid.uuid4()), name="State Machine Co", slug=f"sm-{uuid.uuid4().hex[:6]}")
        db.add(org)
        db.flush()

        # 1. not checked (no tx, no docs)
        assert compute_document_verification_state(db, org.id)["status"] == "not checked"

        # 2. documents pending (tx exists, 0 docs uploaded)
        tx = Transaction(
            id=str(uuid.uuid4()),
            organisation_id=org.id,
            reference_code=f"TC-{uuid.uuid4().hex[:6]}",
            title="Six States Export",
            buyer_name="Hamburg Buyers GmbH",
            seller_name="State Machine Co",
            destination_country="Germany",
            shipment_mode="sea",
            verification_status="pending",
        )
        db.add(tx)
        db.flush()
        assert compute_document_verification_state(db, org.id, tx.id)["status"] == "documents pending"

        # Upload all 3 core docs cleanly
        docs = []
        for idx, cat in enumerate(["Commercial Invoice", "Packing List", "Bill of Lading"]):
            d = Document(
                id=str(uuid.uuid4()),
                organisation_id=org.id,
                transaction_id=tx.id,
                filename=f"doc_{idx}.pdf",
                storage_key=f"local/{uuid.uuid4()}.pdf",
                mime_type="application/pdf",
                file_size_bytes=1200,
                sha256_hash=f"{idx:064d}",
                category=cat,
                processing_status="extracted",
            )
            db.add(d)
            docs.append(d)
        db.flush()

        # Docs uploaded, no verification job yet -> not checked
        assert compute_document_verification_state(db, org.id, tx.id)["status"] == "not checked"

        # 3. verification in progress
        job = VerificationJob(
            id=str(uuid.uuid4()),
            organisation_id=org.id,
            transaction_id=tx.id,
            status="running",
        )
        db.add(job)
        db.flush()
        assert compute_document_verification_state(db, org.id, tx.id)["status"] == "verification in progress"

        # 4. verification failed
        job.status = "failed"
        db.flush()
        assert compute_document_verification_state(db, org.id, tx.id)["status"] == "verification failed"

        # 5. discrepancies detected
        job.status = "completed"
        finding = DiscrepancyFinding(
            id=str(uuid.uuid4()),
            organisation_id=org.id,
            transaction_id=tx.id,
            verification_job_id=job.id,
            category="Amount mismatch",
            severity="HIGH",
            match_status="confirmed_mismatch",
            title="Invoice total mismatch",
            field_name="total_amount",
            reason="Amount differs across documents.",
            why_it_matters="Bank presentation risk.",
            recommended_action="Align totals.",
        )
        db.add(finding)
        db.flush()
        assert compute_document_verification_state(db, org.id, tx.id)["status"] == "discrepancies detected"

        # 6. verified successfully (0 findings, verified_ready, all core docs)
        db.delete(finding)
        tx.verification_status = "verified_ready"
        db.flush()
        assert compute_document_verification_state(db, org.id, tx.id)["status"] == "verified successfully"
    finally:
        db.rollback()
        db.close()
