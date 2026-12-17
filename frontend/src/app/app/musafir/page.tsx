"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Languages,
  Loader2,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Radio,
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
import { useTavusDailyAvatar } from "@/lib/useTavusDailyAvatar";
import { API_BASE, BACKEND_ORIGIN, apiFetch, refreshAccessToken } from "@/lib/api";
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
  const [showIntelPanel, setShowIntelPanel] = useState(true);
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

  // Replaceable Avatar Adapter State
  const adapterRef = useRef<IAvatarProviderAdapter>(new VoiceOrbFallbackAdapter());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [avatarDisclosure, setAvatarDisclosure] = useState<string>(
    "External digital human credentials not configured — audio waveform active."
  );
  const [retryCountdownSec, setRetryCountdownSec] = useState<number | null>(null);
  const retryAttemptRef = useRef(0);

  const handleTavusSpeakingChange = useCallback((speaking: boolean) => {
    setStageState((prev) => {
      if (speaking) return "speaking";
      return prev === "speaking" ? "ready" : prev;
    });
  }, []);

  const handleTavusUtterance = useCallback(
    (role: "user" | "assistant", text: string) => {
      const orgId = activeOrg?.id;
      const convId = selectedConvIdRef.current;
      if (!orgId || !convId || !text.trim()) return;
      qc.setQueryData<TurnMessage[]>(["musafir-msgs", orgId, convId], (prev = []) => {
        const tail = prev[prev.length - 1];
        if (tail && tail.role === role && tail.content.trim() === text.trim()) {
          return prev;
        }
        return [
          ...prev,
          {
            id: `tavus-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            role,
            language: languageRef.current,
            content: text.trim(),
            provider_used: "tavus_cvi",
          },
        ];
      });
    },
    [activeOrg?.id, qc]
  );

  const tavus = useTavusDailyAvatar({
    autoConnect: true,
    speakerMuted: !autoSpeak,
    onReplicaSpeakingChange: handleTavusSpeakingChange,
    onUtterance: handleTavusUtterance,
  });
  const tavusConnectedRef = useRef(false);
  const tavusEchoRef = useRef<(text: string) => boolean>(() => false);
  tavusConnectedRef.current = tavus.status === "connected" && tavus.remoteVideoReady;
  tavusEchoRef.current = tavus.echoSpeech;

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

  // Responsive collapse default on smaller screens
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setShowIntelPanel(false);
    }
  }, []);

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
      fallbackMarkdown: `Verified Ledger Advisory (${activeOrg?.name || "Workspace"}):\n• Review the flagged clauses against Commercial Invoice, Packing List, and Bill of Lading before AD Bank / ICEGATE submission.\n• Open Transactions or LC Intelligence to verify unit-price, HS 8-digit classification, and port-of-discharge match.\n• Add a browser-local Gemini API key in Settings to generate live custom legal/compliance commentary.`,
    });
    setGeminiByMsgId((prev) => ({ ...prev, [msg.id]: { loading: false, data: res } }));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowLangMenu(false);
        setShowSettingsMenu(false);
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

  const playNextInQueue = useCallback(() => {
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
  }, [stopSpeechOutput]);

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
      const queryText = (overrideText ?? input).trim();
      if (!queryText) return;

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
    [activeOrg?.id, contextTxId, enqueueSpeech, input, qc, stageState, stopSpeechOutput]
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
      {/* TOP BAR: Return to Dashboard + MUSAFIR AI + Status + EN/HI/GU + Settings + Intelligence */}
      <header className="relative z-30 flex min-h-[60px] shrink-0 items-center justify-between gap-2 border-b border-[var(--tc-border)] bg-[var(--tc-surface)]/85 backdrop-blur-md px-3 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link
            href="/app"
            aria-label="Return to Dashboard"
            className="tc-chip inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--tc-ink)] transition-colors hover:border-[var(--tc-teal)]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span className="hidden md:inline">Return to Dashboard</span>
          </Link>

          <div className="flex min-w-0 items-center gap-2">
            <span className="tc-chip inline-flex shrink-0 items-center whitespace-nowrap bg-[var(--tc-navy)] px-3 py-1 text-[11px] font-semibold tracking-wide text-white">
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
            className="tc-btn inline-flex min-h-[40px] max-w-[140px] items-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-blue)] sm:max-w-none"
          >
            <Languages className="h-4 w-4 shrink-0 text-[var(--tc-blue)]" />
            <span className="truncate">{activeLangOption.label}</span>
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

                  <div className="rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-2.5 text-[11px] text-[var(--tc-ink-muted)] space-y-0.5">
                    <div>LLM: {statusInfo?.llm_provider || "deterministic_workspace_engine"}</div>
                    <div>Voice: {statusInfo?.tts_provider || "edge_indian_neural"}</div>
                    <div>STT: {statusInfo?.stt_provider || "local_faster_whisper"}</div>
                    {lastTtfaMs !== null && <div>Measured TTFA: {lastTtfaMs} ms</div>}
                    {lastInterruptMs !== null && <div>Measured Interrupt Stop: {lastInterruptMs} ms</div>}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowSettingsMenu(false);
                      setGeminiModalOpen(true);
                    }}
                    className="tc-btn w-full min-h-[40px] flex items-center justify-between gap-2 rounded-lg border border-[var(--tc-teal)]/35 bg-[var(--tc-teal-soft)] px-3 py-2 text-xs font-semibold text-[var(--tc-navy)] hover:border-[var(--tc-teal)]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--tc-teal)]" />
                      Optional Gemini API Key
                    </span>
                    <span className="font-mono text-[10px] text-[var(--tc-teal)]">Configure</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Toggle Secondary Intelligence Panel */}
          <button
            type="button"
            onClick={() => setShowIntelPanel((v) => !v)}
            aria-expanded={showIntelPanel}
            aria-label="Toggle Intelligence Panel"
            className={`tc-btn inline-flex min-h-[40px] items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold transition-colors ${
              showIntelPanel
                ? "border-[var(--tc-blue)] bg-[var(--tc-blue-soft)] text-[var(--tc-navy)]"
                : "border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
            }`}
          >
            {showIntelPanel ? (
              <PanelRightClose className="h-4 w-4 text-[var(--tc-blue)]" />
            ) : (
              <PanelRightOpen className="h-4 w-4 text-[var(--tc-blue)]" />
            )}
            <span className="hidden sm:inline">Intelligence</span>
          </button>
        </div>
      </header>

      {/* BODY: Main Central Consultation Stage + Secondary Collapsible Intelligence Panel */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden p-3 sm:p-5">
          {/* Central Avatar / Voice Assistant Stage */}
          <div className="shrink-0">
            <VoiceAssistantStage
              stageState={stageState}
              adapter={adapterRef.current}
              videoReady={videoReady}
              videoRef={videoRef}
              audioBands={audioBands}
              audioEnergy={audioEnergy}
              avatarDisclosure={tavus.status === "fallback" ? tavus.statusNote : avatarDisclosure}
              retryCountdownSec={retryCountdownSec}
              onRetryAvatar={() => void connectAvatarSession()}
              verificationStatus={verificationStatus}
              tavusStatus={tavus.status}
              tavusRemoteVideoReady={tavus.remoteVideoReady}
              tavusMicMuted={tavus.micMuted}
              tavusAudioBlocked={tavus.audioBlocked}
              tavusError={tavus.error}
              tavusVideoRef={tavus.remoteVideoRef}
              tavusAudioRef={tavus.remoteAudioRef}
              onSyncTavusMedia={() => {
                tavus.syncVideoElement();
                tavus.syncAudioElement();
              }}
              onStartTavus={() => void tavus.startConversation()}
              onEndTavus={() => void tavus.endConversation()}
              onToggleTavusMute={() => void tavus.toggleMute()}
              onUnlockTavusAudio={tavus.unlockAudio}
            />
          </div>

          {/* Live Notice Strip */}
          {friendlyNotice && (
            <div
              role="status"
              className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#D99A32]/40 bg-amber-50 px-3.5 py-2 text-xs text-[#172B3A]"
            >
              <span>{friendlyNotice}</span>
              <button
                type="button"
                onClick={() => setFriendlyNotice(null)}
                aria-label="Dismiss notice"
                className="p-1 text-[#667789] hover:text-[#172B3A]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Concise Live Transcript & Structured Response Feed */}
          <div
            aria-live="polite"
            aria-label="Conversation Transcript"
            className="tc-card tc-scroll-contain mt-3 flex min-h-[160px] lg:flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-5"
          >
            {messages.length === 0 ? (
              <div className="my-auto flex flex-col items-center py-2 text-center">
                <p className="text-sm font-semibold text-[var(--tc-ink)]">
                  Ask Musafir about documents, discrepancies, customs, or shipments
                </p>
                <p className="tc-indic-safe mt-1.5 max-w-lg text-xs text-[var(--tc-ink-muted)]">
                  Speak or type in English, हिंदी, ગુજરાતી, Hinglish, or Gujlish. Every verification
                  check reflects real uploaded workspace documents.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === "user";
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[min(92%,720px)] sm:max-w-[min(82%,720px)] rounded-[20px] px-4 py-3 text-sm sm:text-[14px] ${
                        isUser
                          ? "bg-[var(--tc-navy)] text-white shadow-sm"
                          : "border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-body)]"
                      }`}
                    >
                      <div className="tc-indic-safe whitespace-pre-wrap break-words">{msg.content}</div>

                      {/* Structured Turn Cards (Document Checklist / Discrepancies / Shipments) */}
                      {!isUser &&
                        Array.isArray(msg.intelligence_panel) &&
                        msg.intelligence_panel.length > 0 && (
                          <div className="mt-3 space-y-2">
                            {msg.intelligence_panel.map((card, cIdx) => (
                              <div
                                key={`${card.kind}-${cIdx}`}
                                className="rounded-xl border border-[#DFE6ED] bg-[#FFFFFF] p-3 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-[#173B57]">{card.title}</span>
                                  {card.is_demo && (
                                    <span className="rounded bg-[#EAF3FA] px-1.5 py-0.5 text-[10px] font-bold text-[#1769AA]">
                                      DEMO
                                    </span>
                                  )}
                                </div>

                                {Array.isArray(card.checklist) && card.checklist.length > 0 && (
                                  <div className="mt-2 space-y-1.5">
                                    {card.checklist.map((row) => (
                                      <div
                                        key={row.document_type}
                                        className="flex items-center justify-between rounded-lg border border-[#DFE6ED] bg-[#F5F7FA] px-2.5 py-1.5 text-[11px]"
                                      >
                                        <span className="font-semibold text-[#172B3A]">
                                          {row.document_type}
                                        </span>
                                        <span className="text-[#667789]">
                                          {row.status} · {row.verification}
                                        </span>
                                      </div>
                                    ))}
                                    {card.cta_href && (
                                      <Link
                                        href={card.cta_href}
                                        className="mt-2 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1769AA] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#173B57]"
                                      >
                                        <Upload className="h-3.5 w-3.5" />
                                        <span>{card.cta_label || "Upload Documents"}</span>
                                      </Link>
                                    )}
                                  </div>
                                )}

                                {card.metrics && !card.checklist && (
                                  <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
                                    {card.metrics.map((m, mIdx) => (
                                      <div key={mIdx} className="text-[11px]">
                                        <span className="text-[#667789]">{m.label}: </span>
                                        <span className="font-mono font-semibold text-[#172B3A]">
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
                        <div className="mt-2.5 rounded-xl border border-[#D99A32]/50 bg-amber-50 p-2.5 text-xs">
                          <div className="font-bold text-[#172B3A]">
                            Confirm Before Sending Externally
                          </div>
                          {approvalStatusMap[msg.pending_approval_id] ? (
                            <div className="mt-1 font-semibold text-[#21865B]">
                              {approvalStatusMap[msg.pending_approval_id]}
                            </div>
                          ) : (
                            <div className="mt-1.5 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDecideInlineApproval(msg.pending_approval_id!, "approve")
                                }
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#21865B] px-3 py-1 text-xs font-semibold text-white hover:opacity-90"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Confirm &amp; Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDecideInlineApproval(msg.pending_approval_id!, "reject")
                                }
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#D85D5D]/40 bg-white px-3 py-1 text-xs font-semibold text-[#D85D5D] hover:bg-red-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Footer Metadata: Replay Chip + Enrich with Gemini + Verification State + Source Pills */}
                      {!isUser && (
                        <div className="mt-3 space-y-2 border-t border-[var(--tc-border)] pt-2.5 text-[11px] text-[var(--tc-ink-muted)]">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleReplayMessage(msg)}
                              className="tc-chip tc-btn inline-flex min-h-[34px] items-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3 py-1 font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-blue)] hover:text-[var(--tc-blue)]"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              Replay
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(geminiByMsgId[msg.id]?.loading)}
                              onClick={() => void handleEnrichMessageWithGemini(msg)}
                              className="tc-chip tc-btn inline-flex min-h-[34px] items-center gap-1.5 border border-[var(--tc-teal)]/35 bg-[var(--tc-teal-soft)] px-3 py-1 font-semibold text-[var(--tc-navy)] hover:border-[var(--tc-teal)] disabled:opacity-60"
                            >
                              {geminiByMsgId[msg.id]?.loading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--tc-teal)]" />
                              ) : (
                                <Sparkles className="h-3.5 w-3.5 text-[var(--tc-teal)]" />
                              )}
                              <span>{geminiByMsgId[msg.id]?.loading ? "Enriching..." : "Enrich with Gemini"}</span>
                            </button>
                            {msg.verification_status && (
                              <span className="tc-chip inline-flex min-h-[32px] items-center bg-[var(--tc-blue-soft)] border border-[var(--tc-blue)]/25 px-3 py-1 font-semibold text-[var(--tc-navy)]">
                                Status: {msg.verification_status}
                              </span>
                            )}
                            {msg.citations?.map((c, idx) => (
                              <span
                                key={idx}
                                className="tc-chip inline-flex min-h-[32px] items-center border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3 py-1 font-medium text-[var(--tc-ink-body)]"
                              >
                                Source: {typeof c === "string" ? c : c.source}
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
                                    Retry Gemini
                                  </button>
                                )}
                              </div>
                              {geminiByMsgId[msg.id]?.data?.errorNotice && (
                                <p className="text-[11px] text-[#78500D]">
                                  {geminiByMsgId[msg.id]?.data?.errorNotice}
                                </p>
                              )}
                              <p className="tc-indic-safe whitespace-pre-wrap break-words leading-relaxed">
                                {geminiByMsgId[msg.id]?.data?.markdown}
                              </p>
                            </div>
                          )}
                          {msg.uncertainty_note && (
                            <p className="text-[11px] italic text-[var(--tc-ink-muted)]">
                              Note: {msg.uncertainty_note}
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

          {/* FLOATING COMPOSER BAR + SUGGESTION CHIPS */}
          <div className="tc-card mt-3 shrink-0 p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleMicToggle}
                aria-label={stageState === "listening" ? "Stop Recording" : "Start Speaking"}
                className={`tc-btn inline-flex h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 px-4 text-xs font-semibold text-white ${
                  stageState === "listening"
                    ? "bg-[var(--tc-blue-sky)] tc-mic-pulse"
                    : "bg-[var(--tc-blue)] hover:bg-[var(--tc-navy)]"
                }`}
              >
                {stageState === "listening" ? (
                  <>
                    <MicOff className="h-4 w-4" />
                    <span className="hidden sm:inline">Stop</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" />
                    <span className="hidden sm:inline">Speak</span>
                  </>
                )}
              </button>

              {(stageState === "speaking" || stageState === "processing") && (
                <button
                  type="button"
                  onClick={() => stopSpeechOutput(true)}
                  aria-label="Interrupt Musafir"
                  className="tc-btn inline-flex h-[44px] shrink-0 items-center gap-1.5 border border-[var(--tc-red)]/40 bg-[var(--tc-red-soft)] px-3 text-xs font-semibold text-[var(--tc-red)]"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Interrupt</span>
                </button>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendTurn(undefined, "text");
                }}
                className="flex min-w-0 flex-1 items-center gap-2"
              >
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
                  className="tc-indic-safe h-[44px] min-w-0 w-full rounded-[12px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-3.5 text-sm text-[var(--tc-ink)] focus:border-[var(--tc-blue)] focus:bg-[var(--tc-surface)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={stageState === "processing" || !input.trim()}
                  aria-label="Send message"
                  className="tc-btn inline-flex h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 bg-[var(--tc-navy)] px-4 text-xs font-semibold text-white hover:bg-[var(--tc-navy-700)] disabled:opacity-45"
                >
                  {stageState === "processing" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>

              <button
                type="button"
                onClick={() => latestAssistant && handleReplayMessage(latestAssistant)}
                disabled={!latestAssistant}
                aria-label="Replay Last Response"
                title="Replay Last Response"
                className="tc-btn inline-flex h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-blue)] disabled:opacity-40"
              >
                <RotateCcw className="h-4 w-4 text-[var(--tc-blue)]" />
                <span className="hidden md:inline">Replay</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !autoSpeak;
                  setAutoSpeak(next);
                  if (!next) stopSpeechOutput(false);
                }}
                aria-label={autoSpeak ? "Mute Voice" : "Unmute Voice"}
                className={`tc-btn inline-flex h-[44px] min-w-[44px] shrink-0 items-center justify-center border px-3 text-xs font-semibold ${
                  autoSpeak
                    ? "border-[var(--tc-blue)]/35 bg-[var(--tc-blue-soft)] text-[var(--tc-navy)]"
                    : "border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)]"
                }`}
              >
                {autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={() => void handleNewConversation()}
                aria-label="New Conversation"
                title="Start New Conversation"
                className="tc-btn inline-flex h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-blue)]"
              >
                <Plus className="h-4 w-4 text-[var(--tc-blue)]" />
                <span className="hidden xl:inline">New Chat</span>
              </button>
            </div>

            {/* Suggestion Chips */}
            <div className="mt-3 flex flex-wrap gap-2">
              {QUICK_PROMPTS[language].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void sendTurn(p, "text")}
                  className="tc-indic-safe rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-3.5 py-1.5 text-left text-xs font-medium text-[var(--tc-ink-body)] hover:border-[var(--tc-blue)] hover:bg-[var(--tc-blue-soft)] transition-colors max-w-full"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </main>

        {/* Secondary Collapsible Intelligence Panel (Desktop Sidebar / Mobile Bottom Sheet) */}
        <IntelligenceDrawerPanel
          pulse={pulseData}
          isLoading={pulseLoading}
          isOpen={showIntelPanel}
          onCloseMobile={() => setShowIntelPanel(false)}
        />
      </div>

      <GeminiSettingsModal open={geminiModalOpen} onClose={() => setGeminiModalOpen(false)} />
    </div>
  );
}
