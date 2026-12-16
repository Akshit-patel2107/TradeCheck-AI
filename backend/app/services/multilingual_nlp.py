import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set

# Supported response modes across TradeCheck AI
SUPPORTED_LANGUAGES = {"auto", "en", "hi", "gu", "hinglish", "gujlish", "mixed"}

# Strong & medium morphological/lexical indicators for Romanized Gujlish vs Hinglish
_GUJLISH_STRONG: Set[str] = {
    "chhe", "che", "mathi", "mare", "maru", "mari", "tamne", "tamare", "tamaru", "tamari",
    "tame", "aapde", "aapdu", "aapdi", "karva", "karvu", "karvanu", "karyu", "kare",
    "aavse", "aavyu", "aavya", "aave", "malse", "malyu", "atkyu", "atkelu", "atki",
    "sachu", "saachu", "khotu", "khoto", "kyare", "shu", "su", "ketla", "ketli", "ketlu",
    "pachhi", "pachi", "ane", "jovai", "joiye", "joye", "joie", "batavo",
    "samjavo", "samajh", "gayu", "gaya", "haju", "hatu", "hata", "thase", "thayu", "thai",
    "moklvu", "mokalo", "ganatri", "gantri", "nuksan", "nafo", "vyapar", "kharcho",
    "kem", "chho", "cho", "hoy", "nathi", "lidhu", "aapvu",
}

_GUJLISH_MEDIUM: Set[str] = {
    "aa", "ma", "ni", "nu", "na", "ne", "thi", "ke", "baki", "baaki", "paisa", "hu", "pan",
}

_HINGLISH_STRONG: Set[str] = {
    "mera", "meri", "mere", "mujhe", "mujhko", "humko", "hamara", "aapka", "aapko",
    "tumhara", "iska", "unka", "uska", "karo", "karna", "karni", "karne", "karke",
    "kyu", "kyun", "kyon", "kya", "kaise", "kab", "kaha", "kahan", "kitna", "kitni",
    "abhi", "tak", "hua", "hui", "hue", "hoga", "hogi", "honge", "raha", "rahi", "rahe",
    "hai", "hain", "tha", "thi", "aaya", "aayi", "gaya", "gayi", "chahiye",
    "bhejo", "bhejna", "batao", "bataiye", "samjhao", "dikhao", "nikalna", "nikalo",
    "mein", "pe", "liye", "kaun", "kaunsa", "wala", "wali", "lekin", "magar",
    "paisa", "paise", "udhar", "ruk", "atka", "atke", "bhugtan", "munafa", "hisab",
}

_HINGLISH_MEDIUM: Set[str] = {
    "aur", "ki", "ko", "se", "ka", "par", "nahi", "nhi", "ya", "bhai", "haan", "han", "toh", "bhi",
}

# Phonetic spelling / Devanagari / Gujarati normalization to canonical domain tokens
_CONCEPT_NORMALIZATION: Dict[str, str] = {
    # Shipments & delays
    "શિપમેન્ટ": "shipment", "માલ": "goods", "ડિલિવરી": "delivery", "મોડું": "delayed",
    "અટક્યું": "stuck", "પોર્ટ": "port", "કન્ટેનર": "container",
    "शिपमेंट": "shipment", "माल": "goods", "डिलीवरी": "delivery", "देरी": "delayed",
    "अटका": "stuck", "पोर्ट": "port", "बंदरगाह": "port", "कंटेनर": "container",
    "shipmnt": "shipment", "shpmnt": "shipment", "shiping": "shipment", "shpment": "shipment",
    "atka": "stuck", "atkyu": "stuck", "atkelu": "stuck", "ruka": "stuck", "hold": "stuck",
    "aaya": "arrived", "aavse": "arrived", "aavyu": "arrived", "pahuncha": "arrived", "pohchyu": "arrived",
    # Customs & Import Duty & GST
    "કસ્ટમ્સ": "customs", "કસ્ટમ": "customs", "જીએસટી": "gst", "ડ્યુટી": "duty",
    "इम्पोर्ट": "import", "कस्टम": "customs", "कस्टम्स": "customs", "जीएसटी": "gst", "ड्यूटी": "duty",
    "kustom": "customs", "kustoms": "customs", "customes": "customs", "custom": "customs",
    "clerance": "clearance", "clearence": "clearance", "clearnce": "clearance",
    "duti": "duty", "dyuti": "duty", "tarif": "tariff",
    "igst": "gst", "cgst": "gst", "sgst": "gst",
    "sachu": "correct", "saachu": "correct", "sahi": "correct", "theek": "correct", "thik": "correct",
    "hisab": "calculate", "ganatri": "calculate", "gantri": "calculate", "calclate": "calculate", "nikalna": "calculate",
    # Invoices, Payments & Money
    "ઇન્વૉઇસ": "invoice", "ઇનવોઇસ": "invoice", "પેમેન્ટ": "payment", "બાકી": "pending", "પૈસા": "payment",
    "इनवॉइस": "invoice", "पेमेंट": "payment", "बकाया": "overdue", "पैसे": "payment", "भुगतान": "payment",
    "invoce": "invoice", "invois": "invoice", "invocie": "invoice", "invoic": "invoice",
    "pese": "payment", "paise": "payment", "paisa": "payment", "paymnt": "payment",
    "baaki": "pending", "baki": "pending", "bakaya": "overdue", "relese": "release", "relise": "release",
    "malse": "receive", "malyu": "receive", "aavyu": "receive", "mila": "receive",
    # Suppliers / Buyers
    "સપ્લાયર": "supplier", "બાયર": "buyer", "ખરો": "genuine",
    "सप्लायर": "supplier", "बायर": "buyer", "खरीदार": "buyer", "असली": "genuine",
    "suplier": "supplier", "suplyer": "supplier", "supplir": "supplier", "vendor": "supplier",
    "genuin": "genuine", "geniune": "genuine", "jenune": "genuine", "real": "genuine", "trustworthy": "genuine", "fake": "genuine",
    # HS Code / Docs / Profit
    "દસ્તાવેજ": "document", "નફો": "profit", "ખર્ચ": "cost",
    "दस्तावेज़": "document", "दस्तावेज": "document", "मुनाफा": "profit", "लागत": "cost",
    "hsn": "hs code", "itc": "hs code", "munafa": "profit", "nafo": "profit", "kharcho": "cost",
    "samjhao": "explain", "samjavo": "explain", "batavo": "show", "batao": "show", "dikhao": "show",
    "bhejo": "send", "bhejna": "send", "mokalo": "send", "moklvu": "send",
}

_EXPLICIT_SWITCH_PATTERNS = [
    ("gujlish", [r"\bin gujlish\b", r"\bgujlish\s+(?:ma|mein|me)\b"]),
    ("hinglish", [r"\bin hinglish\b", r"\bhinglish\s+(?:mein|me|ma)\b"]),
    ("gu", [r"\bin gujarati\b", r"\bgujarati\s+(?:ma|mein|me)\b", r"ગુજરાતીમાં", r"ગુજરાતી\s+માં", r"\bspeak\s+gujarati\b", r"\breply\s+in\s+gujarati\b"]),
    ("hi", [r"\bin hindi\b", r"\bhindi\s+(?:mein|me|ma)\b", r"हिंदी\s*में", r"हिन्दी\s*में", r"\bspeak\s+hindi\b", r"\breply\s+in\s+hindi\b"]),
    ("en", [r"\bin english\b", r"\benglish\s+(?:mein|me|ma)\b", r"\bspeak\s+english\b", r"\breply\s+in\s+english\b"]),
]


@dataclass
class MultilingualAnalysis:
    detected_style: str  # en | hi | gu | hinglish | gujlish
    effective_response_style: str  # en | hi | gu | hinglish | gujlish
    tts_language: str  # en | hi | gu
    is_code_mixed: bool
    explicit_switch_requested: Optional[str]
    normalized_text: str
    tokens: List[str] = field(default_factory=list)
    intents: Set[str] = field(default_factory=set)
    countries_mentioned: List[str] = field(default_factory=list)


def detect_explicit_language_switch(text: str) -> Optional[str]:
    low = (text or "").lower()
    for lang_code, patterns in _EXPLICIT_SWITCH_PATTERNS:
        for pat in patterns:
            if re.search(pat, low):
                return lang_code
    return None


def detect_multilingual_profile(
    text: str,
    preferred_mode: str = "auto",
    conversation_last_style: Optional[str] = None,
    voice_language_pref: str = "auto",
) -> MultilingualAnalysis:
    """
    Context-aware multilingual detector distinguishing English, Hindi (Devanagari), Gujarati (Gujarati script),
    Hinglish (Romanized Hindi), Gujlish (Romanized Gujarati), and code-mixed input.
    """
    raw = (text or "").strip()
    low = raw.lower()
    explicit_switch = detect_explicit_language_switch(raw)

    # Unicode script character density check
    gu_chars = sum(1 for ch in raw if "\u0a80" <= ch <= "\u0aff")
    hi_chars = sum(1 for ch in raw if "\u0900" <= ch <= "\u097f")
    en_words = re.findall(r"[a-z]+", low)

    gujlish_score = 0.0
    hinglish_score = 0.0
    for idx, tok in enumerate(en_words):
        if tok in _GUJLISH_STRONG:
            gujlish_score += 3.0
        elif tok in _GUJLISH_MEDIUM:
            # Weight standalone "aa" higher at sentence start ("Aa invoice ma...")
            if tok == "aa" and idx <= 1:
                gujlish_score += 2.2
            elif tok == "ma" and any(w in _GUJLISH_STRONG for w in en_words):
                gujlish_score += 2.2
            else:
                gujlish_score += 0.9

        if tok in _HINGLISH_STRONG:
            hinglish_score += 3.0
        elif tok in _HINGLISH_MEDIUM:
            hinglish_score += 1.0

    # Co-occurrence boost: "aa ... ma" ("in this ...") is strongly Gujarati/Gujlish even in short mixed queries
    if "aa" in en_words and "ma" in en_words:
        gujlish_score += 1.5

    # Determine detected message style
    has_english_content = any(
        w not in _GUJLISH_STRONG
        and w not in _GUJLISH_MEDIUM
        and w not in _HINGLISH_STRONG
        and w not in _HINGLISH_MEDIUM
        and len(w) >= 2
        for w in en_words
    )

    if gu_chars >= 2:
        detected_style = "gu"
        is_code_mixed = len(en_words) >= 1
    elif hi_chars >= 2:
        detected_style = "hi"
        is_code_mixed = len(en_words) >= 1
    elif gujlish_score >= 2.2 and gujlish_score >= hinglish_score:
        detected_style = "gujlish"
        is_code_mixed = has_english_content
    elif hinglish_score >= 2.2 and hinglish_score > gujlish_score:
        detected_style = "hinglish"
        is_code_mixed = has_english_content
    elif (gujlish_score >= 1.5 or hinglish_score >= 1.5) and conversation_last_style in {"gu", "gujlish"} and gujlish_score >= hinglish_score:
        detected_style = "gujlish"
        is_code_mixed = has_english_content
    elif (hinglish_score >= 1.5) and conversation_last_style in {"hi", "hinglish"}:
        detected_style = "hinglish"
        is_code_mixed = has_english_content
    else:
        detected_style = "en"
        is_code_mixed = False

    # Effective response style honors explicit user switch -> preferred mode override -> auto-detected style
    if explicit_switch:
        effective_style = explicit_switch
    elif preferred_mode in {"en", "hi", "gu", "hinglish", "gujlish"}:
        effective_style = preferred_mode
    elif preferred_mode == "mixed":
        effective_style = detected_style if detected_style in {"hinglish", "gujlish", "hi", "gu"} else "hinglish"
    else:
        # auto mode
        effective_style = detected_style

    # Choose TTS speech engine language cleanly
    if voice_language_pref in {"en", "hi", "gu"}:
        tts_lang = voice_language_pref
    elif effective_style == "gu":
        tts_lang = "gu"
    elif effective_style == "hi":
        tts_lang = "hi"
    elif effective_style in {"hinglish", "gujlish"}:
        tts_lang = effective_style  # voice_service handles phonetic Indian-English / Hinglish / Gujlish routing
    else:
        tts_lang = "en"

    normalized_tokens: List[str] = []
    # Keep Unicode words intact and append canonical domain tags for intent clarity
    word_pieces = re.findall(r"[\w\u0900-\u097f\u0a80-\u0aff]+", low)
    for w in word_pieces:
        mapped = _CONCEPT_NORMALIZATION.get(w)
        normalized_tokens.append(mapped if mapped else w)

    # Phrase-level canonical helpers
    normalized_text = " ".join(normalized_tokens)
    if "hs code" in low or "hs" in word_pieces or "hsn" in word_pieces:
        normalized_text += " hs_code"
    if "import duty" in low or ("import" in normalized_text and "duty" in normalized_text) or "bcd" in word_pieces or "tariff" in normalized_text:
        normalized_text += " import_duty"
    if "customs" in normalized_text or "custom" in word_pieces or "clearence" in low:
        normalized_text += " customs"

    intents = extract_multilingual_intents(normalized_text, low)
    countries = _extract_countries(low)

    return MultilingualAnalysis(
        detected_style=detected_style,
        effective_response_style=effective_style,
        tts_language=tts_lang,
        is_code_mixed=is_code_mixed,
        explicit_switch_requested=explicit_switch,
        normalized_text=normalized_text,
        tokens=normalized_tokens,
        intents=intents,
        countries_mentioned=countries,
    )


def extract_multilingual_intents(norm_text: str, raw_low: str) -> Set[str]:
    intents: Set[str] = set()
    nt = f" {norm_text} {raw_low} "

    if any(k in nt for k in [" shipment ", " container ", " delivery ", " eta ", " tracking ", " arrived ", " delayed ", " stuck ", " port "]):
        intents.add("shipments")
    if any(k in nt for k in [" customs ", " clearance ", " stuck ", " detained ", " hold "]) and ("customs" in nt or "port" in nt or "stuck" in nt):
        intents.add("customs_clearance")
    if any(k in nt for k in [" gst ", " igst ", " cgst ", " sgst ", " tax calculation "]):
        intents.add("gst_calculation")
    if any(k in nt for k in [" import_duty ", " duty ", " tariff ", " bcd ", " sws "]):
        intents.add("import_duty")
    if any(k in nt for k in [" hs_code ", " hs code ", " hsn ", " classification ", " chapter "]):
        intents.add("hs_code")
    if any(k in nt for k in [" import ", " china ", " mathi ", " se import ", " goods import "]) and "import" in nt:
        intents.add("import_workflow")
    if any(k in nt for k in [" payment ", " invoice ", " overdue ", " pending ", " release ", " receive ", " ebrc ", " firc ", " unpaid ", " outstanding "]):
        intents.add("payments_receivables")
    if any(k in nt for k in [" supplier ", " buyer ", " genuine ", " verify ", " fraud ", " trust ", " counterparty ", " broker "]):
        intents.add("supplier_verification")
    if any(k in nt for k in [" discrepancy ", " discrepancies ", " mismatch ", " document ", " documents ", " packing ", " lc ", " ucp ", " flag", " compare ", " missing ", " compliant ", " compliance ", " verified "]):
        intents.add("documents_discrepancies")
    if any(k in nt for k in [" profit ", " margin ", " landed ", " cost ", " fx ", " forex ", " calculate "]):
        intents.add("profitability")
    if any(k in nt for k in [" reminder ", " follow up ", " followup "]) and any(k in nt for k in [" send ", " prepare ", " draft ", " payment ", " buyer ", " invoice "]):
        intents.add("stage_reminder")
    if re.match(r"^(create|make|add)\s+(a\s+)?task", raw_low.strip()):
        intents.add("create_task")
    if any(k in nt for k in [" business doing ", " how is my business ", " overview ", " summary ", " update ", " today ", " brief "]):
        intents.add("business_overview")
    if any(k in nt for k in [" simpler ", " simple language ", " simply ", " aasan ", " saral ", " sadi bhasha "]):
        intents.add("simplify_previous")
    if any(k in nt for k in [" fob ", " cif ", " ddp ", " incoterm"]):
        intents.add("incoterms")
    if any(k in nt for k in [" ebrc ", " firc ", " edpms ", " rbi "]):
        intents.add("ebrc")

    return intents


def _extract_countries(raw_low: str) -> List[str]:
    found: List[tuple[int, str]] = []
    for c in ["india", "china", "usa", "united states", "germany", "netherlands", "uae", "dubai", "uk", "vietnam", "singapore", "japan", "turkey", "saudi"]:
        m = re.search(rf"\b{re.escape(c)}\b", raw_low)
        if m:
            found.append((m.start(), c.title() if c not in {"usa", "uae", "uk"} else c.upper()))
    found.sort(key=lambda item: item[0])
    return [name for _, name in found]
