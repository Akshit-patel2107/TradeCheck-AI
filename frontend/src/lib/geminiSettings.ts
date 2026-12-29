export type GeminiModelOption = "gemini-3.5-flash-lite" | "gemini-3-flash-preview";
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
    return { apiKey: "", model: "gemini-3.5-flash-lite" };
  }
  const key = localStorage.getItem(STORAGE_KEY_API) || "";
  const rawModel = localStorage.getItem(STORAGE_KEY_MODEL);
  const model: GeminiModelOption =
    rawModel === "gemini-3-flash-preview" || rawModel === "gemini-2.5-pro"
      ? "gemini-3-flash-preview"
      : "gemini-3.5-flash-lite";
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
        errorNotice: "Running in rule-based offline mode — verified ledger summary shown.",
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
          ? "AI enrichment busy right now — running in rule-based offline mode."
          : "Running in rule-based offline mode — verified ledger summary shown.";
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
