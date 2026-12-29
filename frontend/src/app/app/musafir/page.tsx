"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSearch,
  Languages,
  Loader2,
  Mic,
  MicOff,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Send,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from "lucide-react";
import type { StorkLive } from "stork-live";
import {
  IntelligenceDrawerPanel,
  type WorkspacePulseData,
} from "@/components/musafir/IntelligenceDrawerPanel";
import { VoiceAssistantStage } from "@/components/musafir/VoiceAssistantStage";
import { GeminiSettingsModal } from "@/components/app/GeminiSettingsModal";
import {
  runOptionalGeminiEnrichment,
  type GeminiEnrichResponse,
  type InsightLang,
} from "@/lib/geminiSettings";
import { GeminiLiveAudioBridge, type LiveSessionState } from "@/lib/geminiLiveBridge";
import {
  createInitialDiagnostics,
  type DiagnosticEntry,
  type DiagnosticsMap,
} from "@/lib/musafirDiagnostics";
import { API_BASE, BACKEND_ORIGIN, apiFetch, isProductionApiMisconfigured, refreshAccessToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  createAvatarAdapter,
  type AvatarSessionTokenPayload,
  type IAvatarProviderAdapter,
  type VoiceStageState,
  VoiceOrbFallbackAdapter,
} from "@/lib/avatarAdapter";
import {
  AudioWaveformSampler,
  BargeInMonitor,
  MicRecorderSession,
} from "@/lib/musafirVoiceRig";

type PreferredLanguage = "auto" | "en" | "hi" | "gu" | "hinglish" | "gujlish";

const LANGUAGE_OPTIONS: { code: PreferredLanguage; label: string; hint: string }[] = [
  { code: "auto", label: "Auto Detect", hint: "Detects EN, हिंदी, ગુજરાતી, Hinglish & Gujlish" },
  { code: "en", label: "English", hint: "Respond in international trade English" },
  { code: "hi", label: "हिंदी (Hindi)", hint: "हिंदी (देवनागरी) और सही ट्रेड शब्दावली में उत्तर" },
  { code: "gu", label: "ગુજરાતી (Gujarati)", hint: "ગુજરાતી લિપિ અને સાચા ટ્રેડ શબ્દોમાં જવાબ" },
  { code: "hinglish", label: "Hinglish", hint: "Natural Hindi + English business conversation" },
  { code: "gujlish", label: "Gujlish", hint: "Natural Gujarati + English business conversation" },
];

const QUICK_PROMPTS: Record<PreferredLanguage, string[]> = {
  auto: [
    "Check my pending document discrepancies",
    "Where is my latest shipment?",
    "Mera shipment abhi tak port pe kyu nahi aaya?",
    "Aa invoice ma GST calculation sachu che?",
  ],
  en: [
    "Check my pending document discrepancies",
    "Where is my latest shipment?",
    "Is everything compliant?",
    "Show me overdue invoices",
  ],
  hi: [
    "मेरा ताज़ा शिपमेंट अभी कहाँ है?",
    "दस्तावेज़ों में कोई विसंगति है क्या?",
    "मुझे HS code और import duty जांचनी है।",
    "मेरे बकाया इनवॉइस दिखाएं।",
  ],
  gu: [
    "મારું shipment customs માં અટક્યું છે.",
    "મારા દસ્તાવેજોમાં કોઈ ભૂલ છે કે નહીં?",
    "બાકી ઇન્વૉઇસ અને પેમેન્ટ બતાવો.",
    "આ પ્રોડક્ટ માટે સાચો HS Code જણાવો.",
  ],
  hinglish: [
    "Mera shipment abhi tak port pe kyu nahi aaya?",
    "Check karo ki koi document discrepancy hai kya?",
    "Mujhe HS code aur import duty check karni hai.",
    "Koi overdue buyer invoice hai abhi?",
  ],
  gujlish: [
    "Aa invoice ma GST calculation sachu che?",
    "Mare China mathi India ma goods import karva che.",
    "Check karo ke document verification pending chhe?",
    "Maru payment release thayu ke baaki chhe?",
  ],
};

function sanitizeUserMessageText(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (
    /(\.env|GEMINI_API_KEY|OPENAI_API_KEY|TAVUS_API_KEY|no external cloud LLM API key configured|Configured cloud LLM provider failed|deterministic_workspace_engine)/i.test(
      trimmed
    )
  ) {
    if (/grounded|workspace|records|ledger/i.test(trimmed)) {
      return "Running in rule-based offline mode — grounded on your TradeCheck workspace records.";
    }
    return "Running in rule-based offline mode.";
  }
  return trimmed;
}

function formatFriendlyProviderLabel(kind: "llm" | "tts" | "stt", raw?: string | null): string {
  const val = (raw || "").toLowerCase();
  if (kind === "llm") {
    if (!val || val.includes("deterministic")) return "Rule-based offline engine";
    if (val.includes("gemini")) return "Gemini AI";
    if (val.includes("openai")) return "OpenAI";
    return "TradeCheck Engine";
  }
  if (kind === "tts") {
    if (!val || val.includes("edge") || val.includes("offline") || val.includes("ipa")) {
      return "Natural Neural Audio";
    }
    return "Neural Voice Synthesis";
  }
  if (!val || val.includes("whisper")) return "Multilingual Speech Recognition";
  return "Voice Input Active";
}

interface TurnCard {
  kind: string;
  title: string;
  tone?: string;
  href?: string;
  is_demo?: boolean;
  cta_label?: string;
  cta_href?: string;
  checklist?: {
    document_type: string;
    uploaded: boolean;
    status: string;
    verification: string;
  }[];
  metrics?: { label: string; value: string }[];
  explanation?: string;
  suggested_correction?: string;
}

interface TurnMessage {
  id: string;
  role: "user" | "assistant";
  language: string;
  content: string;
  detected_language?: string;
  verification_status?: string;
  uncertainty_note?: string;
  provider_used?: string;
  error_notice?: string | null;
  pending_approval_id?: string | null;
  intelligence_panel?: TurnCard[];
  recommended_actions?: { label: string; href: string; action_type?: string }[];
  citations?: { source: string; detail?: string }[];
}

interface QueuedChunk {
  text: string;
  language: PreferredLanguage;
  audio_b64?: string | null;
  content_type?: string;
  voice_unavailable?: boolean;
  user_notice?: string;
}

export default function MusafirConsultantPage() {
  const { activeOrg, organisations, switchOrganisation } = useAuth();
  const qc = useQueryClient();

  const [language, setLanguage] = useState<PreferredLanguage>("auto");
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showIntelPanel, setShowIntelPanel] = useState(false);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [contextTxId, setContextTxId] = useState<string>("");
  const [input, setInput] = useState("");

  const [stageState, setStageState] = useState<VoiceStageState>("ready");
  const [audioBands, setAudioBands] = useState<number[]>(() => new Array(24).fill(0));
  const [audioEnergy, setAudioEnergy] = useState(0);
  const [friendlyNotice, setFriendlyNotice] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [continuousMode, setContinuousMode] = useState(false);
  const [approvalStatusMap, setApprovalStatusMap] = useState<Record<string, string>>({});
  const [lastTtfaMs, setLastTtfaMs] = useState<number | null>(null);
  const [lastInterruptMs, setLastInterruptMs] = useState<number | null>(null);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [geminiByMsgId, setGeminiByMsgId] = useState<
    Record<string, { loading: boolean; data?: GeminiEnrichResponse }>
  >({});
  const [askDocsMode, setAskDocsMode] = useState(false);

  // Stork Live + Google Gemini Live Audio Bridge state
  const storkLiveRef = useRef<StorkLive | null>(null);
  const geminiBridgeRef = useRef<GeminiLiveAudioBridge | null>(null);
  const [liveState, setLiveState] = useState<LiveSessionState>("idle");
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [liveMicMuted, setLiveMicMuted] = useState(false);
  const [avatarMounted, setAvatarMounted] = useState(false);
  const [userAudioDetected, setUserAudioDetected] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsMap>(() => createInitialDiagnostics());
  const [showDiagnosticsModal, setShowDiagnosticsModal] = useState(false);
  const [showTranscript, setShowTranscript] = useState(true);
  const [liveMessages, setLiveMessages] = useState<TurnMessage[]>([]);

  // Replaceable Avatar Adapter State (legacy fallback adapter)
  const adapterRef = useRef<IAvatarProviderAdapter>(new VoiceOrbFallbackAdapter());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [avatarDisclosure, setAvatarDisclosure] = useState<string>(
    "Stork Live + Gemini Live Ready"
  );
  const [retryCountdownSec, setRetryCountdownSec] = useState<number | null>(null);
  const retryAttemptRef = useRef(0);

  const handleDiagnostic = useCallback((entry: DiagnosticEntry) => {
    setDiagnostics((prev) => ({ ...prev, [entry.key]: entry }));
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOnline = () =>
      handleDiagnostic({
        key: "network",
        label: "Network Connectivity",
        state: "ok",
        detail: "Browser network online",
      });
    const onOffline = () =>
      handleDiagnostic({
        key: "network",
        label: "Network Connectivity",
        state: "error",
        detail: "Browser reports offline — live WebSocket suspended",
      });
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [handleDiagnostic]);

  const handleMountStork = useCallback((live: StorkLive | null, mounted: boolean) => {
    storkLiveRef.current = live;
    setAvatarMounted(mounted);
    geminiBridgeRef.current?.attachStork(live);
  }, []);

  const handleLiveUtterance = useCallback(
    (role: "user" | "assistant", text: string) => {
      const orgId = activeOrg?.id;
      const convId = selectedConvIdRef.current;
      if (!text.trim()) return;
      const item: TurnMessage = {
        id: `gemini-live-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role,
        language: languageRef.current,
        content: text.trim(),
        provider_used: "gemini_live_audio",
      };
      if (orgId && convId) {
        qc.setQueryData<TurnMessage[]>(["musafir-msgs", orgId, convId], (prev = []) => {
          const tail = prev[prev.length - 1];
          if (tail && tail.role === role) {
            // Merge incremental streaming transcript fragments cleanly
            if (text.trim() === tail.content.trim()) return prev;
            const sep = text.startsWith(" ") || tail.content.endsWith(" ") ? "" : " ";
            return [...prev.slice(0, -1), { ...tail, content: `${tail.content}${sep}${text.trim()}`.trim() }];
          }
          return [...prev, item];
        });
      } else {
        setLiveMessages((prev) => {
          const tail = prev[prev.length - 1];
          if (tail && tail.role === role) {
            if (text.trim() === tail.content.trim()) return prev;
            const sep = text.startsWith(" ") || tail.content.endsWith(" ") ? "" : " ";
            return [...prev.slice(0, -1), { ...tail, content: `${tail.content}${sep}${text.trim()}`.trim() }];
          }
          return [...prev, item];
        });
      }
    },
    [activeOrg?.id, qc]
  );

  const handleStartLive = useCallback(async () => {
    if (!geminiBridgeRef.current) {
      geminiBridgeRef.current = new GeminiLiveAudioBridge({
        onStateChange: (st, detail) => {
          setLiveState(st);
          setLiveNotice(detail || null);
          if (st === "error") {
            setStageState("connection unavailable");
          } else if (st === "idle") {
            setStageState("ready");
          }
        },
        onSpeakingChange: (speaking) => {
          setStageState((prev) => {
            if (speaking) return "speaking";
            return prev === "speaking" ? "ready" : prev;
          });
        },
        onUserSpeakingChange: (detected) => {
          setUserAudioDetected(detected);
        },
        onTranscript: handleLiveUtterance,
        onDiagnostic: handleDiagnostic,
      });
    }
    setLiveMicMuted(false);
    await geminiBridgeRef.current.connect({
      transactionId: contextTxId || null,
      preferredLanguage: languageRef.current,
      storkLive: storkLiveRef.current,
    });
  }, [contextTxId, handleDiagnostic, handleLiveUtterance]);

  const handleStopLive = useCallback(() => {
    geminiBridgeRef.current?.disconnect();
    setLiveState("idle");
    setLiveNotice(null);
    setLiveMicMuted(false);
    setUserAudioDetected(false);
    setStageState("ready");
  }, []);

  const handleToggleLiveMicMute = useCallback(() => {
    if (!geminiBridgeRef.current) return;
    const next = !geminiBridgeRef.current.isMicMuted();
    geminiBridgeRef.current.setMicMuted(next);
    setLiveMicMuted(next);
  }, []);

  const handleInterruptLiveSpeech = useCallback(() => {
    geminiBridgeRef.current?.interruptOutputSpeech();
    setStageState("ready");
  }, []);

  useEffect(() => {
    return () => {
      geminiBridgeRef.current?.disconnect();
    };
  }, []);

  const tavusConnectedRef = useRef(false);
  const tavusEchoRef = useRef<(text: string) => boolean>(() => false);

  const micSessionRef = useRef<MicRecorderSession | null>(null);
  const bargeInRef = useRef<BargeInMonitor | null>(null);
  const waveformRef = useRef<AudioWaveformSampler | null>(null);
  if (!waveformRef.current && typeof window !== "undefined") {
    waveformRef.current = new AudioWaveformSampler();
  }

  const wsRef = useRef<WebSocket | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const playbackQueueRef = useRef<QueuedChunk[]>([]);
  const isPlayingQueueRef = useRef(false);
  const turnStartPerfRef = useRef<number | null>(null);
  const continuousModeRef = useRef(continuousMode);
  const languageRef = useRef(language);
  const autoSpeakRef = useRef(autoSpeak);
  const selectedConvIdRef = useRef(selectedConvId);
  const stageStateRef = useRef(stageState);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  continuousModeRef.current = continuousMode;
  languageRef.current = language;
  autoSpeakRef.current = autoSpeak;
  selectedConvIdRef.current = selectedConvId;
  stageStateRef.current = stageState;

  const handleEnrichMessageWithGemini = async (msg: TurnMessage) => {
    const langChoice: InsightLang =
      language === "hi" || language === "hinglish"
        ? "hi"
        : language === "gu" || language === "gujlish"
          ? "gu"
          : "en";
    setGeminiByMsgId((prev) => ({ ...prev, [msg.id]: { loading: true, data: prev[msg.id]?.data } }));
    const res = await runOptionalGeminiEnrichment({
      cacheId: `musafir_${msg.id}_${langChoice}`,
      lang: langChoice,
      systemInstruction:
        "You are MUSAFIR, senior Indian EXIM trade-compliance and freight documentation consultant inside TradeCheck AI. Never contradict verified ledger checks. Give concrete next actions on LC clauses, ICEGATE/DGFT rules, and HS checks.",
      prompt: `Provide deeper practical EXIM analysis, edge-case checks, and next steps building strictly on this TradeCheck MUSAFIR finding:\n\n"${msg.content}"`,
      groundedContext: {
        organisation: activeOrg?.name || "Active Workspace",
        verification_status: msg.verification_status || "verified_workspace",
        sources: msg.citations?.map((c) => (typeof c === "string" ? c : c.source)) || [],
      },
      fallbackMarkdown: `Verified Ledger Advisory (${activeOrg?.name || "Workspace"}):\n• Review the flagged clauses against Commercial Invoice, Packing List, and Bill of Lading before AD Bank / ICEGATE submission.\n• Open Transactions or LC Intelligence to verify unit-price, HS 8-digit classification, and port-of-discharge match.\n• Running in verified rule-based offline mode. Optional AI enrichment can be enabled in Settings.`,
    });
    setGeminiByMsgId((prev) => ({ ...prev, [msg.id]: { loading: false, data: res } }));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowLangMenu(false);
        setShowSettingsMenu(false);
        setShowChatMenu(false);
        setShowIntelPanel(false);
        setGeminiModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Load saved language preference cleanly
  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("tc_musafir_resp_lang") as PreferredLanguage | null;
      if (stored && LANGUAGE_OPTIONS.some((o) => o.code === stored)) {
        setLanguage(stored);
      }
    }
  }, []);

  const { data: statusInfo } = useQuery<any>({
    queryKey: ["musafir-status", activeOrg?.id],
    queryFn: () => apiFetch("/musafir/status"),
    enabled: Boolean(activeOrg),
  });

  const { data: prefInfo } = useQuery<{ preferred_language?: string }>({
    queryKey: ["musafir-preferences", activeOrg?.id],
    queryFn: () => apiFetch("/musafir/preferences"),
    enabled: Boolean(activeOrg),
  });

  const { data: pulseData, isLoading: pulseLoading } = useQuery<WorkspacePulseData>({
    queryKey: ["musafir-workspace-pulse", activeOrg?.id, contextTxId],
    queryFn: () =>
      apiFetch(`/musafir/workspace-pulse${contextTxId ? `?transaction_id=${contextTxId}` : ""}`),
    enabled: Boolean(activeOrg),
  });

  const { data: conversations = [] } = useQuery<any[]>({
    queryKey: ["musafir-convs", activeOrg?.id],
    queryFn: () => apiFetch("/musafir/conversations"),
    enabled: Boolean(activeOrg),
  });

  const { data: transactions = [] } = useQuery<any[]>({
    queryKey: ["musafir-txs", activeOrg?.id],
    queryFn: () => apiFetch("/transactions"),
    enabled: Boolean(activeOrg),
  });

  useEffect(() => {
    const srv = prefInfo?.preferred_language as PreferredLanguage | undefined;
    if (srv && LANGUAGE_OPTIONS.some((o) => o.code === srv)) {
      setLanguage(srv);
      if (typeof window !== "undefined") localStorage.setItem("tc_musafir_resp_lang", srv);
    }
  }, [prefInfo?.preferred_language]);

  useEffect(() => {
    if (!selectedConvId && conversations.length > 0) {
      setSelectedConvId(conversations[0].id);
    }
  }, [conversations, selectedConvId]);

  const { data: messages = [] } = useQuery<TurnMessage[]>({
    queryKey: ["musafir-msgs", activeOrg?.id, selectedConvId],
    queryFn: () => apiFetch(`/musafir/conversations/${selectedConvId}/messages`),
    enabled: Boolean(activeOrg && selectedConvId),
  });

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  // Real audio-driven waveform animation loop during speaking
  useEffect(() => {
    if (stageState !== "speaking") return;
    let raf = 0;
    const tick = () => {
      if (waveformRef.current) {
        const sample = waveformRef.current.sample();
        setAudioBands(sample.bars);
        setAudioEnergy(sample.energy);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stageState]);

  // Try connecting replaceable Digital Human Avatar provider with short-lived backend token
  const connectAvatarSession = useCallback(async () => {
    if (!activeOrg) return;
    setRetryCountdownSec(null);
    try {
      const payload = await apiFetch<AvatarSessionTokenPayload>("/musafir/avatar/session", {
        method: "POST",
      });
      await adapterRef.current.close();
      const adapter = createAvatarAdapter(payload);
      adapterRef.current = adapter;
      if (videoRef.current) {
        adapter.attachVideo(videoRef.current);
      }
      const res = await adapter.startSession(payload);
      if (res.connected) {
        setVideoReady(true);
        setAvatarDisclosure(`Live digital human connected via ${adapter.providerId}.`);
        retryAttemptRef.current = 0;
      } else {
        setVideoReady(false);
      }
    } catch {
      setVideoReady(false);
      const attempt = Math.min(4, retryAttemptRef.current + 1);
      retryAttemptRef.current = attempt;
      const backoffSec = Math.min(30, 2 ** attempt);
      setRetryCountdownSec(backoffSec);
    }
  }, [activeOrg]);

  useEffect(() => {
    void connectAvatarSession();
    return () => {
      void adapterRef.current.close();
    };
  }, [connectAvatarSession]);

  // Exponential backoff countdown for optional WebRTC retry
  useEffect(() => {
    if (retryCountdownSec === null) return;
    if (retryCountdownSec <= 0) {
      void connectAvatarSession();
      return;
    }
    const timer = setTimeout(() => {
      setRetryCountdownSec((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [connectAvatarSession, retryCountdownSec]);

  const stopSpeechOutput = useCallback((markInterrupted = false) => {
    const t0 = performance.now();
    bargeInRef.current?.stop();
    playbackQueueRef.current = [];
    isPlayingQueueRef.current = false;
    waveformRef.current?.stop();
    setAudioBands(new Array(24).fill(0));
    setAudioEnergy(0);

    if (audioElRef.current) {
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
      audioElRef.current = null;
    }
    try {
      storkLiveRef.current?.stop();
    } catch {
      // ignore
    }
    void adapterRef.current.interrupt();

    if (markInterrupted) {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "interrupt" }));
      }
      setStageState("interrupted");
      setLastInterruptMs(Math.max(1, Math.round(performance.now() - t0)));
      setTimeout(() => {
        setStageState((curr) => (curr === "interrupted" ? "ready" : curr));
      }, 650);
    } else {
      setStageState((curr) => (curr === "speaking" || curr === "processing" ? "ready" : curr));
    }
  }, []);

  const startMicRecordingRef = useRef<(existingStream?: MediaStream) => void>(() => {});

  const playNextInQueue = useCallback(async () => {
    if (isPlayingQueueRef.current) return;
    const next = playbackQueueRef.current.shift();
    if (!next) {
      bargeInRef.current?.stop();
      waveformRef.current?.stop();
      setAudioBands(new Array(24).fill(0));
      setAudioEnergy(0);
      setStageState("ready");
      if (continuousModeRef.current) {
        setTimeout(() => {
          startMicRecordingRef.current();
        }, 300);
      }
      return;
    }

    if (next.voice_unavailable || !next.audio_b64) {
      if (next.user_notice) setFriendlyNotice(next.user_notice);
      isPlayingQueueRef.current = false;
      playNextInQueue();
      return;
    }

    isPlayingQueueRef.current = true;
    setStageState("speaking");
    adapterRef.current.setState("speaking");

    if (continuousModeRef.current) {
      if (!bargeInRef.current) bargeInRef.current = new BargeInMonitor();
      void bargeInRef.current.start((handedStream) => {
        stopSpeechOutput(true);
        startMicRecordingRef.current(handedStream);
      });
    }

    const onChunkFinished = () => {
      isPlayingQueueRef.current = false;
      playNextInQueue();
    };

    try {
      const raw = atob(next.audio_b64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);

      // Drive Stork Live lip-synced output if mounted (zero duplicate audio playback!)
      if (storkLiveRef.current && liveState !== "connected") {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = storkLiveRef.current.ctx || new AC();
        storkLiveRef.current.ctx = ctx;
        if (ctx.state !== "running") await ctx.resume();
        const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
        if (turnStartPerfRef.current !== null) {
          setLastTtfaMs(Math.round(performance.now() - turnStartPerfRef.current));
          turnStartPerfRef.current = null;
        }
        await storkLiveRef.current.speak(decoded);
        onChunkFinished();
        return;
      }

      const blob = new Blob([bytes], { type: next.content_type || "audio/wav" });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioElRef.current = audio;
      waveformRef.current?.attachAudioElement(audio);
      if (turnStartPerfRef.current !== null) {
        setLastTtfaMs(Math.round(performance.now() - turnStartPerfRef.current));
        turnStartPerfRef.current = null;
      }
      audio.onended = () => {
        URL.revokeObjectURL(url);
        audioElRef.current = null;
        onChunkFinished();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        audioElRef.current = null;
        setFriendlyNotice("Audio playback encountered a hiccup, while the full response remains shown below.");
        onChunkFinished();
      };
      void audio.play().catch(() => {
        setFriendlyNotice("Browser blocked automatic audio playback — click Replay on any response to hear it.");
        onChunkFinished();
      });
    } catch {
      onChunkFinished();
    }
  }, [liveState, stopSpeechOutput]);

  const enqueueSpeech = useCallback(
    async (sentences: string[], lang: PreferredLanguage, directChunks?: QueuedChunk[]) => {
      if (!autoSpeakRef.current) {
        setStageState("ready");
        return;
      }
      if (directChunks && directChunks.length > 0) {
        if (tavusConnectedRef.current) {
          const spoken = directChunks.map((c) => c.text).join(" ").trim();
          if (spoken && tavusEchoRef.current(spoken)) return;
        }
        playbackQueueRef.current.push(...directChunks);
        playNextInQueue();
        return;
      }

      if (tavusConnectedRef.current && sentences.length > 0) {
        const spoken = sentences.join(" ").trim();
        if (spoken && tavusEchoRef.current(spoken)) return;
      }

      for (const sentence of sentences) {
        if (!sentence.trim()) continue;
        try {
          const token = typeof window !== "undefined" ? localStorage.getItem("tc_access_token") : null;
          const orgId = typeof window !== "undefined" ? localStorage.getItem("tc_org_id") : null;
          const doFetch = (override?: string | null) =>
            fetch(`${API_BASE}/musafir/tts`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(override ?? token ? { Authorization: `Bearer ${override ?? token}` } : {}),
                ...(orgId ? { "X-Organisation-Id": orgId } : {}),
              },
              body: JSON.stringify({ text: sentence, language: lang }),
            });
          let res = await doFetch();
          if (res.status === 401) {
            const refreshed = await refreshAccessToken();
            if (refreshed) res = await doFetch(refreshed);
          }
          const cType = res.headers.get("content-type") || "audio/wav";
          if (res.ok && cType.includes("audio")) {
            const arr = new Uint8Array(await res.arrayBuffer());
            let bin = "";
            for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
            playbackQueueRef.current.push({
              text: sentence,
              language: lang,
              audio_b64: btoa(bin),
              content_type: cType,
            });
          } else {
            const meta = res.ok ? await res.json().catch(() => null) : null;
            playbackQueueRef.current.push({
              text: sentence,
              language: lang,
              voice_unavailable: true,
              user_notice:
                meta?.user_message ||
                "Text response is ready below, while voice playback is temporarily unavailable.",
            });
          }
          playNextInQueue();
        } catch {
          playbackQueueRef.current.push({
            text: sentence,
            language: lang,
            voice_unavailable: true,
            user_notice: "Text response is ready below, while voice playback is temporarily unavailable.",
          });
          playNextInQueue();
        }
      }
    },
    [playNextInQueue]
  );

  // Full-duplex WebSocket streaming pipeline
  useEffect(() => {
    if (!activeOrg || typeof window === "undefined") return;
    if (isProductionApiMisconfigured()) {
      setFriendlyNotice("Configure NEXT_PUBLIC_API_URL on Vercel to connect live backend voice streaming.");
      return;
    }
    const token = localStorage.getItem("tc_access_token");
    if (!token) return;

    const wsUrl = BACKEND_ORIGIN.replace(/^http/, "ws") + "/api/v1/musafir/ws";
    let closedByUser = false;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "auth", token, org_id: activeOrg.id }));
    };

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === "ready") {
          setWsConnected(true);
          if (stageStateRef.current === "connection unavailable") setStageState("ready");
        } else if (data.type === "state") {
          if (data.state === "processing") setStageState("processing");
          else if (data.state === "interrupted") setStageState("interrupted");
        } else if (data.type === "stt_notice") {
          setStageState("ready");
          setFriendlyNotice(data.user_message || "I didn't catch that clearly. Could you repeat or type below?");
        } else if (data.type === "turn_result") {
          if (data.conversation_id && data.conversation_id !== selectedConvIdRef.current) {
            setSelectedConvId(data.conversation_id);
          }
          if (data.message?.error_notice) {
            setFriendlyNotice(data.message.error_notice);
            setStageState("connection unavailable");
          }
          void qc.invalidateQueries({ queryKey: ["musafir-convs", activeOrg.id] });
          void qc.invalidateQueries({ queryKey: ["musafir-msgs", activeOrg.id, data.conversation_id] });
          void qc.invalidateQueries({ queryKey: ["musafir-workspace-pulse", activeOrg.id] });
          if (!autoSpeakRef.current && !data.message?.error_notice) {
            setStageState("ready");
          }
        } else if (data.type === "speech_chunk") {
          if (autoSpeakRef.current) {
            void enqueueSpeech([], languageRef.current, [
              {
                text: data.text,
                language: languageRef.current,
                audio_b64: data.audio_b64,
                content_type: data.content_type,
                voice_unavailable: data.voice_unavailable,
                user_notice: data.user_notice,
              },
            ]);
          }
        } else if (data.type === "error") {
          setFriendlyNotice(
            data.user_message || "Connection temporarily unavailable. Please try again in a moment."
          );
          setStageState("connection unavailable");
        }
      } catch {
        // ignore malformed JSON
      }
    };

    ws.onerror = () => setWsConnected(false);
    ws.onclose = () => {
      if (!closedByUser) setWsConnected(false);
    };

    return () => {
      closedByUser = true;
      ws.close();
      wsRef.current = null;
      stopSpeechOutput(false);
      micSessionRef.current?.cancel();
      bargeInRef.current?.stop();
    };
  }, [activeOrg, enqueueSpeech, qc, stopSpeechOutput]);

  const handleSelectLanguage = useCallback(async (nextLang: PreferredLanguage) => {
    setLanguage(nextLang);
    setShowLangMenu(false);
    if (typeof window !== "undefined") {
      localStorage.setItem("tc_musafir_resp_lang", nextLang);
    }
    try {
      await apiFetch("/musafir/preferences", {
        method: "PATCH",
        body: JSON.stringify({ preferred_language: nextLang }),
      });
    } catch {
      // keep optimistic UI selection; never reset conversation
    }
  }, []);

  const sendTurn = useCallback(
    async (overrideText?: string, mode: "text" | "voice" = "text") => {
      const rawQuery = (overrideText ?? input).trim();
      if (!rawQuery) return;
      const queryText = askDocsMode && !rawQuery.startsWith("[ASK DOCUMENTS]") ? `[ASK DOCUMENTS] ${rawQuery}` : rawQuery;

      const wasSpeaking = stageState === "speaking";
      stopSpeechOutput(wasSpeaking);
      setFriendlyNotice(null);
      if (!overrideText) setInput("");
      setStageState("processing");
      turnStartPerfRef.current = performance.now();

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: "turn",
            conversation_id: selectedConvIdRef.current,
            message: queryText,
            preferred_language: languageRef.current,
            voice_language: "auto",
            input_mode: mode,
            context_transaction_id: contextTxId || null,
            speak: autoSpeakRef.current,
          })
        );
        return;
      }

      try {
        const res = await apiFetch<any>("/musafir/chat", {
          method: "POST",
          body: JSON.stringify({
            conversation_id: selectedConvIdRef.current,
            message: queryText,
            preferred_language: languageRef.current,
            voice_language: "auto",
            input_mode: mode,
            context_transaction_id: contextTxId || null,
          }),
        });
        if (res?.conversation_id && res.conversation_id !== selectedConvIdRef.current) {
          setSelectedConvId(res.conversation_id);
        }
        if (res?.message?.error_notice) {
          setFriendlyNotice(res.message.error_notice);
          setStageState("connection unavailable");
        }
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["musafir-convs", activeOrg?.id] }),
          qc.invalidateQueries({ queryKey: ["musafir-msgs", activeOrg?.id, res.conversation_id] }),
          qc.invalidateQueries({ queryKey: ["musafir-workspace-pulse", activeOrg?.id] }),
        ]);

        if (autoSpeakRef.current && res?.message?.content && !res?.message?.error_notice) {
          const sentences: string[] = res.speech_sentences?.length
            ? res.speech_sentences
            : [res.message.content];
          await enqueueSpeech(
            sentences,
            (res.message.language as PreferredLanguage) || languageRef.current
          );
        } else if (!res?.message?.error_notice) {
          setStageState("ready");
        }
      } catch {
        setStageState("connection unavailable");
        setFriendlyNotice("I couldn't reach the TradeCheck assistant service right now. Please try again shortly.");
      }
    },
    [activeOrg?.id, askDocsMode, contextTxId, enqueueSpeech, input, qc, stageState, stopSpeechOutput]
  );

  const transcribeAndSendBlob = useCallback(
    async (audioBlob: Blob) => {
      if (!audioBlob || audioBlob.size < 256) {
        setStageState("ready");
        setFriendlyNotice("No clear speech was detected. Try speaking again or type your message.");
        return;
      }
      setStageState("processing");
      turnStartPerfRef.current = performance.now();

      try {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          const buf = new Uint8Array(await audioBlob.arrayBuffer());
          let bin = "";
          for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
          wsRef.current.send(
            JSON.stringify({
              type: "audio_turn",
              conversation_id: selectedConvIdRef.current,
              audio_b64: btoa(bin),
              mime_type: audioBlob.type || "audio/webm",
              preferred_language: languageRef.current,
              voice_language: "auto",
              context_transaction_id: contextTxId || null,
              speak: autoSpeakRef.current,
            })
          );
          return;
        }

        const form = new FormData();
        form.append("file", audioBlob, "speech.webm");
        form.append("language", languageRef.current);

        const token = typeof window !== "undefined" ? localStorage.getItem("tc_access_token") : null;
        const orgId = typeof window !== "undefined" ? localStorage.getItem("tc_org_id") : null;
        const doPost = (override?: string | null) =>
          fetch(`${API_BASE}/musafir/stt`, {
            method: "POST",
            headers: {
              ...(override ?? token ? { Authorization: `Bearer ${override ?? token}` } : {}),
              ...(orgId ? { "X-Organisation-Id": orgId } : {}),
            },
            body: form,
          });
        let resp = await doPost();
        if (resp.status === 401) {
          const refreshed = await refreshAccessToken();
          if (refreshed) resp = await doPost(refreshed);
        }
        if (!resp.ok) {
          setStageState("connection unavailable");
          setFriendlyNotice("Speech service couldn't respond right now. Please try again or type below.");
          return;
        }
        const stt = await resp.json();
        if (stt?.transcribed && stt?.text) {
          await sendTurn(stt.text, "voice");
        } else {
          setStageState("ready");
          setFriendlyNotice(stt?.user_message || "I didn't catch that clearly. Could you say it again?");
        }
      } catch {
        setStageState("connection unavailable");
        setFriendlyNotice("I'm having trouble connecting for voice input right now. Please try typing below.");
      }
    },
    [contextTxId, sendTurn]
  );

  const startMicRecording = useCallback(
    async (existingStream?: MediaStream) => {
      if (stageState === "speaking") {
        stopSpeechOutput(true);
      }
      setFriendlyNotice(null);
      setStageState("listening");

      const sess = new MicRecorderSession();
      micSessionRef.current = sess;
      const ok = await sess.start(
        continuousModeRef.current,
        {
          onVolume: (lvl, bands) => {
            setAudioEnergy(lvl);
            if (bands && bands.length === 24) setAudioBands(bands);
          },
          onComplete: (blob) => {
            setAudioBands(new Array(24).fill(0));
            setAudioEnergy(0);
            void transcribeAndSendBlob(blob);
          },
          onError: (friendlyMsg) => {
            setAudioBands(new Array(24).fill(0));
            setAudioEnergy(0);
            setStageState("ready");
            setFriendlyNotice(friendlyMsg);
          },
        },
        existingStream
      );
      if (!ok) micSessionRef.current = null;
    },
    [stageState, stopSpeechOutput, transcribeAndSendBlob]
  );

  startMicRecordingRef.current = (existingStream?: MediaStream) => {
    void startMicRecording(existingStream);
  };

  const handleMicToggle = () => {
    if (stageState === "listening") {
      micSessionRef.current?.stopAndEmit();
      micSessionRef.current = null;
    } else {
      void startMicRecording();
    }
  };

  const handleReplayMessage = useCallback(
    (msg: TurnMessage) => {
      stopSpeechOutput(false);
      const prevAuto = autoSpeakRef.current;
      autoSpeakRef.current = true;
      void enqueueSpeech(
        [msg.content],
        (msg.language as PreferredLanguage) || language
      ).finally(() => {
        autoSpeakRef.current = prevAuto;
      });
    },
    [enqueueSpeech, language, stopSpeechOutput]
  );

  const handleNewConversation = async () => {
    setFriendlyNotice(null);
    stopSpeechOutput(false);
    micSessionRef.current?.cancel();
    setStageState("ready");
    try {
      const conv = await apiFetch<any>("/musafir/conversations", {
        method: "POST",
        body: JSON.stringify({
          title: "New MUSAFIR Session",
          preferred_language: language,
          context_transaction_id: contextTxId || null,
        }),
      });
      setSelectedConvId(conv.id);
      await qc.invalidateQueries({ queryKey: ["musafir-convs", activeOrg?.id] });
    } catch {
      setStageState("connection unavailable");
      setFriendlyNotice("Couldn't start a fresh conversation right now. Please try again.");
    }
  };

  const handleDecideInlineApproval = async (approvalId: string, decision: "approve" | "reject") => {
    setFriendlyNotice(null);
    try {
      const res = await apiFetch<any>(`/approvals/${approvalId}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, decision_note: "Confirmed via MUSAFIR AI" }),
      });
      setApprovalStatusMap((prev) => ({
        ...prev,
        [approvalId]: res.execution_result || (decision === "approve" ? "Approved." : "Cancelled."),
      }));
      await qc.invalidateQueries({ queryKey: ["ops-approvals", activeOrg?.id] });
    } catch {
      setFriendlyNotice("Couldn't complete that confirmation right now. Check Operations Approvals or try again.");
    }
  };

  const activeLangOption =
    LANGUAGE_OPTIONS.find((o) => o.code === language) || LANGUAGE_OPTIONS[0];
  const latestAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const verificationStatus =
    latestAssistant?.verification_status ||
    pulseData?.verification_state?.status ||
    "not checked";

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-transparent text-[var(--tc-ink)]">
      {/* TOP BAR: Responsive on mobile (390px) with zero occlusion */}
      <header className="relative z-30 flex min-h-[60px] shrink-0 items-center justify-between gap-2 border-b border-[var(--tc-border)] bg-[var(--tc-surface)]/85 backdrop-blur-md px-3 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
          <Link
            href="/app"
            aria-label="Return to Dashboard"
            className="tc-chip inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[var(--tc-ink)] transition-colors hover:border-[var(--tc-teal)]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span className="hidden md:inline">Return to Dashboard</span>
          </Link>

          <div className="flex min-w-0 items-center gap-2">
            <span className="tc-chip inline-flex shrink-0 items-center whitespace-nowrap bg-[var(--tc-navy)] px-2.5 sm:px-3 py-1 text-[11px] font-semibold tracking-wide text-white">
              MUSAFIR AI
            </span>
          </div>

          <span
            className={`tc-chip hidden items-center gap-1.5 whitespace-nowrap border px-2.5 py-1 text-[11px] font-medium lg:inline-flex ${
              stageState === "connection unavailable"
                ? "border-[var(--tc-red)]/35 bg-[var(--tc-red-soft)] text-[var(--tc-red)]"
                : stageState === "speaking" || stageState === "listening"
                  ? "border-[var(--tc-blue)]/35 bg-[var(--tc-blue-soft)] text-[var(--tc-blue)]"
                  : "border-[var(--tc-green)]/30 bg-[var(--tc-green-soft)] text-[var(--tc-green)]"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                stageState === "connection unavailable"
                  ? "bg-[var(--tc-red)]"
                  : stageState === "speaking" || stageState === "listening"
                    ? "bg-[var(--tc-blue)]"
                    : "bg-[var(--tc-green)]"
              }`}
            />
            {stageState === "connection unavailable"
              ? "Unavailable"
              : stageState === "speaking"
                ? "Speaking"
                : stageState === "listening"
                  ? "Listening"
                  : wsConnected
                    ? "Ready · Live"
                    : "Ready"}
          </span>
        </div>

        {/* Right Header Controls */}
        <div className="relative flex shrink-0 items-center gap-1 sm:gap-2">
          {/* Language Selector */}
          <button
            type="button"
            onClick={() => {
              setShowLangMenu((v) => !v);
              setShowSettingsMenu(false);
            }}
            aria-expanded={showLangMenu}
            aria-label="Language Selector"
            className="tc-btn inline-flex min-h-[38px] items-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
          >
            <Languages className="h-4 w-4 shrink-0 text-[var(--tc-blue)]" />
            <span className="hidden sm:inline truncate max-w-[110px]">{activeLangOption.label}</span>
          </button>

          {showLangMenu && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowLangMenu(false)} />
              <div
                role="dialog"
                aria-label="Language Preference"
                className="tc-enter fixed right-3 top-[68px] z-50 max-h-[calc(100dvh-88px)] w-[min(calc(100vw-24px),320px)] overflow-y-auto rounded-[20px] border border-[var(--tc-border)] bg-[var(--tc-surface)] p-4 shadow-xl sm:right-28"
              >
                <div className="flex items-center justify-between border-b border-[var(--tc-border)] pb-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[var(--tc-ink)]">
                    Language Preference
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLangMenu(false)}
                    aria-label="Close language selector"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--tc-ink-muted)] hover:bg-[var(--tc-surface-subtle)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-3 space-y-1.5">
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => void handleSelectLanguage(opt.code)}
                      className={`tc-indic-safe flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                        language === opt.code
                          ? "border-[var(--tc-blue)] bg-[var(--tc-blue)] text-white"
                          : "border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div
                          className={`text-[10px] leading-relaxed ${
                            language === opt.code ? "text-white/85" : "text-[var(--tc-ink-muted)]"
                          }`}
                        >
                          {opt.hint}
                        </div>
                      </div>
                      {language === opt.code && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Settings Popover */}
          <button
            type="button"
            onClick={() => {
              setShowSettingsMenu((v) => !v);
              setShowLangMenu(false);
            }}
            aria-expanded={showSettingsMenu}
            aria-label="Musafir Settings"
            className="tc-btn inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-2.5 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
          >
            <Settings className="h-4 w-4 text-[var(--tc-blue)]" />
            <span className="hidden lg:inline">Settings</span>
          </button>

          {showSettingsMenu && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowSettingsMenu(false)} />
              <div
                role="dialog"
                aria-label="Consultation Settings"
                className="tc-enter fixed right-3 top-[68px] z-50 max-h-[calc(100dvh-88px)] w-[min(calc(100vw-24px),340px)] overflow-y-auto rounded-[20px] border border-[var(--tc-border)] bg-[var(--tc-surface)] p-4 shadow-xl sm:right-12"
              >
                <div className="flex items-center justify-between border-b border-[var(--tc-border)] pb-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--tc-ink)]">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--tc-blue)]" />
                    Consultation Settings
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSettingsMenu(false)}
                    aria-label="Close settings"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--tc-ink-muted)] hover:bg-[var(--tc-surface-subtle)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-3 space-y-3 text-xs">
                  {activeOrg && (
                    <div>
                      <label className="mb-1 flex items-center gap-1 font-semibold text-[var(--tc-ink)]">
                        <Building2 className="h-3.5 w-3.5 text-[var(--tc-blue)]" />
                        Active Organisation
                      </label>
                      <select
                        aria-label="Organisation"
                        value={activeOrg.id}
                        onChange={(e) => {
                          switchOrganisation(e.target.value);
                          qc.invalidateQueries();
                        }}
                        className="w-full min-h-[40px] rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-2.5 py-2 text-xs text-[var(--tc-ink)]"
                      >
                        {organisations.map((org) => (
                          <option key={org.id} value={org.id}>
                            {org.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block font-semibold text-[var(--tc-ink)]">
                      Focus Transaction
                    </label>
                    <select
                      aria-label="Focus Transaction"
                      value={contextTxId}
                      onChange={(e) => setContextTxId(e.target.value)}
                      className="w-full min-h-[40px] rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-2.5 py-2 text-xs text-[var(--tc-ink)]"
                    >
                      <option value="">All Organisation Workspace Records</option>
                      {transactions.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.reference_code} — {t.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-3 py-2">
                    <span className="font-medium text-[var(--tc-ink)]">Auto-Speak Replies</span>
                    <input
                      type="checkbox"
                      checked={autoSpeak}
                      onChange={(e) => {
                        setAutoSpeak(e.target.checked);
                        if (!e.target.checked) stopSpeechOutput(false);
                      }}
                    />
                  </label>

                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-3 py-2">
                    <span className="font-medium text-[var(--tc-ink)]">Hands-Free Voice Barge-In</span>
                    <input
                      type="checkbox"
                      checked={continuousMode}
                      onChange={(e) => setContinuousMode(e.target.checked)}
                    />
                  </label>

                  <div className="rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3 text-[11px] text-[var(--tc-ink-muted)] space-y-1">
                    <div>
                      <span className="font-medium text-[var(--tc-ink-body)]">Reasoning:</span>{" "}
                      {formatFriendlyProviderLabel("llm", statusInfo?.llm_provider)}
                    </div>
                    <div>
                      <span className="font-medium text-[var(--tc-ink-body)]">Voice:</span>{" "}
                      {formatFriendlyProviderLabel("tts", statusInfo?.tts_provider)}
                    </div>
                    <div>
                      <span className="font-medium text-[var(--tc-ink-body)]">Speech Input:</span>{" "}
                      {formatFriendlyProviderLabel("stt", statusInfo?.stt_provider)}
                    </div>
                    {lastTtfaMs !== null && <div className="tc-num">Response Latency: {lastTtfaMs} ms</div>}
                    {lastInterruptMs !== null && <div className="tc-num">Interrupt Stop: {lastInterruptMs} ms</div>}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowSettingsMenu(false);
                      setGeminiModalOpen(true);
                    }}
                    className="tc-btn w-full min-h-[40px] flex items-center justify-between gap-2 rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-3 py-2 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-teal)]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--tc-teal)]" />
                      AI Enrichment Preferences
                    </span>
                    <span className="text-[10px] font-semibold text-[var(--tc-teal)]">Configure</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Diagnostics Status Button */}
          <button
            type="button"
            onClick={() => setShowDiagnosticsModal(true)}
            aria-label="Open Musafir System Diagnostics"
            className="tc-btn inline-flex min-h-[38px] items-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-2.5 sm:px-3 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
          >
            <Activity
              className={`h-4 w-4 shrink-0 ${
                Object.values(diagnostics).some((d) => d.state === "error")
                  ? "text-[var(--tc-red)]"
                  : Object.values(diagnostics).some((d) => d.state === "warning")
                  ? "text-[var(--tc-amber)]"
                  : "text-[var(--tc-green)]"
              }`}
            />
            <span className="hidden lg:inline">Diagnostics</span>
          </button>

          {/* Toggle Secondary Intelligence Slide-Over Drawer */}
          <button
            type="button"
            onClick={() => setShowIntelPanel((v) => !v)}
            aria-expanded={showIntelPanel}
            aria-label="Toggle Intelligence Panel"
            className={`tc-btn inline-flex min-h-[38px] items-center gap-1.5 border px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              showIntelPanel
                ? "border-[var(--tc-navy)] bg-[var(--tc-navy)] text-white"
                : "border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
            }`}
          >
            {showIntelPanel ? (
              <PanelRightClose className="h-4 w-4 text-[var(--tc-teal-bright)]" />
            ) : (
              <PanelRightOpen className="h-4 w-4 text-[var(--tc-blue)]" />
            )}
            <span className="hidden sm:inline">Intelligence</span>
            {pulseData?.verification_state && (
              <span
                className={`hidden md:inline-flex tc-chip tc-num px-2 py-0.5 text-[10px] font-semibold ${
                  showIntelPanel
                    ? "bg-white/15 text-white"
                    : pulseData.verification_state.discrepancies_count > 0
                      ? "bg-[var(--tc-red-soft)] text-[var(--tc-red)]"
                      : "bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)]"
                }`}
              >
                {pulseData.verification_state.documents_count} Docs ·{" "}
                {pulseData.verification_state.discrepancies_count} Issues
              </span>
            )}
          </button>
        </div>
      </header>

      {/* BODY: Focused Conversational Stage (~70-75% centered column) + Slide-Over Intelligence Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <div className="mx-auto flex min-h-full w-full max-w-[920px] flex-1 flex-col gap-4">
            {/* Central Avatar / Voice Assistant Stage */}
            <div className="shrink-0">
              <VoiceAssistantStage
                stageState={stageState}
                verificationStatus={verificationStatus}
                liveState={liveState}
                liveNotice={liveNotice}
                micMuted={liveMicMuted}
                userAudioDetected={userAudioDetected}
                avatarMounted={avatarMounted}
                onMountStork={handleMountStork}
                onStartLive={() => void handleStartLive()}
                onStopLive={handleStopLive}
                onToggleMicMute={handleToggleLiveMicMute}
                onInterruptSpeech={handleInterruptLiveSpeech}
                onDiagnostic={handleDiagnostic}
              />
            </div>

            {/* Live Notice Strip (Sanitized user copy) */}
            {friendlyNotice && (
              <div
                role="status"
                className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--tc-amber)]/35 bg-[var(--tc-amber-soft)] px-4 py-2.5 text-xs text-[var(--tc-ink)]"
              >
                <span className="tc-indic-safe">{sanitizeUserMessageText(friendlyNotice)}</span>
                <button
                  type="button"
                  onClick={() => setFriendlyNotice(null)}
                  aria-label="Dismiss notice"
                  className="p-1 text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Conversation Panel with Collapsible Transcript Toggle */}
            <section
              aria-label="Conversation Transcript"
              className={`tc-card flex flex-col overflow-hidden ${showTranscript ? "min-h-[240px] flex-1" : "shrink-0"}`}
            >
              {/* Chat Header Bar: Replay, Transcript Toggle & + New Chat */}
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--tc-border)] bg-[var(--tc-surface)] px-5 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <h1 className="text-sm font-semibold text-[var(--tc-ink)]">Live Transcript &amp; Briefings</h1>
                  <span className="tc-chip hidden border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--tc-ink-muted)] sm:inline-flex">
                    {liveState === "connected" ? "Gemini Live (Orus)" : "Grounded Assistant"}
                  </span>
                </div>

                <div className="relative flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowTranscript((v) => !v)}
                    className="tc-btn inline-flex h-[34px] items-center gap-1 border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-2.5 text-xs font-medium text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)]"
                  >
                    {showTranscript ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    <span className="hidden sm:inline">{showTranscript ? "Collapse" : "Show"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleNewConversation()}
                    aria-label="New Conversation"
                    title="Start New Conversation"
                    className="tc-btn inline-flex h-[34px] items-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-3 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
                  >
                    <Plus className="h-3.5 w-3.5 text-[var(--tc-blue)]" />
                    <span>New Chat</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowChatMenu((v) => !v)}
                    aria-expanded={showChatMenu}
                    aria-label="Chat Actions"
                    title="Chat & Audio Options"
                    className="tc-btn inline-flex h-[34px] w-[34px] items-center justify-center border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)] hover:border-[var(--tc-blue)] hover:text-[var(--tc-ink)]"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>

                  {showChatMenu && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setShowChatMenu(false)} />
                      <div
                        role="menu"
                        aria-label="Chat Actions Menu"
                        className="absolute right-0 top-[40px] z-40 w-52 rounded-2xl border border-[var(--tc-border)] bg-[var(--tc-surface)] p-1.5 shadow-xl"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!latestAssistant}
                          onClick={() => {
                            if (latestAssistant) handleReplayMessage(latestAssistant);
                            setShowChatMenu(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--tc-ink)] hover:bg-[var(--tc-surface-subtle)] disabled:opacity-40"
                        >
                          <RotateCcw className="h-3.5 w-3.5 text-[var(--tc-blue)]" />
                          <span>Replay Last Reply</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            const next = !autoSpeak;
                            setAutoSpeak(next);
                            if (!next) stopSpeechOutput(false);
                            setShowChatMenu(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--tc-ink)] hover:bg-[var(--tc-surface-subtle)]"
                        >
                          {autoSpeak ? (
                            <Volume2 className="h-3.5 w-3.5 text-[var(--tc-blue)]" />
                          ) : (
                            <VolumeX className="h-3.5 w-3.5 text-[var(--tc-ink-muted)]" />
                          )}
                          <span>{autoSpeak ? "Mute Auto-Speak" : "Enable Auto-Speak"}</span>
                        </button>
                        {(stageState === "speaking" || stageState === "processing") && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              stopSpeechOutput(true);
                              setShowChatMenu(false);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[var(--tc-red)] hover:bg-[var(--tc-red-soft)]"
                          >
                            <Square className="h-3.5 w-3.5" />
                            <span>Interrupt Speech</span>
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Scrollable Feed (optional/collapsible) */}
              {showTranscript && (
              <div
                aria-live="polite"
                className="tc-scroll-contain flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6"
              >
                {[...messages, ...liveMessages].length === 0 ? (
                  <div className="my-auto flex flex-col items-center px-2 py-4 text-center">
                    <p className="text-base font-semibold tracking-tight text-[var(--tc-ink)]">
                      Ask Musafir about documents, discrepancies, customs, or shipments
                    </p>
                    <p className="tc-indic-safe mt-2 max-w-lg text-xs leading-relaxed text-[var(--tc-ink-muted)]">
                      Speak or type in English, हिंदी, ગુજરાતી, Hinglish, or Gujlish. Every check
                      reflects live workspace records.
                    </p>

                    {/* Empty Welcome State Suggestion Chips Only */}
                    <div className="mt-5 flex max-w-2xl flex-wrap justify-center gap-2.5">
                      {QUICK_PROMPTS[language].map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => void sendTurn(p, "text")}
                          className="tc-indic-safe max-w-full rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-4 py-2 text-left text-xs font-medium text-[var(--tc-ink-body)] transition-colors hover:border-[var(--tc-blue)] hover:bg-[var(--tc-blue-soft)]"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  [...messages, ...liveMessages].map((msg) => {
                    const isUser = msg.role === "user";
                    const cleanContent = sanitizeUserMessageText(msg.content);
                    const cleanUncertainty = sanitizeUserMessageText(msg.uncertainty_note);
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[min(92%,700px)] sm:max-w-[min(82%,700px)] rounded-[20px] px-5 py-3.5 text-sm sm:text-[14px] ${
                            isUser
                              ? "bg-[var(--tc-navy)] text-white shadow-sm"
                              : "border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-body)]"
                          }`}
                        >
                          <div className="tc-indic-safe whitespace-pre-wrap break-words leading-relaxed">
                            {cleanContent}
                          </div>

                          {/* Structured Turn Cards */}
                          {!isUser &&
                            Array.isArray(msg.intelligence_panel) &&
                            msg.intelligence_panel.length > 0 && (
                              <div className="mt-3.5 space-y-2.5">
                                {msg.intelligence_panel.map((card, cIdx) => (
                                  <div
                                    key={`${card.kind}-${cIdx}`}
                                    className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface)] p-3.5 text-xs"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-[var(--tc-ink)]">
                                        {card.title}
                                      </span>
                                    </div>

                                    {Array.isArray(card.checklist) && card.checklist.length > 0 && (
                                      <div className="mt-2.5 space-y-1.5">
                                        {card.checklist.map((row) => (
                                          <div
                                            key={row.document_type}
                                            className="flex items-center justify-between gap-2 rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-3 py-2 text-[11px]"
                                          >
                                            <span className="font-medium text-[var(--tc-ink)]">
                                              {row.document_type}
                                            </span>
                                            <span className="text-[var(--tc-ink-muted)]">
                                              {row.status} · {row.verification}
                                            </span>
                                          </div>
                                        ))}
                                        {card.cta_href && (
                                          <Link
                                            href={card.cta_href}
                                            className="mt-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--tc-blue)] hover:border-[var(--tc-blue)]"
                                          >
                                            <Upload className="h-3.5 w-3.5" />
                                            <span>{card.cta_label || "Upload Documents"}</span>
                                          </Link>
                                        )}
                                      </div>
                                    )}

                                    {card.metrics && !card.checklist && (
                                      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                        {card.metrics.map((m, mIdx) => (
                                          <div key={mIdx} className="text-[11px]">
                                            <span className="text-[var(--tc-ink-muted)]">{m.label}: </span>
                                            <span className="font-mono font-semibold text-[var(--tc-ink)]">
                                              {m.value}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}

                          {/* Inline Approval Action */}
                          {!isUser && msg.pending_approval_id && (
                            <div className="mt-3 rounded-xl border border-[var(--tc-amber)]/40 bg-[var(--tc-amber-soft)] p-3 text-xs">
                              <div className="font-semibold text-[var(--tc-ink)]">
                                Confirm Before Sending Externally
                              </div>
                              {approvalStatusMap[msg.pending_approval_id] ? (
                                <div className="mt-1 font-semibold text-[var(--tc-green)]">
                                  {approvalStatusMap[msg.pending_approval_id]}
                                </div>
                              ) : (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDecideInlineApproval(msg.pending_approval_id!, "approve")
                                    }
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[var(--tc-green)] px-3 py-1 text-xs font-semibold text-white hover:opacity-90"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Confirm &amp; Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDecideInlineApproval(msg.pending_approval_id!, "reject")
                                    }
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[var(--tc-red)]/35 bg-[var(--tc-surface)] px-3 py-1 text-xs font-semibold text-[var(--tc-red)] hover:bg-[var(--tc-red-soft)]"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                    Cancel
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Footer Metadata */}
                          {!isUser && (
                            <div className="mt-3 space-y-2 border-t border-[var(--tc-border)] pt-2.5 text-[11px] text-[var(--tc-ink-muted)]">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleReplayMessage(msg)}
                                  className="tc-chip tc-btn inline-flex min-h-[30px] items-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-2.5 py-0.5 font-medium text-[var(--tc-ink-body)] hover:border-[var(--tc-blue)] hover:text-[var(--tc-blue)]"
                                >
                                  <Volume2 className="h-3 w-3" />
                                  Replay
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(geminiByMsgId[msg.id]?.loading)}
                                  onClick={() => void handleEnrichMessageWithGemini(msg)}
                                  className="tc-chip tc-btn inline-flex min-h-[30px] items-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-2.5 py-0.5 font-medium text-[var(--tc-ink-body)] hover:border-[var(--tc-teal)] hover:text-[var(--tc-teal)] disabled:opacity-60"
                                >
                                  {geminiByMsgId[msg.id]?.loading ? (
                                    <Loader2 className="h-3 w-3 animate-spin text-[var(--tc-teal)]" />
                                  ) : (
                                    <Sparkles className="h-3 w-3 text-[var(--tc-teal)]" />
                                  )}
                                  <span>{geminiByMsgId[msg.id]?.loading ? "Enriching..." : "Deep Insight"}</span>
                                </button>
                                {msg.citations?.map((c, idx) => (
                                  <span
                                    key={idx}
                                    className="tc-chip inline-flex min-h-[28px] items-center border border-[var(--tc-border)] bg-[var(--tc-surface)] px-2.5 py-0.5 font-medium text-[var(--tc-ink-muted)]"
                                  >
                                    {typeof c === "string" ? c : c.source}
                                  </span>
                                ))}
                              </div>
                              {geminiByMsgId[msg.id]?.loading && (
                                <div className="space-y-1.5 rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface)] p-3">
                                  <div className="tc-skeleton h-3 w-1/3 rounded" />
                                  <div className="tc-skeleton h-3 w-5/6 rounded" />
                                  <div className="tc-skeleton h-3 w-2/3 rounded" />
                                </div>
                              )}
                              {!geminiByMsgId[msg.id]?.loading && geminiByMsgId[msg.id]?.data && (
                                <div className="rounded-xl border border-[var(--tc-teal)]/25 bg-[var(--tc-surface)] p-3 text-xs text-[var(--tc-ink-body)] space-y-1.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="tc-chip border border-[var(--tc-teal)]/30 bg-[var(--tc-teal-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--tc-teal)]">
                                      {geminiByMsgId[msg.id]?.data?.sourceBadge}
                                    </span>
                                    {geminiByMsgId[msg.id]?.data?.errorNotice && (
                                      <button
                                        type="button"
                                        onClick={() => void handleEnrichMessageWithGemini(msg)}
                                        className="text-[11px] font-semibold text-[var(--tc-teal)] hover:underline"
                                      >
                                        Retry
                                      </button>
                                    )}
                                  </div>
                                  {geminiByMsgId[msg.id]?.data?.errorNotice && (
                                    <p className="text-[11px] text-[var(--tc-ink-muted)]">
                                      {sanitizeUserMessageText(geminiByMsgId[msg.id]?.data?.errorNotice)}
                                    </p>
                                  )}
                                  <p className="tc-indic-safe whitespace-pre-wrap break-words leading-relaxed">
                                    {geminiByMsgId[msg.id]?.data?.markdown}
                                  </p>
                                </div>
                              )}
                              {cleanUncertainty && (
                                <p className="text-[11px] text-[var(--tc-ink-muted)]">
                                  {cleanUncertainty}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={transcriptEndRef} />
              </div>
              )}
            </section>

            {/* SIMPLIFIED COMPOSER BAR: Mic + Ask Docs Mode Pill + Text Input + Send */}
            <div className="tc-card shrink-0 p-2.5 sm:p-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendTurn(undefined, "text");
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => setAskDocsMode((v) => !v)}
                  aria-pressed={askDocsMode}
                  title="Toggle grounded Ask Your Documents mode (cites document pages & discrepancies)"
                  className={`tc-btn inline-flex h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    askDocsMode
                      ? "border-[var(--tc-teal)] bg-[var(--tc-teal-soft)] text-[var(--tc-teal)]"
                      : "border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)] hover:border-[var(--tc-teal)]"
                  }`}
                >
                  <FileSearch className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Ask Docs</span>
                </button>
                <button
                  type="button"
                  onClick={handleMicToggle}
                  aria-label={stageState === "listening" ? "Stop Recording" : "Start Speaking"}
                  title={stageState === "listening" ? "Stop Recording" : "Speak"}
                  className={`tc-btn inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border transition-colors ${
                    stageState === "listening"
                      ? "border-[var(--tc-blue-sky)] bg-[var(--tc-blue-sky)] text-white tc-mic-pulse"
                      : "border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] text-[var(--tc-ink)] hover:border-[var(--tc-blue)] hover:text-[var(--tc-blue)]"
                  }`}
                >
                  {stageState === "listening" ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>

                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  aria-label="Ask Musafir a trade question"
                  placeholder={
                    language === "hinglish"
                      ? "Hinglish mein poochhiye (shipment, invoice, customs)..."
                      : language === "gujlish"
                        ? "Gujlish ma puchho (shipment, GST, documents)..."
                        : "Ask Musafir in English, हिंदी, ગુજરાતી, Hinglish, or Gujlish..."
                  }
                  className="tc-indic-safe h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-4 text-sm text-[var(--tc-ink)] placeholder:text-[var(--tc-ink-muted)] focus:border-[var(--tc-blue)] focus:bg-[var(--tc-surface)] focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={stageState === "processing" || !input.trim()}
                  aria-label="Send message"
                  className="tc-btn inline-flex h-[44px] shrink-0 items-center justify-center gap-1.5 bg-[var(--tc-blue)] px-4 text-xs font-semibold text-white hover:bg-[var(--tc-navy)] disabled:opacity-45"
                >
                  {stageState === "processing" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </div>
          </div>
        </main>

        {/* Secondary Collapsible Intelligence Slide-Over Drawer */}
        <IntelligenceDrawerPanel
          pulse={pulseData}
          isLoading={pulseLoading}
          isOpen={showIntelPanel}
          onCloseMobile={() => setShowIntelPanel(false)}
        />
      </div>

      <GeminiSettingsModal open={geminiModalOpen} onClose={() => setGeminiModalOpen(false)} />

      {/* 9-Subsystem Real-Time Diagnostics Modal */}
      {showDiagnosticsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Musafir Real-Time Diagnostics"
          className="fixed inset-0 z-[75] flex items-center justify-center bg-[#0F1D33]/45 backdrop-blur-sm p-4"
          onClick={() => setShowDiagnosticsModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[22px] border border-[var(--tc-border)] bg-white p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--tc-border)] pb-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--tc-ink)]">Musafir Live Diagnostics</h2>
                <p className="text-[11px] text-[var(--tc-ink-muted)] mt-0.5">
                  Verified state for each voice, WebGL, SDK, and Gemini pipeline component
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDiagnosticsModal(false)}
                aria-label="Close diagnostics"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--tc-ink-muted)] hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
              {Object.values(diagnostics).map((entry) => (
                <div
                  key={entry.key}
                  className="flex items-start justify-between gap-3 rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--tc-ink)]">{entry.label}</p>
                    <p className="text-[11px] text-[var(--tc-ink-muted)] mt-0.5 break-words">{entry.detail}</p>
                  </div>
                  <span
                    className={`tc-chip shrink-0 border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      entry.state === "ok"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : entry.state === "error"
                        ? "border-red-200 bg-red-50 text-red-700"
                        : entry.state === "warning" || entry.state === "checking"
                        ? "border-amber-200 bg-amber-50 text-amber-800"
                        : "border-slate-200 bg-white text-slate-500"
                    }`}
                  >
                    {entry.state}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
