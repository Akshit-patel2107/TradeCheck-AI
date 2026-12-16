import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

const TAVUS_API_BASE = "https://tavusapi.com";

function readServerEnvVar(name: string): string {
  const direct = (process.env[name] || "").trim();
  if (direct) return direct;

  // Support root .env.local if Next.js started inside frontend/
  const candidates = [
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), "..", ".env.local"),
  ];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, "utf-8");
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        if (key === name) {
          return trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
        }
      }
    } catch {
      // ignore unreadable local env candidate
    }
  }
  return "";
}

function loadMusafirSystemPrompt(): string {
  const candidates = [
    path.resolve(process.cwd(), "..", "prompts", "musafir.system.md"),
    path.resolve(process.cwd(), "prompts", "musafir.system.md"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return fs.readFileSync(p, "utf-8").trim();
      }
    } catch {
      // continue to next candidate
    }
  }
  return (
    "You are Musafir, an experienced international trade documentation consultant inside TradeCheck AI. " +
    "Advise calmly and clearly on Commercial Invoices, Packing Lists, Bills of Lading, Letters of Credit, customs, and compliance."
  );
}

export async function POST() {
  const apiKey = readServerEnvVar("TAVUS_API_KEY");
  let palId = readServerEnvVar("TAVUS_PAL_ID");
  const faceId = readServerEnvVar("TAVUS_FACE_ID");

  if (!apiKey) {
    return NextResponse.json({ conversation_url: null, fallback: true });
  }

  const systemPrompt = loadMusafirSystemPrompt();

  try {
    // 1. Sync or provision PAL with prompts/musafir.system.md as system_prompt
    if (palId) {
      const patchRes = await fetch(
        `${TAVUS_API_BASE}/v2/pals/${encodeURIComponent(palId)}?force=true`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
          },
          body: JSON.stringify([
            {
              op: "replace",
              path: "/system_prompt",
              value: systemPrompt,
            },
          ]),
          cache: "no-store",
        }
      );
      if (!patchRes.ok) {
        console.warn("Tavus PAL system_prompt sync returned HTTP", patchRes.status);
      }
    } else {
      const palCreateRes = await fetch(`${TAVUS_API_BASE}/v2/pals`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          pal_name: "MUSAFIR AI Trade Consultant",
          system_prompt: systemPrompt,
          pipeline_mode: "full",
          ...(faceId ? { default_face_id: faceId } : {}),
        }),
        cache: "no-store",
      });
      if (palCreateRes.ok) {
        const palData = (await palCreateRes.json()) as { pal_id?: string };
        if (palData?.pal_id) {
          palId = palData.pal_id;
        }
      } else {
        console.warn("Tavus PAL creation returned HTTP", palCreateRes.status);
      }
    }

    if (!palId && !faceId) {
      return NextResponse.json(
        {
          conversation_url: null,
          error: "Tavus session requires TAVUS_PAL_ID or TAVUS_FACE_ID in .env.local.",
        },
        { status: 400 }
      );
    }

    // 2. Create live conversation via POST /v2/conversations
    const convBody: Record<string, unknown> = {
      conversation_name: "MUSAFIR AI Trade Consultation",
      properties: {
        max_call_duration: 1800,
      },
    };
    if (palId) convBody.pal_id = palId;
    if (faceId) convBody.face_id = faceId;

    const convRes = await fetch(`${TAVUS_API_BASE}/v2/conversations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
      },
      body: JSON.stringify(convBody),
      cache: "no-store",
    });

    if (!convRes.ok) {
      console.warn("Tavus POST /v2/conversations failed with HTTP", convRes.status);
      return NextResponse.json(
        {
          conversation_url: null,
          error: "Could not start the live Tavus video session right now. Please retry.",
        },
        { status: 502 }
      );
    }

    const convData = (await convRes.json()) as { conversation_url?: string };
    if (!convData?.conversation_url) {
      return NextResponse.json(
        {
          conversation_url: null,
          error: "Tavus returned an incomplete session response. Please retry.",
        },
        { status: 502 }
      );
    }

    // Strictly return ONLY conversation_url to the browser; keep keys and IDs server-only.
    return NextResponse.json({ conversation_url: convData.conversation_url });
  } catch (err) {
    console.warn("Tavus server route error:", err instanceof Error ? err.name : "UnknownError");
    return NextResponse.json(
      {
        conversation_url: null,
        error: "Network error reaching Tavus video service. Please retry.",
      },
      { status: 502 }
    );
  }
}
