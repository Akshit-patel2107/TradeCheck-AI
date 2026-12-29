import asyncio
import base64
import json
import time
from typing import Any, Dict, Optional

import httpx
from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Response, UploadFile, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.core.deps import OrgContext, get_org_context, resolve_org_context_from_token
from app.models import MusafirConversation, MusafirMessage
from app.services.avatar_provider import (
    create_realtime_avatar_session,
    evaluate_digital_human_providers,
)
from app.services.musafir_engine import run_musafir_turn, run_musafir_turn_async
from app.services.musafir_structured import build_workspace_pulse
from app.services.musafir_trade_expert import dispatch_musafir_trade_tool
from app.services.voice_service import (
    LangCode,
    get_voice_status,
    split_speech_sentences,
    synthesize_speech,
    transcribe_audio_bytes,
)

router = APIRouter(prefix="/musafir", tags=["MUSAFIR AI Companion"])
settings = get_settings()


class ConversationCreate(BaseModel):
    title: Optional[str] = "New MUSAFIR Session"
    preferred_language: str = Field(default="auto", pattern="^(auto|en|hi|gu|hinglish|gujlish|mixed)$")
    context_transaction_id: Optional[str] = None


class ChatTurnRequest(BaseModel):
    conversation_id: Optional[str] = None
    message: str = Field(min_length=1, max_length=4000)
    preferred_language: str = Field(default="auto", pattern="^(auto|en|hi|gu|hinglish|gujlish|mixed)$")
    voice_language: Optional[str] = Field(default="auto", pattern="^(auto|en|hi|gu|hinglish|gujlish)$")
    input_mode: str = Field(default="text", pattern="^(text|voice)$")
    context_transaction_id: Optional[str] = None


class TTSRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    language: str = Field(default="auto", pattern="^(auto|en|hi|gu|hinglish|gujlish|mixed)$")
    speed: float = Field(default=1.0, ge=0.75, le=1.25)


class PreferencesUpdate(BaseModel):
    preferred_language: str = Field(..., pattern="^(auto|en|hi|gu|hinglish|gujlish|mixed)$")


@router.get("/status")
def musafir_status(ctx: OrgContext = Depends(get_org_context)):
    return get_voice_status()


@router.get("/avatar/status")
def musafir_avatar_status(ctx: OrgContext = Depends(get_org_context)):
    """Honest readiness matrix across Simli / HeyGen / Tavus WebRTC and Phoneme-Synced Studio."""
    return evaluate_digital_human_providers()


@router.post("/avatar/session")
def musafir_avatar_session(ctx: OrgContext = Depends(get_org_context)):
    """Creates a live digital-human WebRTC session or returns Stork Live SDK configuration."""
    return create_realtime_avatar_session()


class GeminiLiveTokenRequest(BaseModel):
    transaction_id: Optional[str] = None
    preferred_language: str = Field(default="auto", pattern="^(auto|en|hi|gu|hinglish|gujlish|mixed)$")


@router.post("/gemini-live/token")
def create_gemini_live_session_token(
    payload: Optional[GeminiLiveTokenRequest] = Body(default=None),
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    """
    Mints a short-lived Google Gemini Live ephemeral auth token on the server.
    Never exposes permanent GEMINI_API_KEY to the browser.
    """
    req = payload or GeminiLiveTokenRequest()
    pulse = build_workspace_pulse(db, ctx.organisation.id, req.transaction_id)
    if not settings.GEMINI_API_KEY:
        return {
            "live_available": False,
            "reason": "GEMINI_API_KEY is not configured on the backend server.",
            "avatar_provider": settings.AVATAR_PROVIDER,
            "stork_avatar": settings.STORK_DEFAULT_AVATAR,
            "stork_site_key": settings.STORK_SITE_KEY or None,
            "workspace_pulse": pulse,
        }

    try:
        resp = httpx.post(
            "https://generativelanguage.googleapis.com/v1alpha/auth_tokens",
            headers={"x-goog-api-key": settings.GEMINI_API_KEY, "Content-Type": "application/json"},
            json={"uses": 1},
            timeout=12.0,
        )
        if resp.status_code != 200:
            return {
                "live_available": False,
                "reason": f"Google Live token issuance returned HTTP {resp.status_code}.",
                "avatar_provider": settings.AVATAR_PROVIDER,
                "stork_avatar": settings.STORK_DEFAULT_AVATAR,
                "stork_site_key": settings.STORK_SITE_KEY or None,
                "workspace_pulse": pulse,
            }
        token_name = resp.json().get("name", "")
        model = settings.GEMINI_LIVE_MODEL or "gemini-2.5-flash-native-audio-latest"
        return {
            "live_available": bool(token_name),
            "ephemeral_token": token_name,
            "ws_url": "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained",
            "model": f"models/{model}",
            "voice_name": settings.GEMINI_LIVE_VOICE or "Orus",
            "avatar_provider": settings.AVATAR_PROVIDER or "stork_live",
            "stork_avatar": settings.STORK_DEFAULT_AVATAR or "b",
            "stork_site_key": settings.STORK_SITE_KEY or None,
            "preferred_language": req.preferred_language,
            "workspace_pulse": pulse,
        }
    except Exception as exc:
        return {
            "live_available": False,
            "reason": f"Could not reach Gemini Live auth endpoint ({type(exc).__name__}).",
            "avatar_provider": settings.AVATAR_PROVIDER or "stork_live",
            "stork_avatar": settings.STORK_DEFAULT_AVATAR or "a",
            "stork_site_key": settings.STORK_SITE_KEY or None,
            "workspace_pulse": pulse,
        }


class AskDocumentsRequest(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    transaction_id: Optional[str] = None
    preferred_language: str = Field(default="auto", pattern="^(auto|en|hi|gu|hinglish|gujlish|mixed)$")


class TradeToolRequest(BaseModel):
    tool_name: str = Field(min_length=2, max_length=80)
    args: Dict[str, Any] = Field(default_factory=dict)


@router.post("/trade-tool")
async def musafir_trade_tool_endpoint(
    payload: TradeToolRequest,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    """Executes Global Trade Intelligence Engine tools for Musafir Gemini Live audio or REST callers."""
    return await dispatch_musafir_trade_tool(
        payload.tool_name,
        payload.args,
        db=db,
        org_id=ctx.organisation.id,
    )


@router.post("/ask-documents")
def ask_your_documents(
    payload: AskDocumentsRequest,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    """
    Upgrade 5: Grounded 'Ask Your Documents' Q&A with explicit document + page citations.
    """
    from app.services.musafir_structured import retrieve_deep_document_context

    deep_ctx = retrieve_deep_document_context(db, ctx.organisation.id, payload.transaction_id)
    conv = MusafirConversation(
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        title=f"Ask Docs: {payload.question[:48]}",
        preferred_language=payload.preferred_language,
        context_transaction_id=payload.transaction_id,
    )
    db.add(conv)
    db.flush()
    reply = run_musafir_turn(
        db=db,
        ctx=ctx,
        conv=conv,
        user_text=f"[ASK DOCUMENTS] {payload.question}",
        input_mode="text",
        requested_lang=payload.preferred_language,
    )
    db.commit()
    return {
        "answer": reply.content,
        "language": reply.language,
        "citations": reply.citations or [],
        "matched_documents_count": len(deep_ctx.get("documents", [])),
        "provider_used": reply.provider_used,
    }


@router.get("/workspace-pulse")
def musafir_workspace_pulse(
    transaction_id: Optional[str] = None,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    """Returns real workspace document verification state, discrepancies, shipments, risks, and charts."""
    return build_workspace_pulse(db, ctx.organisation.id, transaction_id)


@router.get("/preferences")
def get_musafir_preferences(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    """Returns persisted output language preference across user sessions."""
    latest = (
        db.query(MusafirConversation)
        .filter(
            MusafirConversation.organisation_id == ctx.organisation.id,
            MusafirConversation.user_id == ctx.user.id,
        )
        .order_by(MusafirConversation.updated_at.desc())
        .first()
    )
    saved = (
        latest.preferred_language
        if latest and latest.preferred_language in ("auto", "en", "hi", "gu", "hinglish", "gujlish")
        else "auto"
    )
    return {
        "preferred_language": saved,
        "options": [
            {"code": "auto", "label": "Auto Detect"},
            {"code": "en", "label": "English"},
            {"code": "hi", "label": "हिंदी (Hindi)"},
            {"code": "gu", "label": "ગુજરાતી (Gujarati)"},
            {"code": "hinglish", "label": "Hinglish"},
            {"code": "gujlish", "label": "Gujlish"},
        ],
    }


@router.patch("/preferences")
def update_musafir_preferences(
    payload: PreferencesUpdate,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    """Updates output language preference without resetting active conversation or history."""
    rows = (
        db.query(MusafirConversation)
        .filter(
            MusafirConversation.organisation_id == ctx.organisation.id,
            MusafirConversation.user_id == ctx.user.id,
        )
        .order_by(MusafirConversation.updated_at.desc())
        .all()
    )
    if rows:
        rows[0].preferred_language = payload.preferred_language
        db.commit()
    else:
        conv = MusafirConversation(
            organisation_id=ctx.organisation.id,
            user_id=ctx.user.id,
            title="New MUSAFIR Session",
            preferred_language=payload.preferred_language,
        )
        db.add(conv)
        db.commit()
    return {"preferred_language": payload.preferred_language}


@router.get("/conversations")
def list_conversations(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(MusafirConversation)
        .filter(MusafirConversation.organisation_id == ctx.organisation.id, MusafirConversation.user_id == ctx.user.id)
        .order_by(MusafirConversation.updated_at.desc())
        .limit(20)
        .all()
    )
    return [
        {
            "id": c.id, "title": c.title, "preferred_language": c.preferred_language,
            "context_transaction_id": c.context_transaction_id, "updated_at": c.updated_at,
        }
        for c in rows
    ]


@router.post("/conversations", status_code=status.HTTP_201_CREATED)
def create_conversation(payload: ConversationCreate, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    conv = MusafirConversation(
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        title=payload.title or "New MUSAFIR Session",
        preferred_language=payload.preferred_language,
        context_transaction_id=payload.context_transaction_id,
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return {"id": conv.id, "title": conv.title, "preferred_language": conv.preferred_language}


@router.get("/conversations/{conv_id}/messages")
def get_messages(conv_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    conv = db.query(MusafirConversation).filter(
        MusafirConversation.id == conv_id,
        MusafirConversation.organisation_id == ctx.organisation.id,
        MusafirConversation.user_id == ctx.user.id,
    ).first()
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    msgs = (
        db.query(MusafirMessage)
        .filter(MusafirMessage.conversation_id == conv.id, MusafirMessage.organisation_id == ctx.organisation.id)
        .order_by(MusafirMessage.created_at.asc())
        .all()
    )
    return [
        {
            "id": m.id, "role": m.role, "language": m.language, "content": m.content,
            "input_mode": m.input_mode, "tool_calls_log": m.tool_calls_log or [],
            "citations": m.citations or [], "pending_approval_id": m.pending_approval_id,
            "provider_used": m.provider_used, "created_at": m.created_at,
        }
        for m in msgs
    ]


def _serialize_message(reply: MusafirMessage):
    return {
        "id": reply.id,
        "role": reply.role,
        "language": reply.language,
        "detected_language": getattr(reply, "detected_language", reply.language),
        "tts_language": getattr(reply, "tts_language", reply.language),
        "is_code_mixed": getattr(reply, "is_code_mixed", reply.language in ("hinglish", "gujlish", "mixed")),
        "explicit_switch": getattr(reply, "explicit_switch", None),
        "temporary_language_override": getattr(reply, "temporary_language_override", False),
        "content": reply.content,
        "tool_calls_log": reply.tool_calls_log or [],
        "citations": reply.citations or [],
        "pending_approval_id": reply.pending_approval_id,
        "provider_used": reply.provider_used,
        "expression": getattr(reply, "expression", "attentive"),
        "intelligence_panel": getattr(reply, "intelligence_panel", []),
        "verification_status": getattr(reply, "verification_status", "not checked"),
        "recommended_actions": getattr(reply, "recommended_actions", []),
        "uncertainty_note": getattr(reply, "uncertainty_note", ""),
        "is_demo": getattr(reply, "is_demo", False),
        "error_notice": getattr(reply, "error_notice", None),
        "created_at": reply.created_at.isoformat() if reply.created_at else None,
    }


@router.post("/chat")
def musafir_chat(payload: ChatTurnRequest, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    conv = None
    if payload.conversation_id:
        conv = db.query(MusafirConversation).filter(
            MusafirConversation.id == payload.conversation_id,
            MusafirConversation.organisation_id == ctx.organisation.id,
            MusafirConversation.user_id == ctx.user.id,
        ).first()
    if not conv:
        conv = MusafirConversation(
            organisation_id=ctx.organisation.id,
            user_id=ctx.user.id,
            preferred_language=payload.preferred_language,
            context_transaction_id=payload.context_transaction_id,
        )
        db.add(conv)
        db.flush()

    reply = run_musafir_turn(
        db=db,
        ctx=ctx,
        conv=conv,
        user_text=payload.message,
        input_mode=payload.input_mode,
        requested_lang=payload.preferred_language,
        voice_language=payload.voice_language,
    )
    tts_lang = getattr(reply, "tts_language", None) or reply.language
    return {
        "conversation_id": conv.id,
        "preferred_language": conv.preferred_language,
        "message": _serialize_message(reply),
        "speech_sentences": split_speech_sentences(reply.content, language=tts_lang),  # type: ignore[arg-type]
    }


@router.post("/tts")
def synthesize_voice(payload: TTSRequest, ctx: OrgContext = Depends(get_org_context)):
    """Synthesizes natural male baritone neural audio with phoneme viseme header; never leaks technical diagnostics."""
    res = synthesize_speech(payload.text, language=payload.language, speed=payload.speed)  # type: ignore[arg-type]
    if res.audio_bytes:
        headers = {"X-Audio-Duration-Ms": str(res.duration_ms)}
        if res.visemes:
            # Compact JSON visemes for non-WS fallback playback alignment (bounded header size <= 8KB)
            vis_json = json.dumps(res.visemes, separators=(",", ":"))
            if len(vis_json) <= 7500:
                headers["X-Visemes"] = vis_json
        return Response(content=res.audio_bytes, media_type=res.content_type, headers=headers)
    return {
        "voice_unavailable": True,
        "provider": res.provider,
        "user_message": res.user_notice or "I can still show you my answer here, while voice playback is temporarily unavailable.",
    }


@router.post("/stt")
async def transcribe_voice(
    file: UploadFile = File(...),
    language: Optional[str] = Form(default=None),
    ctx: OrgContext = Depends(get_org_context),
):
    """Transcribes microphone audio bytes cleanly via OpenAI Whisper or local faster-whisper."""
    audio_bytes = await file.read()
    return transcribe_audio_bytes(
        audio_bytes=audio_bytes,
        filename=file.filename or "speech.webm",
        content_type=file.content_type or "audio/webm",
        language=language,
    )


@router.websocket("/ws")
async def musafir_realtime_ws(websocket: WebSocket):
    """
    Authenticated full-duplex WebSocket pipeline for real-time MUSAFIR turns:
    1) Client authenticates via {"type":"auth","token":"...","org_id":"..."}
    2) Client sends {"type":"turn",...} or {"type":"interrupt"}
    3) Server emits state updates, turn_result, and sentence-level speech_chunk events,
       supporting immediate cancellation on barge-in.
    """
    await websocket.accept()
    ctx: Optional[OrgContext] = None
    active_task: Optional[asyncio.Task] = None

    try:
        while True:
            raw = await websocket.receive_text()
            msg = json.loads(raw)
            msg_type = msg.get("type")

            if msg_type == "auth":
                token = (msg.get("token") or "").strip()
                org_id = msg.get("org_id")
                db = SessionLocal()
                try:
                    ctx = resolve_org_context_from_token(db, token, org_id)
                except HTTPException as exc:
                    await websocket.send_json({"type": "error", "detail": exc.detail})
                    await websocket.close(code=4401)
                    return
                finally:
                    db.close()
                await websocket.send_json({"type": "ready", "status": get_voice_status()})
                continue

            if not ctx:
                await websocket.send_json({"type": "error", "detail": "Authenticate first with {type: 'auth', token}."})
                await websocket.close(code=4401)
                return

            if msg_type == "interrupt":
                if active_task and not active_task.done():
                    active_task.cancel()
                await websocket.send_json({"type": "state", "state": "interrupted"})
                continue

            if msg_type in {"turn", "audio_turn"}:
                if active_task and not active_task.done():
                    active_task.cancel()

                async def _process_turn(turn_payload: dict, is_audio: bool = False):
                    db = SessionLocal()
                    synth_tasks: list[asyncio.Task] = []
                    try:
                        await websocket.send_json({"type": "state", "state": "processing"})
                        conv_id = turn_payload.get("conversation_id")
                        pref_lang = turn_payload.get("preferred_language", "auto")
                        if pref_lang not in {"auto", "en", "hi", "gu", "hinglish", "gujlish", "mixed"}:
                            pref_lang = "auto"
                        voice_lang = turn_payload.get("voice_language", "auto")
                        if voice_lang not in {"auto", "en", "hi", "gu", "hinglish", "gujlish"}:
                            voice_lang = "auto"

                        if is_audio:
                            raw_b64 = turn_payload.get("audio_b64") or ""
                            try:
                                audio_bytes = base64.b64decode(raw_b64)
                            except Exception:
                                audio_bytes = b""
                            stt = await asyncio.to_thread(
                                transcribe_audio_bytes,
                                audio_bytes,
                                "speech.webm",
                                turn_payload.get("mime_type") or "audio/webm",
                                pref_lang,
                            )
                            if not stt.get("transcribed") or not stt.get("text"):
                                await websocket.send_json({
                                    "type": "stt_notice",
                                    "user_message": stt.get("user_message") or "I didn't catch that clearly. Could you say it again?",
                                })
                                return
                            text_in = stt["text"].strip()
                            await websocket.send_json({"type": "transcript", "text": text_in})
                        else:
                            text_in = (turn_payload.get("message") or "").strip()

                        if not text_in:
                            return

                        conv = None
                        if conv_id:
                            conv = db.query(MusafirConversation).filter(
                                MusafirConversation.id == conv_id,
                                MusafirConversation.organisation_id == ctx.organisation.id,
                                MusafirConversation.user_id == ctx.user.id,
                            ).first()
                        if not conv:
                            conv = MusafirConversation(
                                organisation_id=ctx.organisation.id,
                                user_id=ctx.user.id,
                                preferred_language=pref_lang,
                                context_transaction_id=turn_payload.get("context_transaction_id"),
                            )
                            db.add(conv)
                            db.flush()

                        turn_t0 = time.perf_counter()

                        async def _on_delta(partial_txt: str):
                            await websocket.send_json({"type": "partial_transcript", "text": partial_txt})

                        reply = await run_musafir_turn_async(
                            db=db,
                            ctx=ctx,
                            conv=conv,
                            user_text=text_in,
                            input_mode="voice" if (is_audio or turn_payload.get("input_mode") == "voice") else "text",
                            requested_lang=pref_lang,
                            voice_language=voice_lang,
                            on_delta_text=_on_delta,
                        )
                        tts_lang = getattr(reply, "tts_language", None) or reply.language
                        expr = getattr(reply, "expression", "attentive")
                        speech_speed = float(getattr(reply, "speech_speed", 1.0) or turn_payload.get("speed") or 1.0)
                        turn_ms = int((time.perf_counter() - turn_t0) * 1000)

                        await websocket.send_json({
                            "type": "turn_result",
                            "conversation_id": conv.id,
                            "preferred_language": conv.preferred_language,
                            "turn_ms": turn_ms,
                            "message": _serialize_message(reply),
                        })

                        if turn_payload.get("speak", True):
                            sentences = split_speech_sentences(reply.content, language=tts_lang)  # type: ignore[arg-type]
                            ack_text = getattr(reply, "ack_text", None)
                            if ack_text and sentences and not sentences[0].lower().startswith(ack_text[:12].lower()):
                                sentences = [ack_text, *sentences]
                            total = len(sentences)
                            if total > 0:
                                first_synth = await asyncio.to_thread(synthesize_speech, sentences[0], tts_lang, speech_speed)  # type: ignore[arg-type]
                                synth_tasks = [
                                    asyncio.create_task(asyncio.to_thread(synthesize_speech, s, tts_lang, speech_speed))  # type: ignore[arg-type]
                                    for s in sentences[1:]
                                ]
                                for idx in range(total):
                                    synth = first_synth if idx == 0 else await synth_tasks[idx - 1]
                                    await websocket.send_json({
                                        "type": "speech_chunk",
                                        "index": idx,
                                        "total": total,
                                        "text": sentences[idx],
                                        "expression": expr,
                                        "latency_ms": getattr(synth, "latency_ms", 0),
                                        "ttfa_ms": int((time.perf_counter() - turn_t0) * 1000) if idx == 0 else None,
                                        "duration_ms": getattr(synth, "duration_ms", 0),
                                        "visemes": getattr(synth, "visemes", []),
                                        "provider": synth.provider,
                                        "audio_b64": base64.b64encode(synth.audio_bytes).decode("ascii") if synth.audio_bytes else None,
                                        "content_type": synth.content_type,
                                        "voice_unavailable": synth.voice_unavailable,
                                        "user_notice": synth.user_notice,
                                    })
                    except asyncio.CancelledError:
                        for t in synth_tasks:
                            if not t.done():
                                t.cancel()
                        return
                    except Exception:
                        await websocket.send_json({
                            "type": "error",
                            "user_message": "I hit a temporary snag connecting to TradeCheck's assistant service. Please try again in a moment.",
                        })
                    finally:
                        db.close()

                active_task = asyncio.create_task(_process_turn(msg, is_audio=(msg_type == "audio_turn")))
    except WebSocketDisconnect:
        if active_task and not active_task.done():
            active_task.cancel()
