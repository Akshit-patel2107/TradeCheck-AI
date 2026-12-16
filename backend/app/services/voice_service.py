import asyncio
import io
import logging
import os
import re
import threading
import time
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

import av
import edge_tts
import httpx
import numpy as np

from app.core.config import get_settings

logger = logging.getLogger("tradecheck.voice")
settings = get_settings()

LangCode = Literal["en", "hi", "gu", "hinglish", "gujlish", "mixed", "auto"]

# Centralized voice configuration — tested across multiple neural male baritones on this host
VOICE_CONFIG: Dict[str, Any] = {
    "persona": {
        "name": "MUSAFIR AI",
        "tone": "warm_mature_male_baritone",
        "speaking_style": "natural_colleague",
    },
    "elevenlabs": {
        "model_id": "eleven_multilingual_v2",
        "default_voice_settings": {
            "stability": 0.56,
            "similarity_boost": 0.80,
            "style": 0.16,
            "use_speaker_boost": True,
        },
        "supported_languages": ["en", "hi"],
    },
    "openai": {
        "model": settings.OPENAI_TTS_MODEL or "tts-1",
        "voice": settings.OPENAI_TTS_VOICE or "onyx",
        "supported_languages": ["en", "hi", "gu"],
    },
    "kokoro_local": {
        # Apache-2.0 local neural 82M-param synthesis (zero external network dependency / zero rate limits)
        # Benchmarked male voices: bm_george (warm mature baritone), am_michael (2.0s crisp baritone), hm_omega (Hindi male)
        "model_dir": str(Path(os.path.expanduser("~/.cache/kokoro"))),
        "voices": {
            "en": {"voice": "bm_daniel", "lang": "en-gb", "speed": 1.02},
            "hi": {"voice": "hm_omega", "lang": "hi", "speed": 0.98},
        },
    },
    "edge_neural": {
        "primary": {
            "en": {"voice": "en-IN-PrabhatNeural", "rate": "+0%", "pitch": "-3Hz"},
            "hi": {"voice": "hi-IN-MadhurNeural", "rate": "-2%", "pitch": "-2Hz"},
            "gu": {"voice": "gu-IN-NiranjanNeural", "rate": "-2%", "pitch": "-2Hz"},
            "hinglish": {"voice": "en-IN-PrabhatNeural", "rate": "+0%", "pitch": "-2Hz"},
            "gujlish": {"voice": "en-IN-PrabhatNeural", "rate": "-2%", "pitch": "-2Hz"},
        },
        "secondary": {
            "en": {"voice": "en-US-BrianMultilingualNeural", "rate": "+0%", "pitch": "-2Hz"},
            "hi": {"voice": "en-US-AndrewMultilingualNeural", "rate": "+0%", "pitch": "-2Hz"},
            "gu": {"voice": "en-IN-PrabhatNeural", "rate": "-2%", "pitch": "-2Hz"},
            "hinglish": {"voice": "en-US-AndrewMultilingualNeural", "rate": "+0%", "pitch": "-2Hz"},
            "gujlish": {"voice": "en-US-AndrewMultilingualNeural", "rate": "+0%", "pitch": "-2Hz"},
        },
    },
    "stt": {
        "local_model": "base",
        "compute_type": "float32",
        "prompts": {
            "en": "MUSAFIR, TradeCheck.",
            "hi": "नमस्ते, मुसाफ़िर।",
            "gu": "નમસ્તે, મુસાફિર.",
        },
    },
}

_WHISPER_LOCK = threading.Lock()
_WHISPER_MODEL: Any = None
_KOKORO_LOCK = threading.Lock()
_KOKORO_ENGINE: Any = None


def _get_whisper_model():
    global _WHISPER_MODEL
    if _WHISPER_MODEL is not None:
        return _WHISPER_MODEL
    with _WHISPER_LOCK:
        if _WHISPER_MODEL is None:
            from faster_whisper import WhisperModel

            try:
                _WHISPER_MODEL = WhisperModel(
                    VOICE_CONFIG["stt"]["local_model"],
                    device="cpu",
                    compute_type=VOICE_CONFIG["stt"]["compute_type"],
                    local_files_only=True,
                )
            except Exception:
                _WHISPER_MODEL = WhisperModel(
                    VOICE_CONFIG["stt"]["local_model"],
                    device="cpu",
                    compute_type=VOICE_CONFIG["stt"]["compute_type"],
                )
    return _WHISPER_MODEL


def _get_kokoro_engine():
    global _KOKORO_ENGINE
    if _KOKORO_ENGINE is not None:
        return _KOKORO_ENGINE
    with _KOKORO_LOCK:
        if _KOKORO_ENGINE is None:
            cache = Path(VOICE_CONFIG["kokoro_local"]["model_dir"])
            onnx_path = cache / "kokoro-v1.0.int8.onnx"
            voices_path = cache / "voices-v1.0.bin"
            if onnx_path.exists() and voices_path.exists():
                from kokoro_onnx import Kokoro

                _KOKORO_ENGINE = Kokoro(str(onnx_path), str(voices_path))
    return _KOKORO_ENGINE


@dataclass
class VoiceSynthesisResult:
    ok: bool
    provider: str
    content_type: str
    audio_bytes: Optional[bytes] = None
    voice_unavailable: bool = False
    user_notice: Optional[str] = None
    latency_ms: int = 0


def sanitize_for_speech(text: str, language: LangCode = "en") -> str:
    """
    Layer-5 speech sanitizer: prevents internal diagnostics, stack traces, JSON, raw env keys,
    markdown symbols, or robotic underscores from reaching voice synthesis.
    """
    if not text:
        return ""
    s = text.strip()

    leak_patterns = [
        r"(?i)traceback\s*\(most recent call last\).*",
        r"(?i)(GEMINI_API_KEY|OPENAI_API_KEY|ELEVENLABS_API_KEY|ELEVENLABS_VOICE_ID|SMTP_HOST|SMTP_USER|SMTP_PASSWORD|\.env|http\s*5\d\d|endpoint unavailable|stack trace|sql\s*error)",
    ]
    for pat in leak_patterns:
        if re.search(pat, s):
            logger.warning("Blocked technical diagnostic string from spoken audio output.")
            if language == "hi":
                return "माफ़ कीजिए, अभी कुछ दिक्कत आ रही है। कृपया एक पल बाद फिर कोशिश करें।"
            if language == "gu":
                return "માફ કરજો, અત્યારે થોડી તકલીફ આવી રહી છે. કૃપા કરીને થોડી વાર પછી ફરી પ્રયત્ન કરો."
            return "I'm having trouble processing that right now. Give me a quick moment and let's try again."

    s = re.sub(r"https?://\S+", "", s)
    s = re.sub(r"/app/[a-z0-9_/-]+", "", s)
    s = re.sub(r"[`*_#>~]", "", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
    s = re.sub(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", "", s, flags=re.IGNORECASE)

    s = re.sub(r"\bUSD\s*([0-9,]+(?:\.[0-9]+)?)", r"\1 US dollars", s)
    s = re.sub(r"\bINR\s*([0-9,]+(?:\.[0-9]+)?)", r"\1 rupees", s)
    s = re.sub(r"\bEUR\s*([0-9,]+(?:\.[0-9]+)?)", r"\1 euros", s)
    s = re.sub(r"\beBRC\b", "e B R C", s)
    if language in {"en", "hinglish", "gujlish", "auto", "mixed"}:
        s = re.sub(r"\bMUSAFIR\b|\bMusafir\b", "Musaafir", s)
    s = s.replace("->", " to ").replace("_", " ")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def split_speech_sentences(text: str, language: LangCode = "en", max_chars: int = 165) -> List[str]:
    """
    Splits responses at crisp sentence boundaries (~165 chars) so the opening sentence starts playing
    in under ~1s while subsequent sentences pre-render in parallel cleanly.
    """
    cleaned = sanitize_for_speech(text, language=language)
    if not cleaned:
        return []
    raw_parts = re.split(r"(?<=[.!?।])\s+", cleaned)
    if language == "gu":
        # Consolidate Gujarati for cloud edge_tts to minimize WS handshakes
        max_chars = 440
    chunks: List[str] = []
    buf = ""
    for part in raw_parts:
        part = part.strip()
        if not part:
            continue
        if len(buf) + len(part) + 1 <= max_chars:
            buf = f"{buf} {part}".strip() if buf else part
        else:
            if buf:
                chunks.append(buf)
            buf = part[:max_chars] if len(part) > max_chars else part
    if buf:
        chunks.append(buf)
    return chunks


def get_voice_status() -> Dict[str, Any]:
    el_ready = bool(settings.ELEVENLABS_API_KEY and settings.ELEVENLABS_VOICE_ID)
    oai_ready = bool(settings.OPENAI_API_KEY)
    gemini_ready = bool(settings.GEMINI_API_KEY)
    cache = Path(VOICE_CONFIG["kokoro_local"]["model_dir"])
    kokoro_ready = (cache / "kokoro-v1.0.int8.onnx").exists() and (cache / "voices-v1.0.bin").exists()

    if el_ready:
        active_tts = "elevenlabs_neural"
    elif oai_ready:
        active_tts = "openai_onyx_neural"
    elif kokoro_ready:
        active_tts = "kokoro_local_baritone"
    else:
        active_tts = "edge_neural_baritone"

    active_stt = "openai_whisper" if oai_ready else "local_faster_whisper"
    active_llm = (
        settings.AI_DEFAULT_PROVIDER
        if (settings.AI_DEFAULT_PROVIDER == "gemini" and gemini_ready)
        or (settings.AI_DEFAULT_PROVIDER == "openai" and oai_ready)
        or gemini_ready
        or oai_ready
        else "local_trade_intelligence"
    )

    return {
        "assistant": "MUSAFIR AI",
        "avatar_asset": "/assets/musafir-avatar.jpg",
        "rig_mode": "photoreal_landmark_canvas",
        "supported_languages": ["auto", "en", "hi", "gu", "hinglish", "gujlish", "mixed"],
        "llm_provider": active_llm,
        "tts_provider": active_tts,
        "stt_provider": active_stt,
        "neural_voice_configured": True,
        "streaming_transport": "websocket_parallel_sentence_pipeline",
        "voice_persona": VOICE_CONFIG["persona"],
        "providers": {
            "elevenlabs_configured": el_ready,
            "openai_configured": oai_ready,
            "gemini_configured": gemini_ready,
            "kokoro_local_ready": kokoro_ready,
            "local_whisper_ready": True,
            "realtime_s2s_note": (
                "Gemini Live API & OpenAI Realtime API activate automatically once GEMINI_API_KEY / OPENAI_API_KEY are configured."
                if not (gemini_ready or oai_ready)
                else "Cloud AI credentials active."
            ),
        },
    }


def _synthesize_kokoro(text: str, language: LangCode) -> Optional[bytes]:
    cfg = VOICE_CONFIG["kokoro_local"]["voices"].get(language)
    if not cfg:
        return None
    try:
        engine = _get_kokoro_engine()
        if engine is None:
            return None
        samples, sr = engine.create(text, voice=cfg["voice"], speed=cfg["speed"], lang=cfg["lang"])
        if samples is None or len(samples) == 0:
            return None
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            pcm16 = (np.clip(samples, -1.0, 1.0) * 32767).astype(np.int16)
            wf.writeframes(pcm16.tobytes())
        return buf.getvalue()
    except Exception as exc:
        logger.warning("Kokoro synthesis warning: %s", type(exc).__name__)
        return None


async def _run_edge_tts(text: str, voice_cfg: Dict[str, str]) -> Optional[bytes]:
    comm = edge_tts.Communicate(
        text,
        voice_cfg["voice"],
        rate=voice_cfg.get("rate", "+0%"),
        pitch=voice_cfg.get("pitch", "-2Hz"),
    )
    buf = bytearray()
    async for chunk in comm.stream():
        if chunk.get("type") == "audio":
            buf.extend(chunk["data"])
    return bytes(buf) if len(buf) > 128 else None


def _synthesize_edge_sync(text: str, language: LangCode) -> Optional[tuple[bytes, str]]:
    primary = VOICE_CONFIG["edge_neural"]["primary"].get(language, VOICE_CONFIG["edge_neural"]["primary"]["en"])
    secondary = VOICE_CONFIG["edge_neural"]["secondary"].get(language, VOICE_CONFIG["edge_neural"]["secondary"]["en"])

    for cfg in (primary, secondary):
        try:
            loop = asyncio.new_event_loop()
            try:
                audio = loop.run_until_complete(asyncio.wait_for(_run_edge_tts(text, cfg), timeout=14.0))
            finally:
                loop.close()
            if audio:
                return audio, cfg["voice"]
        except Exception as exc:
            logger.warning("Cloud neural voice %s skipped cleanly: %s", cfg["voice"], type(exc).__name__)
    return None


def synthesize_speech(text: str, language: LangCode = "en") -> VoiceSynthesisResult:
    """
    Synthesizes real neural mature male baritone audio cleanly:
    1) ElevenLabs (if configured)
    2) OpenAI Onyx (if configured)
    3) Kokoro-ONNX Local Baritone (`bm_george` EN / `hm_omega` HI — offline, zero timeout, Apache-2.0)
    4) Edge Neural (`gu-IN-NiranjanNeural` for Gujarati or backup)
    """
    t0 = time.perf_counter()
    spoken_text = sanitize_for_speech(text, language=language)[:2200]
    if not spoken_text:
        return VoiceSynthesisResult(ok=False, provider="none", content_type="application/json")

    if settings.ELEVENLABS_API_KEY and settings.ELEVENLABS_VOICE_ID and (
        language in VOICE_CONFIG["elevenlabs"]["supported_languages"]
    ):
        try:
            r = httpx.post(
                f"https://api.elevenlabs.io/v1/text-to-speech/{settings.ELEVENLABS_VOICE_ID}/stream",
                headers={"xi-api-key": settings.ELEVENLABS_API_KEY, "Accept": "audio/mpeg"},
                json={
                    "text": spoken_text,
                    "model_id": VOICE_CONFIG["elevenlabs"]["model_id"],
                    "voice_settings": VOICE_CONFIG["elevenlabs"]["default_voice_settings"],
                },
                timeout=20.0,
            )
            if r.status_code == 200 and r.content:
                return VoiceSynthesisResult(
                    ok=True,
                    provider="elevenlabs",
                    content_type="audio/mpeg",
                    audio_bytes=r.content,
                    latency_ms=int((time.perf_counter() - t0) * 1000),
                )
        except Exception as exc:
            logger.warning("ElevenLabs error: %s", type(exc).__name__)

    if settings.OPENAI_API_KEY:
        try:
            r = httpx.post(
                "https://api.openai.com/v1/audio/speech",
                headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                json={
                    "model": VOICE_CONFIG["openai"]["model"],
                    "voice": VOICE_CONFIG["openai"]["voice"],
                    "input": spoken_text,
                    "response_format": "mp3",
                },
                timeout=20.0,
            )
            if r.status_code == 200 and r.content:
                return VoiceSynthesisResult(
                    ok=True,
                    provider=f"openai_{VOICE_CONFIG['openai']['voice']}",
                    content_type="audio/mpeg",
                    audio_bytes=r.content,
                    latency_ms=int((time.perf_counter() - t0) * 1000),
                )
        except Exception as exc:
            logger.warning("OpenAI TTS error: %s", type(exc).__name__)

    # Hinglish & Gujlish prefer Indian-accent neural voice for natural mixed pronunciation, falling back locally if offline
    if language in {"hinglish", "gujlish", "mixed"}:
        edge_mixed = _synthesize_edge_sync(spoken_text, language)
        if edge_mixed:
            audio_bytes, voice_id = edge_mixed
            return VoiceSynthesisResult(
                ok=True,
                provider=f"edge_neural:{voice_id}",
                content_type="audio/mpeg",
                audio_bytes=audio_bytes,
                latency_ms=int((time.perf_counter() - t0) * 1000),
            )
        wav_bytes = _synthesize_kokoro(spoken_text, "en")
        if wav_bytes:
            return VoiceSynthesisResult(
                ok=True,
                provider="kokoro_local:bm_daniel",
                content_type="audio/wav",
                audio_bytes=wav_bytes,
                latency_ms=int((time.perf_counter() - t0) * 1000),
            )

    # Local offline neural voice (English & Hindi: zero network latency spikes, consistent baritone)
    kokoro_key: LangCode = "en" if language == "auto" else language
    if kokoro_key in VOICE_CONFIG["kokoro_local"]["voices"]:
        wav_bytes = _synthesize_kokoro(spoken_text, kokoro_key)
        if wav_bytes:
            v_id = VOICE_CONFIG["kokoro_local"]["voices"][kokoro_key]["voice"]
            return VoiceSynthesisResult(
                ok=True,
                provider=f"kokoro_local:{v_id}",
                content_type="audio/wav",
                audio_bytes=wav_bytes,
                latency_ms=int((time.perf_counter() - t0) * 1000),
            )

    edge_res = _synthesize_edge_sync(spoken_text, language)
    if edge_res:
        audio_bytes, voice_id = edge_res
        return VoiceSynthesisResult(
            ok=True,
            provider=f"edge_neural:{voice_id}",
            content_type="audio/mpeg",
            audio_bytes=audio_bytes,
            latency_ms=int((time.perf_counter() - t0) * 1000),
        )

    return VoiceSynthesisResult(
        ok=False,
        provider="unavailable",
        content_type="application/json",
        voice_unavailable=True,
        user_notice="I can still show you my answer here, while voice playback is temporarily unavailable.",
        latency_ms=int((time.perf_counter() - t0) * 1000),
    )


def _decode_audio_to_16k_mono(audio_bytes: bytes) -> np.ndarray:
    resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks: List[np.ndarray] = []
    with av.open(io.BytesIO(audio_bytes), mode="r") as container:
        if not container.streams.audio:
            return np.zeros(0, dtype=np.float32)
        for frame in container.decode(audio=0):
            for r in resampler.resample(frame):
                chunks.append(r.to_ndarray().reshape(-1))
    for r in resampler.resample(None):
        chunks.append(r.to_ndarray().reshape(-1))
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks).astype(np.float32) / 32768.0


def transcribe_audio_bytes(
    audio_bytes: bytes,
    filename: str = "speech.webm",
    content_type: str = "audio/webm",
    language: Optional[str] = None,
) -> Dict[str, Any]:
    if not audio_bytes or len(audio_bytes) < 256:
        return {
            "transcribed": False,
            "user_message": "I didn't catch that clearly. Could you say it again?",
        }

    if settings.OPENAI_API_KEY:
        try:
            data = {"model": "whisper-1"}
            if language in {"en", "hi", "gu"}:
                data["language"] = language
            r = httpx.post(
                "https://api.openai.com/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                data=data,
                files={"file": (filename or "speech.webm", audio_bytes, content_type or "audio/webm")},
                timeout=22.0,
            )
            if r.status_code == 200:
                text = (r.json().get("text") or "").strip()
                if text:
                    return {"transcribed": True, "text": text, "provider": "openai_whisper"}
                return {
                    "transcribed": False,
                    "user_message": "I couldn't hear any speech in that clip. Please speak a bit closer and try again.",
                }
        except Exception as exc:
            logger.warning("OpenAI STT request error: %s", type(exc).__name__)

    try:
        pcm = _decode_audio_to_16k_mono(audio_bytes)
        if pcm.size < 2400:
            return {
                "transcribed": False,
                "user_message": "That sounded too brief. Try holding or speaking a full phrase.",
            }
        rms = float(np.sqrt(np.mean(pcm * pcm)))
        if rms < 0.006:
            return {
                "transcribed": False,
                "user_message": "It sounded very quiet. Check your microphone and say that again, or type below.",
            }

        model = _get_whisper_model()
        # In Auto, Hinglish, or Gujlish mode allow Whisper auto-detection rather than forcing one script
        lang_hint = language if language in {"en", "hi", "gu"} else None
        segments, info = model.transcribe(
            pcm,
            language=lang_hint,
            beam_size=1,
            vad_filter=True,
        )
        valid_texts: List[str] = []
        for seg in segments:
            # Drop low-confidence silence hallucinations cleanly
            if getattr(seg, "no_speech_prob", 0.0) > 0.65:
                continue
            txt = (seg.text or "").strip()
            if txt:
                valid_texts.append(txt)

        text = " ".join(valid_texts).strip()
        if not text:
            return {
                "transcribed": False,
                "user_message": "I didn't catch clear speech there. Could you say it again?",
            }
        return {
            "transcribed": True,
            "text": text,
            "detected_language": getattr(info, "language", lang_hint or "en"),
            "provider": "local_faster_whisper",
        }
    except Exception as exc:
        logger.exception("Local STT decoding/transcription failure: %s", type(exc).__name__)
        return {
            "transcribed": False,
            "user_message": "I had trouble reading audio from your microphone. Try again or type your message below.",
        }
