import fs from "node:fs";
import path from "node:path";

export const TAVUS_API_BASE = "https://tavusapi.com";

export function readServerEnvVar(name: string): string {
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

export function parseTavusConversationId(conversationUrl: string): string | null {
  try {
    const parsed = new URL(conversationUrl);
    if (!parsed.hostname.endsWith("daily.co") && !parsed.hostname.endsWith("tavus.io")) {
      return null;
    }
    const segment = parsed.pathname.replace(/^\/+/, "").split("/")[0]?.trim();
    if (!segment || !/^[a-zA-Z0-9_-]{6,64}$/.test(segment)) {
      return null;
    }
    return segment;
  } catch {
    return null;
  }
}
