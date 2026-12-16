import { NextResponse } from "next/server";
import { parseTavusConversationId, readServerEnvVar, TAVUS_API_BASE } from "@/lib/tavusServer";

export async function POST(req: Request) {
  const apiKey = readServerEnvVar("TAVUS_API_KEY");
  if (!apiKey) {
    return NextResponse.json({ ended: false });
  }

  let body: { conversation_url?: string } = {};
  try {
    body = (await req.json()) as { conversation_url?: string };
  } catch {
    return NextResponse.json({ ended: false }, { status: 400 });
  }

  const convId = body.conversation_url
    ? parseTavusConversationId(body.conversation_url)
    : null;
  if (!convId) {
    return NextResponse.json({ ended: false }, { status: 400 });
  }

  try {
    const res = await fetch(`${TAVUS_API_BASE}/v2/conversations/${encodeURIComponent(convId)}/end`, {
      method: "POST",
      headers: { "x-api-key": apiKey },
      cache: "no-store",
    });
    return NextResponse.json({ ended: res.ok });
  } catch {
    return NextResponse.json({ ended: false }, { status: 502 });
  }
}
