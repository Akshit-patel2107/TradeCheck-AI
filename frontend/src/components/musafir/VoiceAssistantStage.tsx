"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, Loader2, Mic, RefreshCw, VideoOff, Volume2 } from "lucide-react";
import type { IAvatarProviderAdapter, VoiceStageState } from "@/lib/avatarAdapter";

export type TavusSessionStatus = "loading" | "connected" | "error" | "fallback";

interface VoiceAssistantStageProps {
  stageState: VoiceStageState;
  adapter: IAvatarProviderAdapter;
  videoReady: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  audioBands: number[];
  audioEnergy: number;
  avatarDisclosure: string;
  retryCountdownSec: number | null;
  onRetryAvatar: () => void;
  verificationStatus: string;
  tavusStatus?: TavusSessionStatus;
  tavusConversationUrl?: string | null;
  tavusError?: string | null;
  onRetryTavus?: () => void;
}

const STATE_STYLES: Record<
  VoiceStageState,
  { label: string; dotCls: string; pillCls: string }
> = {
  ready: {
    label: "Ready",
    dotCls: "bg-[#1769AA]",
    pillCls: "bg-[#EAF3FA] text-[#173B57] border-[#DFE6ED]",
  },
  listening: {
    label: "Listening",
    dotCls: "bg-[#39A9C9]",
    pillCls: "bg-[#EAF3FA] text-[#1769AA] border-[#39A9C9]",
  },
  processing: {
    label: "Processing",
    dotCls: "bg-[#D99A32]",
    pillCls: "bg-amber-50 text-[#172B3A] border-[#D99A32]/40",
  },
  speaking: {
    label: "Speaking",
    dotCls: "bg-[#1769AA]",
    pillCls: "bg-[#EAF3FA] text-[#1769AA] border-[#1769AA]/40",
  },
  interrupted: {
    label: "Interrupted",
    dotCls: "bg-[#D99A32]",
    pillCls: "bg-amber-50 text-[#172B3A] border-[#D99A32]/50",
  },
  "connection unavailable": {
    label: "Connection Unavailable",
    dotCls: "bg-[#D85D5D]",
    pillCls: "bg-red-50 text-[#D85D5D] border-[#D85D5D]/40",
  },
};

function verificationBadgeColor(status: string): string {
  switch (status) {
    case "verified successfully":
      return "bg-[#21865B]/10 text-[#21865B] border-[#21865B]/30";
    case "discrepancies detected":
    case "verification failed":
      return "bg-[#D85D5D]/10 text-[#D85D5D] border-[#D85D5D]/30";
    case "documents pending":
    case "verification in progress":
      return "bg-[#D99A32]/12 text-[#9A6712] border-[#D99A32]/35";
    default:
      return "bg-[#F5F7FA] text-[#667789] border-[#DFE6ED]";
  }
}

export function VoiceAssistantStage({
  stageState,
  adapter,
  videoReady,
  videoRef,
  audioBands,
  audioEnergy,
  avatarDisclosure,
  retryCountdownSec,
  onRetryAvatar,
  verificationStatus,
  tavusStatus = "fallback",
  tavusConversationUrl = null,
  tavusError = null,
  onRetryTavus,
}: VoiceAssistantStageProps) {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const meta = STATE_STYLES[stageState] || STATE_STYLES.ready;
  const activeBands = audioBands.length === 24 ? audioBands : new Array(24).fill(0);
  const retryHandler = onRetryTavus ?? onRetryAvatar;
  const orbScale = reducedMotion ? 1 : 1 + Math.min(0.14, audioEnergy * 0.16);

  return (
    <section
      aria-label="Musafir Voice and Digital Consultant Stage"
      className="relative flex w-full flex-col items-center justify-center rounded-2xl border border-[#DFE6ED] bg-[#FFFFFF] p-4 shadow-sm sm:p-6"
    >
      {/* Top Status Strip */}
      <div className="flex w-full flex-wrap items-center justify-between gap-2 pb-3">
        <div
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${meta.pillCls}`}
        >
          <span className={`h-2 w-2 rounded-full ${meta.dotCls}`} />
          <span>{meta.label}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-[11px] font-semibold capitalize ${verificationBadgeColor(
              verificationStatus
            )}`}
          >
            Docs: {verificationStatus}
          </span>
        </div>
      </div>

      {/* Central Stage: Tavus CVI Live Video (loading / connected / error) OR Honest Voice Assistant Orb Fallback */}
      {tavusStatus === "loading" ? (
        <div
          role="status"
          aria-live="polite"
          className="flex h-[240px] w-full max-w-2xl flex-col items-center justify-center gap-3 rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] px-4 text-center sm:h-[300px]"
        >
          <Loader2 className="h-8 w-8 animate-spin text-[#1769AA]" />
          <div>
            <p className="text-sm font-semibold text-[#172B3A]">
              Connecting live Tavus CVI consultant...
            </p>
            <p className="mt-1 text-xs text-[#667789]">
              Syncing MUSAFIR trade intelligence prompt and preparing video stream.
            </p>
          </div>
        </div>
      ) : tavusStatus === "connected" && tavusConversationUrl ? (
        <div className="flex w-full max-w-3xl flex-col items-center gap-2">
          <div className="relative h-[280px] w-full overflow-hidden rounded-xl border border-[#DFE6ED] bg-[#173B57] sm:h-[360px]">
            <iframe
              src={tavusConversationUrl}
              title="MUSAFIR AI Live Tavus CVI Video"
              allow="camera; microphone; fullscreen; display-capture; autoplay"
              className="h-full w-full border-0"
            />
          </div>
          <div className="flex w-full items-center justify-between px-1 text-[11px] text-[#667789]">
            <span>Tavus CVI live video consultant session active</span>
            <button
              type="button"
              onClick={retryHandler}
              className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-[#DFE6ED] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1769AA] hover:border-[#1769AA]"
            >
              <RefreshCw className="h-3 w-3" />
              Reconnect Video
            </button>
          </div>
        </div>
      ) : tavusStatus === "error" ? (
        <div
          role="alert"
          className="flex h-[230px] w-full max-w-xl flex-col items-center justify-center gap-3 rounded-xl border border-[#D85D5D]/40 bg-red-50/50 px-5 text-center sm:h-[260px]"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#D85D5D] text-white">
            <AlertCircle className="h-6 w-6" />
          </div>
          <div className="max-w-md">
            <p className="text-sm font-semibold text-[#172B3A]">
              Tavus Video Session Unavailable
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#667789]">
              {tavusError ||
                "Could not establish the Tavus CVI conversation right now. You can retry below or continue using voice and text chat."}
            </p>
          </div>
          <button
            type="button"
            onClick={retryHandler}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#1769AA] bg-[#1769AA] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B57]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry Tavus Session
          </button>
        </div>
      ) : adapter.isVideoHuman && videoReady ? (
        <div className="relative flex h-[280px] w-full max-w-xl items-center justify-center overflow-hidden rounded-xl border border-[#DFE6ED] bg-[#173B57] sm:h-[340px]">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            className="h-full w-full object-contain"
          />
        </div>
      ) : (
        <div className="flex w-full flex-col items-center justify-center py-4 sm:py-6">
          {/* Branded Geometric Acoustic Orb (Zero Pretend Human Face) */}
          <div className="relative flex h-36 w-36 items-center justify-center sm:h-44 sm:w-44">
            <div
              aria-hidden="true"
              style={{ transform: `scale(${orbScale})` }}
              className={`absolute inset-0 rounded-full border transition-transform duration-150 ${
                stageState === "speaking" || stageState === "listening"
                  ? "border-[#39A9C9]/60 bg-[#EAF3FA]"
                  : stageState === "connection unavailable"
                    ? "border-[#D85D5D]/40 bg-red-50/60"
                    : "border-[#DFE6ED] bg-[#F5F7FA]"
              }`}
            />
            <div
              aria-hidden="true"
              className={`relative flex h-24 w-24 items-center justify-center rounded-full border shadow-sm sm:h-28 sm:w-28 ${
                stageState === "listening"
                  ? "border-[#39A9C9] bg-[#1769AA] text-white"
                  : stageState === "speaking"
                    ? "border-[#1769AA] bg-[#173B57] text-white"
                    : stageState === "connection unavailable"
                      ? "border-[#D85D5D] bg-[#D85D5D] text-white"
                      : "border-[#DFE6ED] bg-[#FFFFFF] text-[#1769AA]"
              }`}
            >
              {stageState === "connection unavailable" ? (
                <AlertCircle className="h-9 w-9" />
              ) : stageState === "speaking" ? (
                <Volume2 className="h-9 w-9" />
              ) : (
                <Mic className="h-9 w-9" />
              )}
            </div>
          </div>

          {/* Real Audio-Driven Waveform Bars */}
          <div
            role="meter"
            aria-label="Live Audio Waveform"
            aria-valuenow={Math.round(audioEnergy * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-4 flex h-10 items-end justify-center gap-1 px-2"
          >
            {activeBands.map((amp, i) => {
              const isLive = stageState === "listening" || stageState === "speaking";
              const px = isLive
                ? Math.max(4, Math.round(4 + amp * (reducedMotion ? 10 : 32)))
                : 4;
              return (
                <span
                  key={i}
                  style={{ height: `${px}px` }}
                  className={`w-1.5 rounded-full transition-[height] duration-75 ${
                    stageState === "speaking"
                      ? "bg-[#1769AA]"
                      : stageState === "listening"
                        ? "bg-[#39A9C9]"
                        : "bg-[#DFE6ED]"
                  }`}
                />
              );
            })}
          </div>

          {/* Honest Fallback Mode Disclosure */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] px-3 py-2 text-center text-[11px] text-[#667789]">
            <VideoOff className="h-3.5 w-3.5 shrink-0 text-[#1769AA]" />
            <span>
              <strong className="font-semibold text-[#172B3A]">Voice Assistant Mode:</strong>{" "}
              {avatarDisclosure}
            </span>
            <button
              type="button"
              onClick={retryHandler}
              className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-[#DFE6ED] bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-semibold text-[#1769AA] hover:border-[#1769AA]"
            >
              <RefreshCw className="h-3 w-3" />
              {retryCountdownSec !== null ? `Retry (${retryCountdownSec}s)` : "Retry Avatar"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
