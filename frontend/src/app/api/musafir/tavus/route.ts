import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { readServerEnvVar, TAVUS_API_BASE } from "@/lib/tavusServer";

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
      if (!patchRes.ok && patchRes.status !== 304) {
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
          error: "Live avatar profile is not configured — Voice & Text mode remain active.",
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
      const friendlyError =
        convRes.status === 402
          ? "Your Tavus account is out of conversation credits. Please top up Tavus billing or continue using voice and text below."
          : convRes.status === 429
            ? "Another Tavus conversation is already active. Close other tabs or wait a moment, then click Start Conversation."
            : "Could not start the live Tavus video session right now. Please retry.";
      return NextResponse.json(
        {
          conversation_url: null,
          error: friendlyError,
        },
        { status: convRes.status >= 400 && convRes.status < 500 ? convRes.status : 502 }
      );
    }

    const convData = (await convRes.json()) as { conversation_url?: string };
    if (!convData?.conversation_url) {
      return NextResponse.json(
        {
          conversation_url: null,
          error: "Tavus did not return a valid session URL.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      conversation_url: convData.conversation_url,
    });
  } catch {
    return NextResponse.json(
      {
        conversation_url: null,
        error: "Unable to connect to Tavus service. Please check network connectivity and retry.",
      },
      { status: 502 }
    );
  }
}
