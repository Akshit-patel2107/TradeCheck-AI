import asyncio
import base64
import json
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.core.deps import OrgContext, get_org_context, resolve_org_context_from_token
from app.models import MusafirConversation, MusafirMessage
from app.services.musafir_engine import run_musafir_turn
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


@router.get("/status")
def musafir_status(ctx: OrgContext = Depends(get_org_context)):
    return get_voice_status()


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
        "content": reply.content,
        "tool_calls_log": reply.tool_calls_log or [],
        "citations": reply.citations or [],
        "pending_approval_id": reply.pending_approval_id,
        "provider_used": reply.provider_used,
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
    """Synthesizes natural male baritone neural audio; never leaks technical diagnostics or uses robotic SAPI voices."""
    res = synthesize_speech(payload.text, language=payload.language)  # type: ignore[arg-type]
    if res.audio_bytes:
        return Response(content=res.audio_bytes, media_type=res.content_type)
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

            if msg_type == "turn":
                if active_task and not active_task.done():
                    active_task.cancel()

                async def _process_turn(turn_payload: dict):
                    db = SessionLocal()
                    try:
                        await websocket.send_json({"type": "state", "state": "processing"})
                        conv_id = turn_payload.get("conversation_id")
                        pref_lang = turn_payload.get("preferred_language", "auto")
                        if pref_lang not in {"auto", "en", "hi", "gu", "hinglish", "gujlish", "mixed"}:
                            pref_lang = "auto"
                        voice_lang = turn_payload.get("voice_language", "auto")
                        if voice_lang not in {"auto", "en", "hi", "gu", "hinglish", "gujlish"}:
                            voice_lang = "auto"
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

                        reply = run_musafir_turn(
                            db=db,
                            ctx=ctx,
                            conv=conv,
                            user_text=text_in,
                            input_mode=turn_payload.get("input_mode", "voice"),
                            requested_lang=pref_lang,
                            voice_language=voice_lang,
                        )
                        tts_lang = getattr(reply, "tts_language", None) or reply.language

                        await websocket.send_json({
                            "type": "turn_result",
                            "conversation_id": conv.id,
                            "preferred_language": conv.preferred_language,
                            "message": _serialize_message(reply),
                        })

                        if turn_payload.get("speak", True):
                            sentences = split_speech_sentences(reply.content, language=tts_lang)  # type: ignore[arg-type]
                            total = len(sentences)
                            # Stream sentences sequentially on CPU so Sentence 0 renders uncontended (~1s)
                            # and plays immediately without ONNX thread-pool contention, halting on interrupt.
                            for idx, sentence in enumerate(sentences):
                                synth = await asyncio.to_thread(synthesize_speech, sentence, tts_lang)  # type: ignore[arg-type]
                                await websocket.send_json({
                                    "type": "speech_chunk",
                                    "index": idx,
                                    "total": total,
                                    "text": sentence,
                                    "provider": synth.provider,
                                    "audio_b64": base64.b64encode(synth.audio_bytes).decode("ascii") if synth.audio_bytes else None,
                                    "content_type": synth.content_type,
                                    "voice_unavailable": synth.voice_unavailable,
                                    "user_notice": synth.user_notice,
                                })
                    except asyncio.CancelledError:
                        return
                    finally:
                        db.close()

                active_task = asyncio.create_task(_process_turn(msg))
    except WebSocketDisconnect:
        if active_task and not active_task.done():
            active_task.cancel()
