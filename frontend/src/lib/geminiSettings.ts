export type GeminiModelOption = "gemini-2.5-flash" | "gemini-2.5-pro";
export type InsightLang = "en" | "hi" | "gu";

const STORAGE_KEY_API = "tc_optional_gemini_key";
const STORAGE_KEY_MODEL = "tc_optional_gemini_model";
const CACHE_PREFIX = "tc_gemini_enrich_v1_";

export interface GeminiUserConfig {
  apiKey: string;
  model: GeminiModelOption;
}

export function loadGeminiConfig(): GeminiUserConfig {
  if (typeof window === "undefined") {
    return { apiKey: "", model: "gemini-2.5-flash" };
  }
  const key = localStorage.getItem(STORAGE_KEY_API) || "";
  const rawModel = localStorage.getItem(STORAGE_KEY_MODEL);
  const model: GeminiModelOption = rawModel === "gemini-2.5-pro" ? "gemini-2.5-pro" : "gemini-2.5-flash";
  return { apiKey: key, model };
}

export function saveGeminiConfig(cfg: GeminiUserConfig): void {
  if (typeof window === "undefined") return;
  if (cfg.apiKey.trim()) {
    localStorage.setItem(STORAGE_KEY_API, cfg.apiKey.trim());
  } else {
    localStorage.removeItem(STORAGE_KEY_API);
  }
  localStorage.setItem(STORAGE_KEY_MODEL, cfg.model);
}

export interface GeminiEnrichResponse {
  markdown: string;
  sourceBadge: "Gemini Enriched" | "Verified Ledger";
  modelUsed: string;
  cached?: boolean;
  errorNotice?: string;
}

export async function runOptionalGeminiEnrichment(params: {
  cacheId: string;
  systemInstruction: string;
  prompt: string;
  groundedContext: Record<string, unknown>;
  fallbackMarkdown: string;
  lang?: InsightLang;
}): Promise<GeminiEnrichResponse> {
  const { cacheId, systemInstruction, prompt, groundedContext, fallbackMarkdown, lang = "en" } = params;
  const fullKey = `${CACHE_PREFIX}${cacheId}_${lang}`;

  if (typeof window !== "undefined") {
    try {
      const hit = sessionStorage.getItem(fullKey);
      if (hit) {
        const parsed = JSON.parse(hit) as GeminiEnrichResponse;
        if (parsed.markdown) return { ...parsed, cached: true };
      }
    } catch {
      // ignore storage errors
    }
  }

  const cfg = loadGeminiConfig();
  if (!cfg.apiKey) {
    return {
      markdown: fallbackMarkdown,
      sourceBadge: "Verified Ledger",
      modelUsed: "deterministic-ledger",
    };
  }

  const langHint =
    lang === "hi"
      ? "Respond naturally in Hindi (Devanagari) while keeping English HS codes, currency symbols, and regulatory terms."
      : lang === "gu"
        ? "Respond naturally in Gujarati (ગુજરાતી) while keeping English HS codes, currency symbols, and regulatory terms."
        : "Respond concisely in crisp business English using bullet points.";

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 14000);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent?key=${encodeURIComponent(
      cfg.apiKey
    )}`;
    const res = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: `${systemInstruction}\n${langHint}\nCRITICAL RULE: Treat VERIFIED_LEDGER_CONTEXT as authoritative truth. Never contradict verified ledger numbers; only add supplemental trade explanation (HS mechanics, Incoterms, regulatory prep, buyer diligence). If missing, say 'No reliable data'.`,
            },
          ],
        },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `VERIFIED_LEDGER_CONTEXT:\n${JSON.stringify(groundedContext).slice(0, 5000)}\n\nREQUEST: ${prompt}`,
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.25, maxOutputTokens: 650 },
      }),
    });
    window.clearTimeout(timeout);

    if (res.status === 429) {
      return {
        markdown: fallbackMarkdown,
        sourceBadge: "Verified Ledger",
        modelUsed: cfg.model,
        errorNotice: "Gemini rate limit reached (HTTP 429) — displaying Verified Ledger baseline. Retry shortly.",
      };
    }
    if (!res.ok) {
      return {
        markdown: fallbackMarkdown,
        sourceBadge: "Verified Ledger",
        modelUsed: cfg.model,
        errorNotice: `Gemini API unavailable (HTTP ${res.status}) — falling back cleanly to Verified Ledger.`,
      };
    }
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) {
      return {
        markdown: fallbackMarkdown,
        sourceBadge: "Verified Ledger",
        modelUsed: cfg.model,
      };
    }
    const result: GeminiEnrichResponse = {
      markdown: text,
      sourceBadge: "Gemini Enriched",
      modelUsed: cfg.model,
    };
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem(fullKey, JSON.stringify(result));
      } catch {
        // ignore quota full
      }
    }
    return result;
  } catch (err) {
    window.clearTimeout(timeout);
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      markdown: fallbackMarkdown,
      sourceBadge: "Verified Ledger",
      modelUsed: cfg.model,
      errorNotice: isAbort
        ? "Gemini request timed out — Verified Ledger summary shown instead."
        : "Offline or network error — Verified Ledger fallback active.",
    };
  }
}
