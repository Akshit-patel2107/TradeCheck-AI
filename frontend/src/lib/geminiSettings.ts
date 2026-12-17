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

  try {
    const res = await fetch("/api/gemini/enrich", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction,
        prompt,
        groundedContext,
        lang,
        model: cfg.model,
        clientApiKey: cfg.apiKey || undefined,
      }),
    });

    if (!res.ok) {
      return {
        markdown: fallbackMarkdown,
        sourceBadge: "Verified Ledger",
        modelUsed: cfg.model,
        errorNotice: `Gemini service unavailable (HTTP ${res.status}) — Verified Ledger shown.`,
      };
    }

    const data = (await res.json()) as {
      configured?: boolean;
      ok?: boolean;
      status?: number;
      markdown?: string;
      modelUsed?: string;
    };

    if (!data.configured) {
      return {
        markdown: fallbackMarkdown,
        sourceBadge: "Verified Ledger",
        modelUsed: "deterministic-ledger",
      };
    }

    if (!data.ok || !data.markdown) {
      const code = data.status;
      const notice =
        code === 429
          ? "Gemini rate limit reached (HTTP 429) — displaying Verified Ledger baseline. Retry shortly."
          : code === 403 || code === 401
            ? `Configured Gemini credential rejected (HTTP ${code}) — Verified Ledger baseline active.`
            : code === 408
              ? "Gemini request timed out — Verified Ledger summary shown instead."
              : `Gemini API unavailable${code ? ` (HTTP ${code})` : ""} — Verified Ledger fallback active.`;
      return {
        markdown: fallbackMarkdown,
        sourceBadge: "Verified Ledger",
        modelUsed: data.modelUsed || cfg.model,
        errorNotice: notice,
      };
    }

    const result: GeminiEnrichResponse = {
      markdown: data.markdown,
      sourceBadge: "Gemini Enriched",
      modelUsed: data.modelUsed || cfg.model,
    };
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem(fullKey, JSON.stringify(result));
      } catch {
        // ignore quota full
      }
    }
    return result;
  } catch {
    return {
      markdown: fallbackMarkdown,
      sourceBadge: "Verified Ledger",
      modelUsed: cfg.model,
      errorNotice: "Offline or network error — Verified Ledger fallback active.",
    };
  }
}
