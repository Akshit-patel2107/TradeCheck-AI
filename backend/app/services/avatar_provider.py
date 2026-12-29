import logging
from typing import Any, Dict, List

import httpx

from app.core.config import get_settings

logger = logging.getLogger("tradecheck.avatar")
settings = get_settings()


def evaluate_digital_human_providers() -> Dict[str, Any]:
    """
    Production evaluation matrix & live readiness report across real-time digital human engines.
    Never claims external WebRTC video is connected without verified server credentials.
    """
    tavus_face = settings.TAVUS_FACE_ID or settings.TAVUS_REPLICA_ID
    tavus_pal = settings.TAVUS_PAL_ID or settings.TAVUS_PERSONA_ID
    simli_ready = bool(settings.SIMLI_API_KEY and settings.SIMLI_FACE_ID)
    heygen_ready = bool(settings.HEYGEN_API_KEY and settings.HEYGEN_AVATAR_ID)
    tavus_ready = bool(settings.TAVUS_API_KEY and (tavus_face or tavus_pal))

    stork_ready = settings.AVATAR_PROVIDER.lower().strip() == "stork_live"
    selected_provider = "local_phoneme_studio"
    if simli_ready:
        selected_provider = "simli_webrtc"
    elif heygen_ready:
        selected_provider = "heygen_streaming_v2"
    elif tavus_ready:
        selected_provider = "tavus_cvi"

    missing_recommended: List[str] = []
    if not settings.SIMLI_API_KEY:
        missing_recommended.append("SIMLI_API_KEY")
    if not settings.SIMLI_FACE_ID:
        missing_recommended.append("SIMLI_FACE_ID")

    return {
        "active_mode": selected_provider,
        "live_webrtc_ready": simli_ready or heygen_ready or tavus_ready,
        "stork_live_ready": stork_ready,
        "avatar_sdk": "stork_live" if stork_ready else selected_provider,
        "stork_default_avatar": settings.STORK_DEFAULT_AVATAR or "a",
        "recommended_production_engine": "simli_webrtc",
        "missing_credentials_for_webrtc": missing_recommended if not (simli_ready or heygen_ready or tavus_ready) else [],
        "honest_status_message": (
            f"Stork Live WebGL2 Digital Human ('{settings.STORK_DEFAULT_AVATAR}') paired with Google Gemini Live API is ready."
            if stork_ready
            else (
                f"Live WebRTC Digital Human ({selected_provider}) active."
                if (simli_ready or heygen_ready or tavus_ready)
                else "Running Phoneme-Synced Studio Mode (IPA 15-viseme + Web Audio clock)."
            )
        ),
        "providers": {
            "simli": {
                "configured": simli_ready,
                "architecture": "WebRTC PCM16 external audio stream -> neural face",
                "latency_ms": "~280-380ms",
                "multilingual_voice_compat": "Accepts our EN / Hinglish / Gujlish voice stream directly (preserves one vocal identity)",
                "cost_profile": "~$0.01/min (paid API tier required for production)",
                "required_env": ["SIMLI_API_KEY", "SIMLI_FACE_ID"],
            },
            "heygen": {
                "configured": heygen_ready,
                "architecture": "LiveKit WebRTC Streaming Avatar v2",
                "latency_ms": "~450-750ms",
                "multilingual_voice_compat": "Supports English/Hindi via ElevenLabs/LiveKit custom audio",
                "cost_profile": "Enterprise streaming credit subscription required",
                "required_env": ["HEYGEN_API_KEY", "HEYGEN_AVATAR_ID"],
            },
            "tavus": {
                "configured": tavus_ready,
                "architecture": "Daily WebRTC Phoenix-2 Conversational Video",
                "latency_ms": "~500-800ms",
                "multilingual_voice_compat": "Best for English turnkey CVI; higher cost & less custom Hinglish/Gujlish TTS control",
                "cost_profile": "Paid CVI replica plan required",
                "required_env": ["TAVUS_API_KEY", "TAVUS_PAL_ID", "TAVUS_FACE_ID"],
            },
        },
    }


def create_realtime_avatar_session() -> Dict[str, Any]:
    """
    Exchanges server-side credentials for a short-lived WebRTC session token (never leaks secrets).
    Returns honest unavailable status when commercial avatar credentials are not configured.
    """
    if settings.SIMLI_API_KEY and settings.SIMLI_FACE_ID:
        try:
            r = httpx.post(
                "https://api.simli.ai/startAudioToVideoSession",
                json={
                    "apiKey": settings.SIMLI_API_KEY,
                    "faceId": settings.SIMLI_FACE_ID,
                    "handleSilence": True,
                    "maxSessionLength": 1800,
                    "maxIdleTime": 300,
                    "syncAudio": True,
                },
                timeout=10.0,
            )
            if r.status_code == 200:
                data = r.json()
                return {
                    "connected": True,
                    "provider": "simli_webrtc",
                    "session_token": data.get("session_token"),
                    "ice_servers": data.get("ice_servers", []),
                }
            logger.warning("Simli session creation returned HTTP %s", r.status_code)
        except Exception as exc:
            logger.warning("Simli session error: %s", type(exc).__name__)

    if settings.HEYGEN_API_KEY and settings.HEYGEN_AVATAR_ID:
        try:
            r = httpx.post(
                "https://api.heygen.com/v1/streaming.create_token",
                headers={"x-api-key": settings.HEYGEN_API_KEY},
                timeout=10.0,
            )
            if r.status_code == 200:
                tok = (r.json().get("data") or {}).get("token")
                if tok:
                    return {
                        "connected": True,
                        "provider": "heygen_streaming_v2",
                        "session_token": tok,
                        "avatar_id": settings.HEYGEN_AVATAR_ID,
                    }
            logger.warning("HeyGen session creation returned HTTP %s", r.status_code)
        except Exception as exc:
            logger.warning("HeyGen session error: %s", type(exc).__name__)

    tavus_face = settings.TAVUS_FACE_ID or settings.TAVUS_REPLICA_ID
    tavus_pal = settings.TAVUS_PAL_ID or settings.TAVUS_PERSONA_ID
    if settings.TAVUS_API_KEY and (tavus_face or tavus_pal):
        try:
            payload: Dict[str, Any] = {"conversation_name": "MUSAFIR AI Session"}
            if settings.TAVUS_PAL_ID:
                payload["pal_id"] = settings.TAVUS_PAL_ID
            elif settings.TAVUS_PERSONA_ID:
                payload["persona_id"] = settings.TAVUS_PERSONA_ID
            if settings.TAVUS_FACE_ID:
                payload["face_id"] = settings.TAVUS_FACE_ID
            elif settings.TAVUS_REPLICA_ID:
                payload["replica_id"] = settings.TAVUS_REPLICA_ID
            r = httpx.post(
                "https://tavusapi.com/v2/conversations",
                headers={"x-api-key": settings.TAVUS_API_KEY},
                json=payload,
                timeout=10.0,
            )
            if r.status_code in (200, 201):
                data = r.json()
                return {
                    "connected": True,
                    "provider": "tavus_cvi",
                    "conversation_url": data.get("conversation_url"),
                    "conversation_id": data.get("conversation_id"),
                }
            logger.warning("Tavus conversation creation returned HTTP %s", r.status_code)
        except Exception as exc:
            logger.warning("Tavus session error: %s", type(exc).__name__)

    report = evaluate_digital_human_providers()
    return {
        "connected": False,
        "provider": "local_phoneme_studio",
        "missing_credentials": report["missing_credentials_for_webrtc"],
        "user_message": report["honest_status_message"],
    }
