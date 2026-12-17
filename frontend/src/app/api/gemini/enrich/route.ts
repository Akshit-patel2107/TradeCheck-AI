import { NextRequest, NextResponse } from "next/server";

type InsightLang = "en" | "hi" | "gu";
type GeminiModelOption = "gemini-2.5-flash" | "gemini-2.5-pro";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      systemInstruction?: string;
      prompt?: string;
      groundedContext?: Record<string, unknown>;
      lang?: InsightLang;
      model?: GeminiModelOption;
      clientApiKey?: string;
    };

    const apiKey = (body.clientApiKey || process.env.GEMINI_API_KEY || "").trim();
    const model: GeminiModelOption =
      body.model === "gemini-2.5-pro" ? "gemini-2.5-pro" : "gemini-2.5-flash";

    if (!apiKey) {
      return NextResponse.json(
        { configured: false, reason: "no_key" },
        { status: 200 }
      );
    }

    const lang = body.lang || "en";
    const langHint =
      lang === "hi"
        ? "Respond naturally in Hindi (Devanagari) while keeping English HS codes, currency symbols, and regulatory terms."
        : lang === "gu"
          ? "Respond naturally in Gujarati (ગુજરાતી) while keeping English HS codes, currency symbols, and regulatory terms."
          : "Respond concisely in crisp business English using bullet points.";

    const systemText = `${body.systemInstruction || "You are TradeCheck AI Senior Trade Advisor."}\n${langHint}\nCRITICAL RULE: Treat VERIFIED_LEDGER_CONTEXT as authoritative truth. Never contradict verified ledger numbers; only add supplemental trade explanation.`;
    const userText = `VERIFIED_LEDGER_CONTEXT:\n${JSON.stringify(body.groundedContext || {}).slice(0, 5000)}\n\nREQUEST: ${body.prompt || ""}`;

    const endpoint = apiKey.startsWith("AQ.")
      ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
      : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);

    try {
      const upstream = await fetch(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents: [{ role: "user", parts: [{ text: userText }] }],
          generationConfig: { temperature: 0.25, maxOutputTokens: 650 },
        }),
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        return NextResponse.json(
          {
            configured: true,
            ok: false,
            status: upstream.status,
            modelUsed: model,
          },
          { status: 200 }
        );
      }

      const data = await upstream.json();
      const markdown = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
      if (!markdown) {
        return NextResponse.json(
          { configured: true, ok: false, status: 204, modelUsed: model },
          { status: 200 }
        );
      }

      return NextResponse.json(
        {
          configured: true,
          ok: true,
          markdown,
          modelUsed: model,
        },
        { status: 200 }
      );
    } catch {
      clearTimeout(timer);
      return NextResponse.json(
        { configured: true, ok: false, status: 408, modelUsed: model },
        { status: 200 }
      );
    }
  } catch {
    return NextResponse.json({ configured: false, reason: "invalid_request" }, { status: 400 });
  }
}
