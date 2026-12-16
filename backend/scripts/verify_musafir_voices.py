"""
MUSAFIR Voice Provider Evaluation & 8-Scenario Benchmark Runner.
Generates actual audio samples when ElevenLabs / OpenAI keys are configured,
and produces an honest capability + latency report without fabricated scores.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.services.voice_service import VOICE_CONFIG, get_voice_status, split_speech_sentences, synthesize_speech  # noqa: E402

SCENARIOS = [
    ("01_english_conversation", "en", "Hello, I am MUSAFIR. How is our export business looking today?"),
    ("02_hindi_conversation", "hi", "नमस्ते, मैं मुसाफ़िर हूँ। आज हमारे दो शिपमेंट समय पर हैं, लेकिन एक इनवॉइस बकाया है।"),
    ("03_gujarati_conversation", "gu", "નમસ્તે, હું મુસાફિર છું. તમારા નિકાસ ઇન્વૉઇસ અને શિપમેન્ટની વિગત અહીં તૈયાર છે."),
    ("04_hinglish_mixed", "hi", "Aapka Commercial Invoice aur Packing List verify ho gaya hai; Bill of Lading mein port name match check karna hai."),
    ("05_business_explanation", "en", "Consistent buyer communication and documented Incoterms prevent disputes before cargo sails."),
    ("06_international_trade", "en", "Under FOB Nhava Sheva, seller risk transfers once goods pass the vessel rail at load port."),
    ("07_financial_explanation", "en", "After accounting for ocean freight, CHA brokerage, and INR FX conversion, net gross margin stands at 30.4 percent."),
    (
        "08_long_conversational",
        "en",
        (
            "Before submitting documents under a Letter of Credit, verify three pillars cleanly: "
            "exact beneficiary spelling across the Commercial Invoice, matching gross and net weights on the Packing List, "
            "and shipment-on-board dates prior to the latest shipment window. Let me know if you want me to review your active batch."
        ),
    ),
]


def main():
    out_dir = ROOT / "scripts" / "voice_samples"
    out_dir.mkdir(parents=True, exist_ok=True)

    status = get_voice_status()
    results = []
    for key, lang, text in SCENARIOS:
        chunks = split_speech_sentences(text, language=lang)
        synth = synthesize_speech(text, language=lang)
        sample_path = None
        if synth.audio_bytes:
            ext = ".wav" if "wav" in synth.content_type else ".mp3"
            p = out_dir / f"{key}{ext}"
            p.write_bytes(synth.audio_bytes)
            sample_path = str(p)
        results.append(
            {
                "scenario": key,
                "language": lang,
                "sentence_chunks": len(chunks),
                "provider_used": synth.provider,
                "content_type": synth.content_type,
                "audio_generated": bool(synth.audio_bytes),
                "audio_bytes": len(synth.audio_bytes) if synth.audio_bytes else 0,
                "sample_file": sample_path,
                "latency_ms": synth.latency_ms,
                "voice_unavailable": synth.voice_unavailable,
                "user_notice": synth.user_notice,
            }
        )

    report = {
        "status": status,
        "central_voice_config": VOICE_CONFIG["persona"],
        "scenarios": results,
    }
    report_path = ROOT / "scripts" / "voice_benchmark_report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {len(results)} scenario benchmark entries -> {report_path}")
    print(f"Active TTS provider: {status['tts_provider']} (neural configured: {status['neural_voice_configured']})")


if __name__ == "__main__":
    main()
