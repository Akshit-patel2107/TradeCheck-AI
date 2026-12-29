"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { StorkLive } from "stork-live";
import { AlertTriangle, Loader2, Mic, MicOff, PhoneCall, PhoneOff, RefreshCw, Square, UserCheck } from "lucide-react";
import type { LiveSessionState } from "@/lib/geminiLiveBridge";
import { verifyStorkPackUrls, type DiagnosticEntry } from "@/lib/musafirDiagnostics";

// Permanent single identity across TradeCheck AI: Stork Live library face 'b'
const PERMANENT_STORK_FACE = "b";
const STORK_AVATAR_CDN_BASE = "https://cdn.jsdelivr.net/npm/stork-live-avatars@1";

interface StorkLiveStageProps {
  siteKey?: string;
  liveState: LiveSessionState;
  liveNotice?: string | null;
  micMuted: boolean;
  isSpeaking: boolean;
  userAudioDetected: boolean;
  onMountLive: (live: StorkLive | null, mounted: boolean) => void;
  onStartLive: () => void;
  onStopLive: () => void;
  onToggleMicMute: () => void;
  onInterruptSpeech: () => void;
  onDiagnostic: (entry: DiagnosticEntry) => void;
}

export function StorkLiveStage({
  siteKey,
  liveState,
  liveNotice,
  micMuted,
  isSpeaking,
  userAudioDetected,
  onMountLive,
  onStartLive,
  onStopLive,
  onToggleMicMute,
  onInterruptSpeech,
  onDiagnostic,
}: StorkLiveStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const instanceRef = useRef<StorkLive | null>(null);
  const mountAttemptRef = useRef(0);

  const [mountStatus, setMountStatus] = useState<"loading" | "mounted" | "error">("loading");
  const [mountError, setMountError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const handleMount = useCallback(async () => {
    const myAttempt = ++mountAttemptRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return;

    setMountStatus("loading");
    setMountError(null);
    onMountLive(null, false);

    // 1. WebGL2 + Float Render Target check (matches stork-live/src/gpu.js requirements)
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      const msg = "WebGL2 context unavailable on this device. Voice and text consultation remain active.";
      onDiagnostic({ key: "webgl", label: "WebGL2 Renderer", state: "error", detail: msg });
      setMountStatus("error");
      setMountError(msg);
      return;
    }
    const hasFloatTarget =
      Boolean(gl.getExtension("EXT_color_buffer_float")) ||
      Boolean(gl.getExtension("EXT_color_buffer_half_float"));
    if (!hasFloatTarget) {
      const msg = "WebGL2 float render target extension unavailable. Voice and text remain active.";
      onDiagnostic({ key: "webgl", label: "WebGL2 Renderer", state: "error", detail: msg });
      setMountStatus("error");
      setMountError(msg);
      return;
    }
    onDiagnostic({ key: "webgl", label: "WebGL2 Renderer", state: "ok", detail: "WebGL2 + float render target active" });

    // 2. Verify Stork SDK import + self-hosted idle/motion packs + avatar CDN manifest safely BEFORE mount()
    onDiagnostic({
      key: "storkSdk",
      label: "Stork SDK & Assets",
      state: "checking",
      detail: "Validating /stork-assets/idle, /stork-assets/motion & face pack 'b'...",
    });

    try {
      await verifyStorkPackUrls("/stork-live/assets/idle", "Stork idle pose pack");
      await verifyStorkPackUrls("/stork-live/assets/motion", "Stork local motion pack");
      await verifyStorkPackUrls(`${STORK_AVATAR_CDN_BASE}/${PERMANENT_STORK_FACE}`, "Musafir avatar pack ('b')");
      if (myAttempt !== mountAttemptRef.current) return;

      // Native browser ESM import bypasses Next.js Webpack import.meta.url mangling so orderWorker.js + order.js resolve cleanly
      const storkEsmUrl = "/stork-live/src/stork-live.js";
      const mod = (await import(/* webpackIgnore: true */ storkEsmUrl)) as {
        StorkLive: typeof StorkLive;
      };
      onDiagnostic({
        key: "storkSdk",
        label: "Stork SDK & Assets",
        state: "ok",
        detail: "SDK ESM, orderWorker & JSON/BIN manifests validated (HTTP 200)",
      });

      // 3. Mount permanent identity ('b') with explicit self-hosted assets & motion paths
      onDiagnostic({
        key: "storkAvatar",
        label: "Avatar Mounting",
        state: "checking",
        detail: "Initializing WebGL Gaussian splat renderer...",
      });

      const resolvedSiteKey =
        siteKey || (typeof process !== "undefined" ? process.env.NEXT_PUBLIC_STORK_SITE_KEY : undefined) || undefined;

      const mounted = await mod.StorkLive.mount(canvas, {
        avatar: PERMANENT_STORK_FACE,
        assets: "/stork-live/assets/idle",
        motion: { local: "/stork-live/assets/motion" },
        ...(resolvedSiteKey ? { siteKey: resolvedSiteKey } : {}),
        idle: "natural",
        smooth: 0.8,
      });

      if (myAttempt !== mountAttemptRef.current) {
        mounted.destroy();
        return;
      }

      // Confirm at least one animation frame renders before showing Avatar Ready
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      if (myAttempt !== mountAttemptRef.current) {
        mounted.destroy();
        return;
      }

      instanceRef.current = mounted;
      setMountStatus("mounted");
      onDiagnostic({
        key: "storkAvatar",
        label: "Avatar Mounting",
        state: "ok",
        detail: `Musafir identity ('${PERMANENT_STORK_FACE}') rendered (${Math.round(mounted.bytes / (1024 * 1024) * 10) / 10} MB)`,
      });
      onMountLive(mounted, true);
    } catch (err) {
      if (myAttempt !== mountAttemptRef.current) return;
      const msg = err instanceof Error ? err.message : "Unknown avatar initialization failure";
      onDiagnostic({ key: "storkAvatar", label: "Avatar Mounting", state: "error", detail: msg });
      setMountStatus("error");
      setMountError(msg);
      onMountLive(null, false);
    }
  }, [onDiagnostic, onMountLive, siteKey]);

  useEffect(() => {
    void handleMount();
    return () => {
      mountAttemptRef.current += 1;
      if (instanceRef.current) {
        try {
          instanceRef.current.destroy();
        } catch {
          // ignore cleanup errors
        }
        instanceRef.current = null;
      }
      onMountLive(null, false);
    };
  }, [handleMount, onMountLive, retryCount]);

  return (
    <div className="flex w-full flex-col items-center gap-4">
      {/* Large, clean portrait display prioritizing one consistent assistant */}
      <div className="relative flex h-[320px] w-full max-w-[460px] items-center justify-center overflow-hidden rounded-[24px] border border-[var(--tc-border)] bg-[#ECEAE2] shadow-[0_18px_40px_-18px_rgba(15,29,51,0.22)] sm:h-[380px]">
        <canvas
          ref={canvasRef}
          aria-label="Musafir — Personal Trade & Executive AI Assistant"
          className={`h-full w-full object-cover object-top transition-opacity duration-300 ${
            mountStatus === "mounted" ? "opacity-100" : "opacity-0"
          }`}
        />

        {mountStatus === "loading" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#F2F0E9] px-6 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--tc-navy)]" />
            <p className="text-xs font-medium text-[var(--tc-ink)]">Preparing Musafir...</p>
          </div>
        )}

        {mountStatus === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#F6F5F0] p-6 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--tc-amber-soft)] text-[#8A5B0C]">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[var(--tc-ink)]">
                Digital human display unavailable — Voice &amp; Text remain active
              </p>
              {mountError && (
                <p className="text-[11px] leading-relaxed text-[var(--tc-ink-muted)] max-w-sm break-words">
                  {mountError}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setRetryCount((c) => c + 1)}
              className="tc-btn inline-flex items-center gap-1.5 border border-[var(--tc-border)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Display
            </button>
          </div>
        )}

        {/* Quiet, non-distracting activity pill */}
        <div className="pointer-events-none absolute left-3.5 top-3.5 flex items-center gap-2 rounded-full bg-white/90 px-3 py-1 text-[11px] font-medium text-[var(--tc-ink)] shadow-sm backdrop-blur">
          <span
            className={`h-2 w-2 rounded-full ${
              isSpeaking
                ? "bg-[var(--tc-blue)]"
                : userAudioDetected
                ? "bg-[var(--tc-teal)]"
                : liveState === "connected"
                ? "bg-[var(--tc-green)]"
                : mountStatus === "mounted"
                ? "bg-[var(--tc-ink-muted)]"
                : "bg-[var(--tc-amber)]"
            }`}
          />
          <span>
            {isSpeaking
              ? "Musafir speaking"
              : liveState === "connecting"
              ? "Connecting session..."
              : liveState === "reconnecting"
              ? "Reconnecting..."
              : liveState === "connected" && micMuted
              ? "Mic muted"
              : liveState === "connected" && userAudioDetected
              ? "Listening..."
              : liveState === "connected"
              ? "Ready · Listening"
              : mountStatus === "mounted"
              ? "Musafir ready"
              : mountStatus === "loading"
              ? "Loading display..."
              : "Voice & Text active"}
          </span>
        </div>
      </div>

      {/* Minimal Conversation Controls */}
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        {liveState === "connected" || liveState === "reconnecting" ? (
          <>
            <button
              type="button"
              onClick={onToggleMicMute}
              aria-pressed={micMuted}
              className={`tc-btn inline-flex min-h-[42px] items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
                micMuted
                  ? "border-[var(--tc-amber)] bg-[var(--tc-amber-soft)] text-[var(--tc-ink)]"
                  : "border-[var(--tc-border)] bg-white text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
              }`}
            >
              {micMuted ? <MicOff className="h-4 w-4 text-[#8A5B0C]" /> : <Mic className="h-4 w-4 text-[var(--tc-blue)]" />}
              {micMuted ? "Unmute Mic" : "Mute Mic"}
            </button>

            {isSpeaking && (
              <button
                type="button"
                onClick={onInterruptSpeech}
                className="tc-btn inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--tc-border)] bg-white px-4 py-2 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-amber)]"
              >
                <Square className="h-3.5 w-3.5 fill-current text-[var(--tc-ink-muted)]" />
                Stop Speaking
              </button>
            )}

            <button
              type="button"
              onClick={onStopLive}
              className="tc-btn inline-flex min-h-[42px] items-center gap-2 rounded-full border border-[var(--tc-red)]/30 bg-[var(--tc-red-soft)] px-5 py-2 text-xs font-semibold text-[var(--tc-red)] hover:bg-[var(--tc-red)] hover:text-white"
            >
              <PhoneOff className="h-4 w-4" />
              End Conversation
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={liveState === "connecting"}
            onClick={onStartLive}
            className="tc-btn inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--tc-navy)] px-6 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[var(--tc-blue)] disabled:opacity-50"
          >
            {liveState === "connecting" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <PhoneCall className="h-4 w-4" />
            )}
            {liveState === "connecting" ? "Starting Conversation..." : "Start Conversation"}
          </button>
        )}
      </div>

      {liveNotice && (
        <p className="text-xs text-[var(--tc-ink-muted)] text-center max-w-md">{liveNotice}</p>
      )}
    </div>
  );
}
