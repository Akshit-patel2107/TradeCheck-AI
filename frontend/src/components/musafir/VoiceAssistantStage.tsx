"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import type { IAvatarProviderAdapter, VoiceStageState } from "@/lib/avatarAdapter";
import type { TavusSessionStatus } from "@/lib/useTavusDailyAvatar";

export type { TavusSessionStatus };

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
  tavusRemoteVideoReady?: boolean;
  tavusMicMuted?: boolean;
  tavusAudioBlocked?: boolean;
  tavusError?: string | null;
  tavusVideoRef?: React.RefObject<HTMLVideoElement | null>;
  tavusAudioRef?: React.RefObject<HTMLAudioElement | null>;
  onSyncTavusMedia?: () => void;
  onStartTavus?: () => void;
  onEndTavus?: () => void;
  onToggleTavusMute?: () => void;
  onUnlockTavusAudio?: () => void;
}

const STATE_STYLES: Record<
  VoiceStageState,
  { label: string; dotCls: string; pillCls: string }
> = {
  ready: {
    label: "Ready",
    dotCls: "bg-[var(--tc-green)]",
    pillCls: "bg-[var(--tc-green-soft)] text-[var(--tc-green)] border-[var(--tc-green)]/25",
  },
  listening: {
    label: "Listening",
    dotCls: "bg-[var(--tc-blue-sky)]",
    pillCls: "bg-[var(--tc-blue-soft)] text-[var(--tc-blue)] border-[var(--tc-blue)]/35",
  },
  processing: {
    label: "Thinking",
    dotCls: "bg-[var(--tc-amber)]",
    pillCls: "bg-[var(--tc-amber-soft)] text-[#8A5B0C] border-[var(--tc-amber)]/35",
  },
  speaking: {
    label: "Speaking",
    dotCls: "bg-[var(--tc-blue)]",
    pillCls: "bg-[var(--tc-blue-soft)] text-[var(--tc-blue)] border-[var(--tc-blue)]/35",
  },
  interrupted: {
    label: "Interrupted",
    dotCls: "bg-[var(--tc-amber)]",
    pillCls: "bg-[var(--tc-amber-soft)] text-[#8A5B0C] border-[var(--tc-amber)]/35",
  },
  "connection unavailable": {
    label: "Offline",
    dotCls: "bg-[var(--tc-red)]",
    pillCls: "bg-[var(--tc-red-soft)] text-[var(--tc-red)] border-[var(--tc-red)]/30",
  },
};

function formatVerificationLabel(status: string): string {
  switch (status) {
    case "verified successfully":
      return "Docs: Verified";
    case "discrepancies detected":
      return "Docs: Flagged";
    case "verification failed":
      return "Docs: Failed";
    case "documents pending":
      return "Docs: Pending";
    case "verification in progress":
      return "Docs: Checking";
    default:
      return "Docs: Not checked";
  }
}

function verificationBadgeColor(status: string): string {
  switch (status) {
    case "verified successfully":
      return "bg-[var(--tc-green-soft)] text-[var(--tc-green)] border-[var(--tc-green)]/25";
    case "discrepancies detected":
    case "verification failed":
      return "bg-[var(--tc-red-soft)] text-[var(--tc-red)] border-[var(--tc-red)]/25";
    case "documents pending":
    case "verification in progress":
      return "bg-[var(--tc-amber-soft)] text-[#8A5B0C] border-[var(--tc-amber)]/30";
    default:
      return "bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)] border-[var(--tc-border)]";
  }
}

export function VoiceAssistantStage({
  stageState,
  adapter,
  videoReady,
  videoRef,
  audioBands,
  audioEnergy,
  retryCountdownSec,
  onRetryAvatar,
  verificationStatus,
  tavusStatus = "fallback",
  tavusRemoteVideoReady = false,
  tavusMicMuted = false,
  tavusAudioBlocked = false,
  tavusError = null,
  tavusVideoRef,
  tavusAudioRef,
  onSyncTavusMedia,
  onStartTavus,
  onEndTavus,
  onToggleTavusMute,
  onUnlockTavusAudio,
}: VoiceAssistantStageProps) {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [forceVoiceOrb, setForceVoiceOrb] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    onSyncTavusMedia?.();
  }, [onSyncTavusMedia, tavusStatus, tavusRemoteVideoReady]);

  useEffect(() => {
    if (tavusStatus === "loading" || tavusStatus === "connected") {
      setForceVoiceOrb(false);
    }
  }, [tavusStatus]);

  const meta = STATE_STYLES[stageState] || STATE_STYLES.ready;
  const activeBands = audioBands.length === 24 ? audioBands : new Array(24).fill(0);
  const startHandler = onStartTavus ?? onRetryAvatar;
  const orbScale = reducedMotion ? 1 : 1 + Math.min(0.14, audioEnergy * 0.16);
  const isCustomTavusStage = (tavusStatus === "loading" || tavusStatus === "connected") && !forceVoiceOrb;
  const hasBillingIssue = Boolean(tavusError && /credit|billing|402/i.test(tavusError));

  return (
    <section
      aria-label="Musafir Voice and Digital Consultant Stage"
      className="tc-card relative flex w-full flex-col items-center justify-center px-5 py-4 sm:px-6 sm:py-5"
      style={{
        background: "linear-gradient(160deg, #FCFBF7 0%, #F7F5EE 58%, #EEF4F8 100%)",
      }}
    >
      {/* Top Status Strip + Compact Inline Avatar State Pill */}
      <div className="flex w-full flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`tc-chip inline-flex items-center gap-2 border px-3 py-1 text-xs font-semibold ${meta.pillCls}`}
          >
            <span className={`h-2 w-2 rounded-full shrink-0 ${meta.dotCls}`} />
            <span>{meta.label}</span>
          </div>

          {/* Compact Inline Avatar Status Strip (Replaces bulky error cards) */}
          {!isCustomTavusStage && (
            <div
              role="status"
              title={tavusError || undefined}
              className="tc-chip inline-flex max-w-full items-center gap-2 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3 py-1 text-[11px] text-[var(--tc-ink-muted)]"
            >
              {tavusStatus === "idle" ? (
                <>
                  <Video className="h-3.5 w-3.5 shrink-0 text-[var(--tc-blue)]" />
                  <span className="truncate font-medium text-[var(--tc-ink-body)]">
                    Voice &amp; Text active
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setForceVoiceOrb(false);
                      startHandler();
                    }}
                    className="ml-0.5 inline-flex items-center gap-1 rounded-full bg-[var(--tc-blue)] px-2.5 py-0.5 text-[10px] font-semibold text-white hover:bg-[var(--tc-navy)]"
                  >
                    <PhoneCall className="h-3 w-3" />
                    Start Video
                  </button>
                </>
              ) : (
                <>
                  <VideoOff className="h-3.5 w-3.5 shrink-0 text-[var(--tc-amber)]" />
                  <span className="truncate font-medium text-[var(--tc-ink-body)]">
                    Avatar offline · Voice &amp; Text active
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setForceVoiceOrb(false);
                      startHandler();
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--tc-blue)] hover:border-[var(--tc-blue)]"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    {retryCountdownSec !== null ? `Retry (${retryCountdownSec}s)` : "Retry"}
                  </button>
                  {hasBillingIssue && (
                    <a
                      href="https://platform.tavus.io/billing"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[var(--tc-ink-muted)] underline-offset-2 hover:text-[var(--tc-blue)] hover:underline"
                    >
                      Billing
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <span
          title={`Documents status: ${verificationStatus}`}
          className={`tc-chip inline-flex max-w-[180px] sm:max-w-none items-center gap-1.5 border px-3 py-1 text-[11px] font-semibold ${verificationBadgeColor(
            verificationStatus
          )}`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-current shrink-0" />
          <span className="truncate">{formatVerificationLabel(verificationStatus)}</span>
        </span>
      </div>

      {/* Central Stage: Standalone Live Tavus Video OR Calm Acoustic Voice Orb */}
      {isCustomTavusStage ? (
        <div className="mt-1 flex w-full max-w-xl flex-col items-center gap-3">
          <audio ref={tavusAudioRef} autoPlay playsInline className="hidden" />

          <div className="relative flex h-[230px] w-full items-center justify-center overflow-hidden rounded-[20px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] sm:h-[280px]">
            <video
              ref={tavusVideoRef}
              aria-label="MUSAFIR AI Live Digital Consultant"
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover object-top transition-opacity duration-300 ${
                tavusRemoteVideoReady ? "opacity-100" : "opacity-0"
              }`}
            />

            {!tavusRemoteVideoReady && (
              <div
                role="status"
                aria-live="polite"
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--tc-surface-subtle)] px-4 text-center"
              >
                <Loader2 className="h-7 w-7 animate-spin text-[var(--tc-blue)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--tc-ink)]">
                    Connecting MUSAFIR AI consultant...
                  </p>
                  <p className="mt-1 text-xs text-[var(--tc-ink-muted)]">
                    Preparing live voice and digital human video stream.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {tavusAudioBlocked && (
              <button
                type="button"
                onClick={onUnlockTavusAudio}
                className="tc-btn inline-flex min-h-[38px] items-center gap-1.5 bg-[var(--tc-blue)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--tc-navy)]"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Enable Audio
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTavusMute}
              aria-pressed={tavusMicMuted}
              className={`tc-btn inline-flex min-h-[38px] items-center gap-1.5 border px-3.5 py-1.5 text-xs font-semibold ${
                tavusMicMuted
                  ? "border-[var(--tc-amber)]/50 bg-[var(--tc-amber-soft)] text-[var(--tc-ink)]"
                  : "border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
              }`}
            >
              {tavusMicMuted ? (
                <>
                  <MicOff className="h-3.5 w-3.5 text-[var(--tc-amber)]" />
                  Unmute
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5 text-[var(--tc-blue)]" />
                  Mute
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onEndTavus}
              className="tc-btn inline-flex min-h-[38px] items-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--tc-red)] hover:border-[var(--tc-red)] hover:bg-[var(--tc-red-soft)]"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              End Session
            </button>
          </div>
        </div>
      ) : adapter.isVideoHuman && videoReady ? (
        <div className="relative mt-1 flex h-[230px] w-full max-w-xl items-center justify-center overflow-hidden rounded-[20px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] sm:h-[280px]">
          <video ref={videoRef} autoPlay playsInline className="h-full w-full object-cover object-top" />
        </div>
      ) : (
        <div className="flex w-full flex-col items-center justify-center py-2">
          {/* Calm Acoustic Voice Orb */}
          <div className="relative flex h-24 w-24 items-center justify-center sm:h-28 sm:w-28">
            <div
              aria-hidden="true"
              style={{ transform: `scale(${orbScale})` }}
              className={`absolute inset-0 rounded-full border transition-transform duration-150 ${
                stageState === "speaking" || stageState === "listening"
                  ? "border-[var(--tc-blue-sky)]/60 bg-[var(--tc-blue-soft)]"
                  : stageState === "connection unavailable"
                    ? "border-[var(--tc-red)]/35 bg-[var(--tc-red-soft)]"
                    : "border-[var(--tc-border)] bg-[var(--tc-surface)]"
              }`}
            />
            <div
              aria-hidden="true"
              className={`relative flex h-16 w-16 items-center justify-center rounded-full border shadow-sm sm:h-[72px] sm:w-[72px] ${
                stageState === "listening"
                  ? "border-[var(--tc-blue-sky)] bg-[var(--tc-blue)] text-white"
                  : stageState === "speaking"
                    ? "border-[var(--tc-navy)] bg-[var(--tc-navy)] text-white"
                    : stageState === "connection unavailable"
                      ? "border-[var(--tc-red)] bg-[var(--tc-red)] text-white"
                      : "border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-blue)]"
              }`}
            >
              {stageState === "connection unavailable" ? (
                <AlertCircle className="h-7 w-7" />
              ) : stageState === "speaking" ? (
                <Volume2 className="h-7 w-7" />
              ) : (
                <Mic className="h-7 w-7" />
              )}
            </div>
          </div>

          {/* Live Audio Waveform */}
          <div
            role="meter"
            aria-label="Live Audio Waveform"
            aria-valuenow={Math.round(audioEnergy * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-2.5 flex h-7 items-end justify-center gap-1 px-2"
          >
            {activeBands.map((amp, i) => {
              const isLive = stageState === "listening" || stageState === "speaking";
              const px = isLive ? Math.max(4, Math.round(4 + amp * (reducedMotion ? 8 : 22))) : 4;
              return (
                <span
                  key={i}
                  style={{ height: `${px}px` }}
                  className={`w-1.5 rounded-full transition-[height] duration-75 ${
                    stageState === "speaking"
                      ? "bg-[var(--tc-blue)]"
                      : stageState === "listening"
                        ? "bg-[var(--tc-blue-sky)]"
                        : "bg-[var(--tc-border)]"
                  }`}
                />
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
