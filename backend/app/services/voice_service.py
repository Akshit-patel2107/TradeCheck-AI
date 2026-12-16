import logging
import os
import re
import time
from dataclasses import dataclass
from typing import Any, Dict, List, Literal, Optional

import httpx

from app.core.config import get_settings

logger = logging.getLogger("tradecheck.voice")
settings = get_settings()

LangCode = Literal["en", "hi", "gu"]

# Centralized voice configuration — edit here without changing client or engine logic
VOICE_CONFIG: Dict[str, Any] = {
    "persona": {
        "name": "MUSAFIR AI",
        "tone": "warm_mature_male_baritone",
        "speaking_style": "calm_analytical_clear",
    },
    "elevenlabs": {
        "model_id": "eleven_multilingual_v2",
        "default_voice_settings": {
            "stability": 0.58,
            "similarity_boost": 0.80,
            "style": 0.14,
            "use_speaker_boost": True,
        },
        # eleven_multilingual_v2 supports EN & HI natively; Gujarati relies on phonetic script fallback or flash v2.5 when configured
        "supported_languages": ["en", "hi"],
        "commercial_license": "Requires paid ElevenLabs Starter+ / Commercial API plan",
    },
    "openai": {
        "model": settings.OPENAI_TTS_MODEL or "tts-1",
        "voice": settings.OPENAI_TTS_VOICE or "onyx",
        "supported_languages": ["en", "hi", "gu"],
        "commercial_license": "Commercial API usage permitted under OpenAI Business/API terms",
    },
    "web_speech_fallback": {
        "profiles": {
            "en": {"lang": "en-IN", "pitch": 0.86, "rate": 0.96, "preferred_names": ["Rishi", "Prabhat", "Ravi", "Daniel", "David", "Google UK English Male"]},
            "hi": {"lang": "hi-IN", "pitch": 0.86, "rate": 0.94, "preferred_names": ["Madhur", "Prabhat", "Hemant", "Google हिन्दी"]},
            "gu": {"lang": "gu-IN", "pitch": 0.88, "rate": 0.94, "preferred_names": ["Niranjan", "Google ગુજરાતી"]},
        },
        "commercial_license": "OS/browser client-side speech synthesizer (zero server cost; quality varies by host OS voice packs)",
    },
}


@dataclass
class VoiceSynthesisResult:
    ok: bool
    provider: str
    content_type: str
    audio_bytes: Optional[bytes] = None
    fallback_profile: Optional[Dict[str, Any]] = None
    latency_ms: int = 0
    note: Optional[str] = None


def split_speech_sentences(text: str, max_chars: int = 260) -> List[str]:
    """Splits long answers cleanly at sentence boundaries for low-latency incremental playback."""
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    if not cleaned:
        return []
    raw_parts = re.split(r"(?<=[.!?।])\s+", cleaned)
    chunks: List[str] = []
    buf = ""
    for part in raw_parts:
        if not part:
            continue
        if len(buf) + len(part) + 1 <= max_chars:
            buf = f"{buf} {part}".strip() if buf else part
        else:
            if buf:
                chunks.append(buf)
            if len(part) <= max_chars:
                buf = part
            else:
                # Split oversized sentence at commas cleanly
                sub_parts = re.split(r"(?<=[,;:])\s+", part)
                cur = ""
                for sp in sub_parts:
                    if len(cur) + len(sp) + 1 <= max_chars:
                        cur = f"{cur} {sp}".strip() if cur else sp
                    else:
                        if cur:
                            chunks.append(cur)
                        cur = sp[:max_chars]
                buf = cur
    if buf:
        chunks.append(buf)
    return chunks


def get_voice_status() -> Dict[str, Any]:
    el_ready = bool(settings.ELEVENLABS_API_KEY and settings.ELEVENLABS_VOICE_ID)
    oai_ready = bool(settings.OPENAI_API_KEY)
    gemini_ready = bool(settings.GEMINI_API_KEY)

    if el_ready:
        active_tts = "elevenlabs"
    elif oai_ready:
        active_tts = "openai_tts_onyx"
    else:
        active_tts = "browser_web_speech_fallback"

    active_stt = "openai_whisper" if oai_ready else "browser_speech_recognition_fallback"
    active_llm = (
        settings.AI_DEFAULT_PROVIDER
        if (settings.AI_DEFAULT_PROVIDER == "gemini" and gemini_ready)
        or (settings.AI_DEFAULT_PROVIDER == "openai" and oai_ready)
        or gemini_ready
        or oai_ready
        else "deterministic_tools"
    )

    return {
        "assistant": "MUSAFIR AI",
        "avatar_asset": "/assets/musafir-avatar.jpg",
        "rig_mode": "photoreal_landmark_canvas",
        "supported_languages": ["en", "hi", "gu"],
        "llm_provider": active_llm,
        "tts_provider": active_tts,
        "stt_provider": active_stt,
        "neural_voice_configured": active_tts != "browser_web_speech_fallback",
        "streaming_transport": "websocket_sentence_pipeline",
        "voice_persona": VOICE_CONFIG["persona"],
        "providers": {
            "elevenlabs_configured": el_ready,
            "openai_configured": oai_ready,
            "gemini_configured": gemini_ready,
            "optional_video_avatar_configured": bool(os.getenv("DID_API_KEY") or os.getenv("HEYGEN_API_KEY")),
        },
    }


def synthesize_speech(text: str, language: LangCode = "en") -> VoiceSynthesisResult:
    """Synthesizes natural male baritone audio using ElevenLabs -> OpenAI Onyx -> honest Web Speech fallback."""
    t0 = time.perf_counter()
    clean_text = (text or "").strip()[:2400]
    if not clean_text:
        return VoiceSynthesisResult(ok=False, provider="none", content_type="application/json", note="Empty text.")

    # 1. Try ElevenLabs when configured and language fits verified model capabilities
    if settings.ELEVENLABS_API_KEY and settings.ELEVENLABS_VOICE_ID and (
        language in VOICE_CONFIG["elevenlabs"]["supported_languages"]
    ):
        try:
            r = httpx.post(
                f"https://api.elevenlabs.io/v1/text-to-speech/{settings.ELEVENLABS_VOICE_ID}/stream",
                headers={"xi-api-key": settings.ELEVENLABS_API_KEY, "Accept": "audio/mpeg"},
                json={
                    "text": clean_text,
                    "model_id": VOICE_CONFIG["elevenlabs"]["model_id"],
                    "voice_settings": VOICE_CONFIG["elevenlabs"]["default_voice_settings"],
                },
                timeout=25.0,
            )
            if r.status_code == 200 and r.content:
                return VoiceSynthesisResult(
                    ok=True,
                    provider="elevenlabs",
                    content_type="audio/mpeg",
                    audio_bytes=r.content,
                    latency_ms=int((time.perf_counter() - t0) * 1000),
                )
            logger.warning("ElevenLabs returned HTTP %s", r.status_code)
        except Exception as exc:
            logger.warning("ElevenLabs synthesis error: %s", type(exc).__name__)

    # 2. Try OpenAI neural TTS (onyx warm baritone)
    if settings.OPENAI_API_KEY:
        try:
            r = httpx.post(
                "https://api.openai.com/v1/audio/speech",
                headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                json={
                    "model": VOICE_CONFIG["openai"]["model"],
                    "voice": VOICE_CONFIG["openai"]["voice"],
                    "input": clean_text,
                    "response_format": "mp3",
                },
                timeout=25.0,
            )
            if r.status_code == 200 and r.content:
                return VoiceSynthesisResult(
                    ok=True,
                    provider=f"openai_{VOICE_CONFIG['openai']['voice']}",
                    content_type="audio/mpeg",
                    audio_bytes=r.content,
                    latency_ms=int((time.perf_counter() - t0) * 1000),
                )
            logger.warning("OpenAI TTS returned HTTP %s", r.status_code)
        except Exception as exc:
            logger.warning("OpenAI TTS error: %s", type(exc).__name__)

    # 3. Honest calibrated browser fallback profile
    profile = VOICE_CONFIG["web_speech_fallback"]["profiles"].get(language, VOICE_CONFIG["web_speech_fallback"]["profiles"]["en"])
    return VoiceSynthesisResult(
        ok=True,
        provider="web_speech_fallback",
        content_type="application/json",
        fallback_profile=profile,
        latency_ms=int((time.perf_counter() - t0) * 1000),
        note=(
            "ELEVENLABS_API_KEY or OPENAI_API_KEY is not configured; returning calibrated baritone Web Speech profile "
            "for synchronized browser synthesis and phoneme-boundary lip-sync."
        ),
    )
