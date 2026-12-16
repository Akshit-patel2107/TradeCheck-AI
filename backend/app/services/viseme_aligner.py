import io
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

import av
import numpy as np

logger = logging.getLogger("tradecheck.viseme")

# 15 OpenXR-compatible phonetic visemes with calibrated facial blendshapes
VISEME_SHAPES: Dict[str, Dict[str, float]] = {
    "sil": {"jaw": 0.00, "close": 1.00, "funnel": 0.00, "pucker": 0.00, "stretch": 0.00},
    "PP":  {"jaw": 0.00, "close": 1.00, "funnel": 0.00, "pucker": 0.14, "stretch": 0.00},
    "FF":  {"jaw": 0.08, "close": 0.70, "funnel": 0.08, "pucker": 0.00, "stretch": 0.18},
    "TH":  {"jaw": 0.16, "close": 0.34, "funnel": 0.00, "pucker": 0.00, "stretch": 0.28},
    "DD":  {"jaw": 0.24, "close": 0.14, "funnel": 0.00, "pucker": 0.00, "stretch": 0.22},
    "kk":  {"jaw": 0.32, "close": 0.08, "funnel": 0.00, "pucker": 0.00, "stretch": 0.12},
    "CH":  {"jaw": 0.28, "close": 0.08, "funnel": 0.56, "pucker": 0.26, "stretch": 0.00},
    "SS":  {"jaw": 0.16, "close": 0.26, "funnel": 0.00, "pucker": 0.00, "stretch": 0.48},
    "nn":  {"jaw": 0.25, "close": 0.16, "funnel": 0.00, "pucker": 0.00, "stretch": 0.22},
    "RR":  {"jaw": 0.28, "close": 0.10, "funnel": 0.40, "pucker": 0.32, "stretch": 0.00},
    "aa":  {"jaw": 0.80, "close": 0.00, "funnel": 0.05, "pucker": 0.00, "stretch": 0.14},
    "E":   {"jaw": 0.50, "close": 0.00, "funnel": 0.00, "pucker": 0.00, "stretch": 0.56},
    "ih":  {"jaw": 0.30, "close": 0.00, "funnel": 0.00, "pucker": 0.00, "stretch": 0.72},
    "oh":  {"jaw": 0.64, "close": 0.00, "funnel": 0.78, "pucker": 0.45, "stretch": -0.22},
    "ou":  {"jaw": 0.34, "close": 0.00, "funnel": 0.50, "pucker": 0.88, "stretch": -0.38},
}

# Intrinsic weight factors for relative durations across phoneme categories
_VISEME_WEIGHTS: Dict[str, float] = {
    "sil": 1.6,
    "PP": 0.75,
    "FF": 0.90,
    "TH": 0.85,
    "DD": 0.72,
    "kk": 0.75,
    "CH": 1.00,
    "SS": 1.05,
    "nn": 0.85,
    "RR": 0.90,
    "aa": 1.65,
    "E": 1.40,
    "ih": 1.30,
    "oh": 1.55,
    "ou": 1.45,
}

# Exact IPA (EN / HI / GU) -> 15-viseme mapping (handles digraphs first)
_IPA_DIGRAPHS: Tuple[Tuple[str, str], ...] = (
    ("tʃ", "CH"), ("dʒ", "CH"), ("tɕ", "CH"), ("dʑ", "CH"),
    ("eɪ", "E"), ("aɪ", "aa"), ("aʊ", "aa"), ("oʊ", "oh"), ("əʊ", "oh"),
    ("ɔɪ", "oh"), ("ɪə", "ih"), ("eə", "E"), ("ʊə", "ou"), ("cʰ", "CH"),
)

_IPA_SINGLE: Dict[str, str] = {
    # Bilabials
    "m": "PP", "b": "PP", "p": "PP", "ɓ": "PP",
    # Labiodentals
    "f": "FF", "v": "FF", "ʋ": "FF",
    # Dental / alveolar / retroflex
    "θ": "TH", "ð": "TH",
    "t": "DD", "d": "DD", "ʈ": "DD", "ɖ": "DD", "ɾ": "RR", "r": "RR", "ɹ": "RR", "ɽ": "RR",
    # Velar / glottal
    "k": "kk", "ɡ": "kk", "g": "kk", "ŋ": "kk", "x": "kk", "h": "kk", "ɦ": "kk", "ʔ": "kk",
    # Postalveolar / palatal
    "ʃ": "CH", "ʒ": "CH", "c": "CH", "ɟ": "CH", "j": "ih", "ɕ": "CH",
    # Sibilants
    "s": "SS", "z": "SS", "ʂ": "SS",
    # Nasals / laterals
    "n": "nn", "ɳ": "nn", "ɲ": "nn", "l": "nn", "ɭ": "nn",
    # Vowels
    "a": "aa", "ɑ": "aa", "æ": "aa", "ʌ": "aa", "ɐ": "aa", "ə": "aa", "ɜ": "aa",
    "e": "E", "ɛ": "E",
    "i": "ih", "ɪ": "ih", "ɨ": "ih",
    "o": "oh", "ɔ": "oh", "ɒ": "oh",
    "u": "ou", "ʊ": "ou", "w": "ou",
}

_GRAPHEME_MAP: Dict[str, str] = {
    "m": "PP", "b": "PP", "p": "PP",
    "f": "FF", "v": "FF", "w": "ou",
    "t": "DD", "d": "DD", "k": "kk", "g": "kk", "q": "kk", "c": "SS",
    "s": "SS", "z": "SS", "n": "nn", "l": "nn", "r": "RR", "j": "CH",
    "a": "aa", "e": "E", "i": "ih", "y": "ih", "o": "oh", "u": "ou",
    "h": "kk", "x": "SS",
}


def decode_audio_envelope(audio_bytes: bytes, frame_ms: int = 10) -> Tuple[int, np.ndarray]:
    """
    Decodes WAV/MP3 bytes into (total_duration_ms, normalized_10ms_rms_array).
    """
    if not audio_bytes:
        return 0, np.zeros(0, dtype=np.float32)
    try:
        resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        chunks: List[np.ndarray] = []
        with av.open(io.BytesIO(audio_bytes), mode="r") as container:
            if not container.streams.audio:
                return 0, np.zeros(0, dtype=np.float32)
            for frame in container.decode(audio=0):
                for resampled in resampler.resample(frame):
                    chunks.append(resampled.to_ndarray().reshape(-1))
        for resampled in resampler.resample(None):
            chunks.append(resampled.to_ndarray().reshape(-1))
        if not chunks:
            return 0, np.zeros(0, dtype=np.float32)
        pcm = np.concatenate(chunks).astype(np.float32) / 32768.0
        duration_ms = max(1, int(round(len(pcm) * 1000.0 / 16000.0)))
        hop = max(1, int(16000 * frame_ms / 1000))
        pad = (-len(pcm)) % hop
        if pad:
            pcm = np.pad(pcm, (0, pad))
        frames = pcm.reshape(-1, hop)
        rms = np.sqrt(np.mean(frames * frames, axis=1))
        peak = float(rms.max()) if rms.size else 1.0
        if peak > 1e-6:
            rms = rms / peak
        return duration_ms, rms.astype(np.float32)
    except Exception as exc:
        logger.debug("Envelope decode fallback (%s)", type(exc).__name__)
        return 0, np.zeros(0, dtype=np.float32)


def text_to_ipa(text: str, language: str = "en", kokoro_engine: Any = None) -> str:
    lang_map = {"en": "en-gb", "hinglish": "en-gb", "gujlish": "en-gb", "mixed": "en-gb", "auto": "en-gb", "hi": "hi", "gu": "gu"}
    ph_lang = lang_map.get(language, "en-gb")
    if kokoro_engine is not None and hasattr(kokoro_engine, "tokenizer"):
        try:
            ipa = kokoro_engine.tokenizer.phonemize(text, lang=ph_lang)
            if ipa:
                return ipa
        except Exception:
            pass
    return text.lower()


def ipa_to_viseme_tokens(ipa: str) -> List[str]:
    cleaned = ipa.replace("ˈ", "").replace("ˌ", "").replace("ː", "").replace("̃", "")
    tokens: List[str] = []
    i = 0
    n = len(cleaned)
    while i < n:
        ch = cleaned[i]
        if ch in {" ", "\n", "\t", ",", ";", ":", ".", "!", "?", "।", "-"}:
            if tokens and tokens[-1] != "sil":
                tokens.append("sil")
            i += 1
            continue
        matched = False
        if i + 1 < n:
            pair = cleaned[i : i + 2]
            for dg, v in _IPA_DIGRAPHS:
                if pair == dg:
                    tokens.append(v)
                    i += 2
                    matched = True
                    break
        if matched:
            continue
        if ch in _IPA_SINGLE:
            tokens.append(_IPA_SINGLE[ch])
        elif ch.lower() in _GRAPHEME_MAP:
            tokens.append(_GRAPHEME_MAP[ch.lower()])
        i += 1
    return [t for t in tokens if t in VISEME_SHAPES]


def _make_cue(t0: int, t1: int, viseme: str, amp: float = 1.0) -> Dict[str, Any]:
    s = VISEME_SHAPES.get(viseme, VISEME_SHAPES["sil"])
    # Modulate vowel jaw intensity mildly with local acoustic energy while keeping bilabial/sibilant closures intact
    jaw_scale = 0.72 + 0.32 * amp if viseme in {"aa", "E", "ih", "oh", "ou"} else 1.0
    return {
        "t0": int(t0),
        "t1": int(max(t0 + 20, t1)),
        "v": viseme,
        "jaw": round(min(1.0, s["jaw"] * jaw_scale), 3),
        "close": round(s["close"], 3),
        "funnel": round(s["funnel"], 3),
        "pucker": round(s["pucker"], 3),
        "stretch": round(s["stretch"], 3),
    }


def _find_active_regions(rms: np.ndarray, frame_ms: int = 10) -> List[Tuple[int, int]]:
    """Finds contiguous active speech spans separated by pauses >= 70ms."""
    if rms.size == 0:
        return []
    active = rms > 0.065
    regions: List[Tuple[int, int]] = []
    start: Optional[int] = None
    silence_run = 0
    for idx, is_speech in enumerate(active):
        if is_speech:
            if start is None:
                start = idx
            silence_run = 0
        else:
            if start is not None:
                silence_run += 1
                if silence_run * frame_ms >= 70:
                    end = idx - silence_run
                    if end >= start:
                        regions.append((start * frame_ms, (end + 1) * frame_ms))
                    start = None
                    silence_run = 0
    if start is not None:
        regions.append((start * frame_ms, len(rms) * frame_ms))
    return regions


def align_visemes_to_audio(
    text: str,
    audio_bytes: bytes,
    language: str = "en",
    kokoro_engine: Any = None,
    word_boundaries: Optional[List[Dict[str, Any]]] = None,
) -> Tuple[int, List[Dict[str, Any]]]:
    """
    Produces millisecond-accurate Viseme cues synced directly to the real audio buffer.
    Uses edge-tts WordBoundary events when present, otherwise anchors IPA phonemes cleanly
    onto detected speech bursts and real acoustic silences from the generated waveform.
    """
    duration_ms, rms = decode_audio_envelope(audio_bytes, frame_ms=10)
    if duration_ms <= 0:
        # Rough fallback if non-decodable
        duration_ms = max(400, len(text) * 62)

    # Path A: Exact WordBoundary timestamps (from cloud neural edge_tts)
    if word_boundaries:
        cues: List[Dict[str, Any]] = []
        cursor = 0
        for wb in word_boundaries:
            w_start = int(wb["offset_ms"])
            w_end = min(duration_ms, w_start + max(40, int(wb["duration_ms"])))
            if w_start > cursor + 25:
                cues.append(_make_cue(cursor, w_start, "sil"))
            ipa_w = text_to_ipa(wb["text"], language=language, kokoro_engine=kokoro_engine)
            v_tokens = [v for v in ipa_to_viseme_tokens(ipa_w) if v != "sil"] or ["aa"]
            total_w = sum(_VISEME_WEIGHTS[v] for v in v_tokens)
            t = float(w_start)
            span = max(30.0, float(w_end - w_start))
            for idx, v in enumerate(v_tokens):
                dur = span * (_VISEME_WEIGHTS[v] / total_w)
                t_next = w_end if idx == len(v_tokens) - 1 else int(round(t + dur))
                cues.append(_make_cue(int(round(t)), t_next, v, amp=0.9))
                t += dur
            cursor = w_end
        if cursor < duration_ms - 25:
            cues.append(_make_cue(cursor, duration_ms, "sil"))
        return duration_ms, cues

    # Path B: Acoustic-energy-guided forced alignment on IPA phoneme stream
    ipa = text_to_ipa(text, language=language, kokoro_engine=kokoro_engine)
    v_seq = ipa_to_viseme_tokens(ipa)
    if not v_seq:
        return duration_ms, [_make_cue(0, duration_ms, "sil")]

    # Split non-silent tokens into phrase groups whenever acoustic silence breaks exist
    regions = _find_active_regions(rms, frame_ms=10)
    if not regions:
        regions = [(0, duration_ms)]

    spoken_tokens = [v for v in v_seq if v != "sil"]
    if not spoken_tokens:
        return duration_ms, [_make_cue(0, duration_ms, "sil")]

    total_active_ms = sum(max(20, r1 - r0) for r0, r1 in regions)
    region_allocations: List[Tuple[int, int, List[str]]] = []
    idx_tok = 0
    n_tok = len(spoken_tokens)
    for r_idx, (r0, r1) in enumerate(regions):
        if r_idx == len(regions) - 1:
            slice_toks = spoken_tokens[idx_tok:]
        else:
            share = max(1, int(round(n_tok * ((r1 - r0) / max(1, total_active_ms)))))
            slice_toks = spoken_tokens[idx_tok : min(n_tok, idx_tok + share)]
            idx_tok += len(slice_toks)
        if slice_toks:
            region_allocations.append((r0, r1, slice_toks))

    if idx_tok < n_tok and region_allocations:
        r0, r1, existing = region_allocations[-1]
        region_allocations[-1] = (r0, r1, existing + spoken_tokens[idx_tok:])

    cues = []
    cursor = 0
    for r0, r1, toks in region_allocations:
        if r0 > cursor + 20:
            cues.append(_make_cue(cursor, r0, "sil"))
        total_w = sum(_VISEME_WEIGHTS[v] for v in toks)
        t = float(r0)
        span = max(30.0, float(r1 - r0))
        for j, v in enumerate(toks):
            dur = span * (_VISEME_WEIGHTS[v] / total_w)
            t_next = r1 if j == len(toks) - 1 else int(round(t + dur))
            mid_frame = min(len(rms) - 1, max(0, int(((t + t_next) * 0.5) / 10.0))) if rms.size else 0
            local_amp = float(rms[mid_frame]) if rms.size else 0.8
            cues.append(_make_cue(int(round(t)), t_next, v, amp=local_amp))
            t += dur
        cursor = r1

    if cursor < duration_ms:
        cues.append(_make_cue(cursor, duration_ms, "sil"))
    return duration_ms, cues
