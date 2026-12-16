from typing import Optional

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context
from app.models import MusafirConversation, MusafirMessage
from app.services.musafir_engine import run_musafir_turn

router = APIRouter(prefix="/musafir", tags=["MUSAFIR AI Companion"])
settings = get_settings()


class ConversationCreate(BaseModel):
    title: Optional[str] = "New MUSAFIR Session"
    preferred_language: str = Field(default="en", pattern="^(en|hi|gu)$")
    context_transaction_id: Optional[str] = None


class ChatTurnRequest(BaseModel):
    conversation_id: Optional[str] = None
    message: str = Field(min_length=1, max_length=4000)
    preferred_language: str = Field(default="en", pattern="^(en|hi|gu)$")
    input_mode: str = Field(default="text", pattern="^(text|voice)$")
    context_transaction_id: Optional[str] = None


class TTSRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    language: str = Field(default="en", pattern="^(en|hi|gu)$")


@router.get("/status")
def musafir_status(ctx: OrgContext = Depends(get_org_context)):
    if settings.ELEVENLABS_API_KEY and settings.ELEVENLABS_VOICE_ID:
        tts_provider = "elevenlabs"
    elif settings.OPENAI_API_KEY:
        tts_provider = "openai_tts_onyx"
    else:
        tts_provider = "browser_web_speech_fallback"

    stt_provider = "openai_whisper" if settings.OPENAI_API_KEY else "browser_speech_recognition_fallback"
    llm_provider = settings.AI_DEFAULT_PROVIDER if (settings.GEMINI_API_KEY or settings.OPENAI_API_KEY) else "deterministic_tools"

    return {
        "assistant": "MUSAFIR AI",
        "avatar_asset": "/assets/musafir-avatar.jpg",
        "supported_languages": ["en", "hi", "gu"],
        "llm_provider": llm_provider,
        "tts_provider": tts_provider,
        "stt_provider": stt_provider,
        "neural_voice_configured": tts_provider != "browser_web_speech_fallback",
    }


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
    )
    return {
        "conversation_id": conv.id,
        "message": {
            "id": reply.id, "role": reply.role, "language": reply.language,
            "content": reply.content, "tool_calls_log": reply.tool_calls_log or [],
            "citations": reply.citations or [], "pending_approval_id": reply.pending_approval_id,
            "provider_used": reply.provider_used, "created_at": reply.created_at,
        },
    }


@router.post("/tts")
def synthesize_voice(payload: TTSRequest, ctx: OrgContext = Depends(get_org_context)):
    """Stream natural baritone male neural TTS when configured, or return honest Web Speech profile fallback."""
    if settings.ELEVENLABS_API_KEY and settings.ELEVENLABS_VOICE_ID:
        try:
            r = httpx.post(
                f"https://api.elevenlabs.io/v1/text-to-speech/{settings.ELEVENLABS_VOICE_ID}",
                headers={"xi-api-key": settings.ELEVENLABS_API_KEY, "Accept": "audio/mpeg"},
                json={
                    "text": payload.text,
                    "model_id": "eleven_multilingual_v2",
                    "voice_settings": {"stability": 0.55, "similarity_boost": 0.78, "style": 0.15},
                },
                timeout=25.0,
            )
            if r.status_code == 200:
                return Response(content=r.content, media_type="audio/mpeg")
        except Exception:
            pass

    if settings.OPENAI_API_KEY:
        try:
            r = httpx.post(
                "https://api.openai.com/v1/audio/speech",
                headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                json={
                    "model": settings.OPENAI_TTS_MODEL,
                    "voice": settings.OPENAI_TTS_VOICE,
                    "input": payload.text,
                    "response_format": "mp3",
                },
                timeout=25.0,
            )
            if r.status_code == 200:
                return Response(content=r.content, media_type="audio/mpeg")
        except Exception:
            pass

    bcp47 = {"en": "en-IN", "hi": "hi-IN", "gu": "gu-IN"}[payload.language]
    return {
        "mode": "web_speech_fallback",
        "neural_tts_connected": False,
        "voice_profile": {"lang": bcp47, "pitch": 0.86, "rate": 0.95},
        "note": "ELEVENLABS_API_KEY or OPENAI_API_KEY is not configured; using calibrated browser male baritone voice fallback.",
    }


@router.post("/stt")
async def transcribe_voice(file: UploadFile = File(...), ctx: OrgContext = Depends(get_org_context)):
    """Transcribe speech via OpenAI Whisper when configured; otherwise report honest unconfigured adapter."""
    if not settings.OPENAI_API_KEY:
        return {
            "transcribed": False,
            "mode": "browser_speech_recognition_required",
            "detail": "OPENAI_API_KEY is not configured for server Whisper transcription; use browser Web Speech recognition or typed input.",
        }
    audio_bytes = await file.read()
    try:
        r = httpx.post(
            "https://api.openai.com/v1/audio/transcriptions",
            headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
            data={"model": "whisper-1"},
            files={"file": (file.filename or "audio.webm", audio_bytes, file.content_type or "audio/webm")},
            timeout=25.0,
        )
        if r.status_code == 200:
            return {"transcribed": True, "text": r.json().get("text", ""), "provider": "openai_whisper"}
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"STT upstream HTTP {r.status_code}")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"STT request error: {type(exc).__name__}")
