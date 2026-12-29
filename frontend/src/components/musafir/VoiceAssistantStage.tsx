"use client";

import React, { useEffect, useState } from "react";
import type { StorkLive } from "stork-live";
import { StorkLiveStage } from "@/components/musafir/StorkLiveStage";
import type { LiveSessionState } from "@/lib/geminiLiveBridge";
import type { DiagnosticEntry } from "@/lib/musafirDiagnostics";
import type { VoiceStageState } from "@/lib/avatarAdapter";

interface VoiceAssistantStageProps {
  stageState: VoiceStageState;
  verificationStatus: string;
  liveState: LiveSessionState;
  liveNotice?: string | null;
  micMuted: boolean;
  userAudioDetected: boolean;
  avatarMounted: boolean;
  onMountStork: (live: StorkLive | null, mounted: boolean) => void;
  onStartLive: () => void;
  onStopLive: () => void;
  onToggleMicMute: () => void;
  onInterruptSpeech: () => void;
  onDiagnostic: (entry: DiagnosticEntry) => void;
}

const STATE_STYLES: Record<VoiceStageState, { label: string; dotCls: string; pillCls: string }> = {
  ready: {
    label: "Ready",
    dotCls: "bg-[var(--tc-green)]",
    pillCls: "bg-[var(--tc-green-soft)] text-[var(--tc-green)] border-[var(--tc-green)]/25",
  },
  listening: {
    label: "Listening",
    dotCls: "bg-[var(--tc-teal)]",
    pillCls: "bg-[var(--tc-teal-soft)] text-[var(--tc-teal)] border-[var(--tc-teal)]/35",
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
    label: "Voice/Text Fallback",
    dotCls: "bg-[var(--tc-amber)]",
    pillCls: "bg-[var(--tc-amber-soft)] text-[#8A5B0C] border-[var(--tc-amber)]/35",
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
  verificationStatus,
  liveState,
  liveNotice,
  micMuted,
  userAudioDetected,
  avatarMounted,
  onMountStork,
  onStartLive,
  onStopLive,
  onToggleMicMute,
  onInterruptSpeech,
  onDiagnostic,
}: VoiceAssistantStageProps) {
  const [mountedClient, setMountedClient] = useState(false);

  useEffect(() => {
    setMountedClient(true);
  }, []);

  const meta = STATE_STYLES[stageState] || STATE_STYLES.ready;

  return (
    <section
      aria-label="Musafir Executive AI Assistant Stage"
      className="tc-card relative flex w-full flex-col items-center justify-center px-5 py-5 sm:px-8 sm:py-6"
      style={{
        background: "#FAF9F5",
      }}
    >
      {/* Calm Header Strip — strictly honest status pills */}
      <div className="flex w-full flex-wrap items-center justify-between gap-2 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className={`tc-chip inline-flex items-center gap-2 border px-3 py-1 text-xs font-semibold ${meta.pillCls}`}>
            <span className={`h-2 w-2 rounded-full shrink-0 ${meta.dotCls}`} />
            <span>{meta.label}</span>
          </div>
          {avatarMounted && (
            <span className="tc-chip inline-flex items-center gap-1.5 border border-[var(--tc-border)] bg-white px-3 py-1 text-[11px] font-medium text-[var(--tc-ink-muted)]">
              Musafir · Digital Human Active
            </span>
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

      {/* Central Assistant Portrait Stage */}
      {mountedClient && (
        <StorkLiveStage
          liveState={liveState}
          liveNotice={liveNotice}
          micMuted={micMuted}
          isSpeaking={stageState === "speaking"}
          userAudioDetected={userAudioDetected}
          onMountLive={onMountStork}
          onStartLive={onStartLive}
          onStopLive={onStopLive}
          onToggleMicMute={onToggleMicMute}
          onInterruptSpeech={onInterruptSpeech}
          onDiagnostic={onDiagnostic}
        />
      )}
    </section>
  );
}
