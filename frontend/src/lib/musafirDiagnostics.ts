"use client";

export type DiagState = "idle" | "checking" | "ok" | "warning" | "error";

export interface DiagnosticEntry {
  key:
    | "webgl"
    | "storkSdk"
    | "storkAvatar"
    | "geminiConnection"
    | "micPermission"
    | "audioInput"
    | "geminiAudioOutput"
    | "audioToAvatar"
    | "network";
  label: string;
  state: DiagState;
  detail: string;
}

export type DiagnosticsMap = Record<DiagnosticEntry["key"], DiagnosticEntry>;

export function createInitialDiagnostics(): DiagnosticsMap {
  const online = typeof navigator === "undefined" ? true : navigator.onLine;
  return {
    webgl: { key: "webgl", label: "WebGL2 Renderer", state: "idle", detail: "Not checked yet" },
    storkSdk: { key: "storkSdk", label: "Stork SDK & Assets", state: "idle", detail: "Not loaded yet" },
    storkAvatar: { key: "storkAvatar", label: "Avatar Mounting", state: "idle", detail: "Not mounted yet" },
    geminiConnection: { key: "geminiConnection", label: "Gemini Live Session", state: "idle", detail: "Idle" },
    micPermission: { key: "micPermission", label: "Microphone Permission", state: "idle", detail: "Awaiting Start Conversation" },
    audioInput: { key: "audioInput", label: "Microphone Audio Input", state: "idle", detail: "Inactive" },
    geminiAudioOutput: { key: "geminiAudioOutput", label: "Gemini Audio Output", state: "idle", detail: "No speech chunks yet" },
    audioToAvatar: { key: "audioToAvatar", label: "Audio-to-Avatar Sync", state: "idle", detail: "Inactive" },
    network: {
      key: "network",
      label: "Network Connectivity",
      state: online ? "ok" : "error",
      detail: online ? "Browser online" : "Browser appears offline",
    },
  };
}

export async function verifyJsonManifestSafe(url: string, label: string): Promise<void> {
  const res = await fetch(url, { method: "GET" });
  const contentType = res.headers.get("content-type") || "unknown";
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `${label} request failed (HTTP ${res.status} ${res.statusText} at ${url}, Content-Type: ${contentType}, Body: ${text.slice(0, 120)})`
    );
  }
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Empty or non-object JSON");
    }
  } catch (err) {
    throw new Error(
      `${label} returned invalid JSON (HTTP ${res.status} at ${url}, Content-Type: ${contentType}): ${
        err instanceof Error ? err.message : "parse error"
      } [preview: ${text.slice(0, 80)}]`
    );
  }
}

export async function verifyBinaryResourceSafe(url: string, label: string): Promise<void> {
  const res = await fetch(url, { method: "GET", headers: { Range: "bytes=0-3" } });
  if (!res.ok && res.status !== 206) {
    const snippet = await res.text().catch(() => "");
    throw new Error(
      `${label} binary asset unavailable (HTTP ${res.status} ${res.statusText} at ${url}${
        snippet ? `, Body: ${snippet.slice(0, 100)}` : ""
      })`
    );
  }
}

export async function verifyStorkPackUrls(basePath: string, label: string): Promise<void> {
  await verifyJsonManifestSafe(`${basePath}.json`, `${label} manifest`);
  await verifyBinaryResourceSafe(`${basePath}.bin`, `${label} weights`);
}
