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
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Plus,
  Radio,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from "lucide-react";
import { MusafirAvatarCanvas } from "@/components/musafir/MusafirAvatarCanvas";
import { API_BASE, BACKEND_ORIGIN, apiFetch, refreshAccessToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  AvatarExpression,
  AvatarState,
  BargeInMonitor,
  LipSyncDriver,
  MicRecorderSession,
  VisemeCue,
} from "@/lib/musafirVoiceRig";

interface IntelligenceCard {
  kind: string;
  title: string;
  tone: "ok" | "warn" | "critical" | "info";
  href: string;
  metrics: { label: string; value: string }[];
}

type ResponseLanguage = "en" | "hinglish" | "gujlish";
type LangCode = "auto" | "en" | "hi" | "gu" | "hinglish" | "gujlish";

const RESPONSE_LANGUAGE_OPTIONS: {
  code: ResponseLanguage;
  label: string;
  shortLabel: string;
  hint: string;
}[] = [
  {
    code: "en",
    label: "English",
    shortLabel: "English",
    hint: "Respond in crisp Indian/international trade English",
  },
  {
    code: "hinglish",
    label: "हिंदी + English (Hinglish)",
    shortLabel: "Hinglish",
    hint: "Natural Hindi + English trade conversation",
  },
  {
    code: "gujlish",
    label: "ગુજરાતી + English (Gujlish)",
    shortLabel: "Gujlish",
    hint: "Natural Gujarati + English trade conversation",
  },
];

const LANG_BADGE_NAMES: Record<string, string> = {
  auto: "Auto Detect",
  en: "English",
  hi: "हिंदी",
  gu: "ગુજરાતી",
  hinglish: "Hinglish",
  gujlish: "Gujlish",
  mixed: "Code-Mixed",
};

const QUICK_PROMPTS: Record<ResponseLanguage, string[]> = {
  en: [
    "Where is my latest shipment?",
    "Show me overdue invoices",
    "Check my pending document discrepancies",
    "Give me an update on my transactions",
  ],
  hinglish: [
    "Mera shipment abhi tak port pe kyu nahi aaya?",
    "Mujhe HS code aur import duty check karni hai.",
    "Can you check karo ki mera payment release hua ya nahi?",
    "Bhai, iska customs clearance complete hua ke nahi?",
  ],
  gujlish: [
    "Aa invoice ma GST calculation sachu che?",
    "Mare China mathi India ma goods import karva che.",
    "Maru payment release thayu ke baaki chhe?",
    "Mara trade no aaj no update aapo.",
  ],
};

interface QueuedChunk {
  text: string;
  language: LangCode;
  audio_b64?: string | null;
  content_type?: string;
  visemes?: VisemeCue[];
  duration_ms?: number;
  voice_unavailable?: boolean;
  user_notice?: string;
}

export default function MusafirStudioPage() {
  const { activeOrg, organisations, switchOrganisation } = useAuth();
  const qc = useQueryClient();

  const [language, setLanguage] = useState<ResponseLanguage>("en");
  const [showLangSettings, setShowLangSettings] = useState(false);
  const [detectedStyleLabel, setDetectedStyleLabel] = useState<string | null>(null);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [contextTxId, setContextTxId] = useState<string>("");
  const [input, setInput] = useState("");
  const [liveUserUtterance, setLiveUserUtterance] = useState("");
  const [avatarState, setAvatarState] = useState<AvatarState>("idle");
  const [expression, setExpression] = useState<AvatarExpression>("attentive");
  const [intelligenceCards, setIntelligenceCards] = useState<IntelligenceCard[]>([]);
  const [micVolume, setMicVolume] = useState(0);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [continuousMode, setContinuousMode] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);
  const [friendlyNotice, setFriendlyNotice] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [approvalStatusMap, setApprovalStatusMap] = useState<Record<string, string>>({});

  const lipSyncRef = useRef<LipSyncDriver | null>(null);
  if (!lipSyncRef.current && typeof window !== "undefined") {
    lipSyncRef.current = new LipSyncDriver();
  }

  const micSessionRef = useRef<MicRecorderSession | null>(null);
  const bargeInRef = useRef<BargeInMonitor | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const playbackQueueRef = useRef<QueuedChunk[]>([]);
  const isPlayingQueueRef = useRef(false);
  const pendingApprovalEndStateRef = useRef(false);
  const continuousModeRef = useRef(continuousMode);
  const languageRef = useRef(language);
  const autoSpeakRef = useRef(autoSpeak);
  const expressionRef = useRef(expression);
  const selectedConvIdRef = useRef(selectedConvId);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  continuousModeRef.current = continuousMode;
  languageRef.current = language;
  autoSpeakRef.current = autoSpeak;
  expressionRef.current = expression;
  selectedConvIdRef.current = selectedConvId;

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

  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("tc_musafir_resp_lang");
      if (stored === "en" || stored === "hinglish" || stored === "gujlish") {
        setLanguage(stored);
      }
    }
  }, []);

  useEffect(() => {
    const srv = prefInfo?.preferred_language;
    if (srv === "en" || srv === "hinglish" || srv === "gujlish") {
      setLanguage(srv);
      if (typeof window !== "undefined") {
        localStorage.setItem("tc_musafir_resp_lang", srv);
      }
    }
  }, [prefInfo?.preferred_language]);

  const handleSelectResponseLanguage = useCallback(async (nextLang: ResponseLanguage) => {
    setLanguage(nextLang);
    setShowLangSettings(false);
    if (typeof window !== "undefined") {
      localStorage.setItem("tc_musafir_resp_lang", nextLang);
    }
    try {
      await apiFetch("/musafir/preferences", {
        method: "PATCH",
        body: JSON.stringify({ preferred_language: nextLang }),
      });
    } catch {
      // Keep optimistic UI language; non-blocking if preference sync retries later
    }
  }, []);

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
    if (!selectedConvId && conversations.length > 0) {
      setSelectedConvId(conversations[0].id);
    }
  }, [conversations, selectedConvId]);

  const { data: messages = [] } = useQuery<any[]>({
    queryKey: ["musafir-msgs", activeOrg?.id, selectedConvId],
    queryFn: () => apiFetch(`/musafir/conversations/${selectedConvId}/messages`),
    enabled: Boolean(activeOrg && selectedConvId),
  });

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, showDrawer]);

  const getViseme = useCallback(() => {
    if (!lipSyncRef.current) {
      return {
        aperture: 0,
        lipClose: 1,
        funnel: 0,
        pucker: 0,
        spread: 0.04,
        round: 0,
        energy: 0,
        smile: 0.14,
        browBias: 0.1,
        visemeCode: "sil",
      };
    }
    return lipSyncRef.current.sample(avatarState, expressionRef.current);
  }, [avatarState]);

  const stopSpeechOutput = useCallback((markInterrupted = false) => {
    bargeInRef.current?.stop();
    playbackQueueRef.current = [];
    isPlayingQueueRef.current = false;
    lipSyncRef.current?.stop();

    if (audioElRef.current) {
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
      audioElRef.current = null;
    }

    if (markInterrupted) {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "interrupt" }));
      }
      setAvatarState("interrupted");
      setTimeout(() => {
        setAvatarState((curr) => (curr === "interrupted" ? "idle" : curr));
      }, 600);
    } else {
      setAvatarState((curr) => (curr === "speaking" ? "idle" : curr));
    }
  }, []);

  const startMicRecordingRef = useRef<(existingStream?: MediaStream) => void>(() => {});

  const playNextInQueue = useCallback(() => {
    if (isPlayingQueueRef.current) return;
    const next = playbackQueueRef.current.shift();
    if (!next) {
      bargeInRef.current?.stop();
      lipSyncRef.current?.stop();
      setAvatarState("idle");
      if (continuousModeRef.current && !pendingApprovalEndStateRef.current) {
        setTimeout(() => {
          startMicRecordingRef.current();
        }, 320);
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
    setAvatarState("speaking");

    // In Hands-Free mode, start live AEC speech interruption detector while MUSAFIR talks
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
      lipSyncRef.current?.attachAudioElement(audio, next.visemes);
      audio.onended = () => {
        URL.revokeObjectURL(url);
        audioElRef.current = null;
        onChunkFinished();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        audioElRef.current = null;
        setFriendlyNotice("I can still show you my answer here, while audio playback had a brief hiccup.");
        onChunkFinished();
      };
      void audio.play().catch(() => {
        setFriendlyNotice("Browser audio autoplay was blocked — click Speak inside Conversation to hear replies aloud.");
        onChunkFinished();
      });
    } catch {
      onChunkFinished();
    }
  }, [stopSpeechOutput]);

  const enqueueSpeech = useCallback(
    async (sentences: string[], lang: LangCode, directChunks?: QueuedChunk[]) => {
      if (!autoSpeakRef.current) {
        setAvatarState("idle");
        return;
      }
      if (directChunks && directChunks.length > 0) {
        playbackQueueRef.current.push(...directChunks);
        playNextInQueue();
        return;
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
            let parsedVisemes: VisemeCue[] | undefined;
            const visHeader = res.headers.get("X-Visemes");
            if (visHeader) {
              try {
                parsedVisemes = JSON.parse(visHeader) as VisemeCue[];
              } catch {
                // optional header
              }
            }
            const arr = new Uint8Array(await res.arrayBuffer());
            let bin = "";
            for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
            playbackQueueRef.current.push({
              text: sentence,
              language: lang,
              audio_b64: btoa(bin),
              content_type: cType,
              visemes: parsedVisemes,
            });
          } else {
            const meta = res.ok ? await res.json().catch(() => null) : null;
            playbackQueueRef.current.push({
              text: sentence,
              language: lang,
              voice_unavailable: true,
              user_notice:
                meta?.user_message ||
                "I can still show you my answer here, while voice playback is temporarily unavailable.",
            });
          }
          playNextInQueue();
        } catch {
          playbackQueueRef.current.push({
            text: sentence,
            language: lang,
            voice_unavailable: true,
            user_notice: "I can still show you my answer here, while voice playback is temporarily unavailable.",
          });
          playNextInQueue();
        }
      }
    },
    [playNextInQueue]
  );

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
        } else if (data.type === "state") {
          if (data.state === "processing") setAvatarState("thinking");
          else if (data.state === "interrupted") setAvatarState("interrupted");
        } else if (data.type === "transcript") {
          if (data.text) setLiveUserUtterance(data.text);
        } else if (data.type === "stt_notice") {
          setAvatarState("idle");
          setFriendlyNotice(data.user_message || "I didn't catch that clearly. Could you say it again?");
        } else if (data.type === "turn_result") {
          if (data.conversation_id && data.conversation_id !== selectedConvIdRef.current) {
            setSelectedConvId(data.conversation_id);
          }
          if (data.message?.detected_language || data.message?.language) {
            setDetectedStyleLabel(
              LANG_BADGE_NAMES[data.message.detected_language || data.message.language] ||
                data.message.language
            );
          }
          if (data.message?.expression) {
            setExpression(data.message.expression as AvatarExpression);
          }
          if (Array.isArray(data.message?.intelligence_panel)) {
            setIntelligenceCards(data.message.intelligence_panel);
          }
          if (data.message?.explicit_switch && !data.message?.temporary_language_override) {
            const sw = data.message.explicit_switch;
            const normalizedSw: ResponseLanguage =
              sw === "gu" || sw === "gujlish" ? "gujlish" : sw === "hi" || sw === "hinglish" ? "hinglish" : "en";
            setLanguage(normalizedSw);
            if (typeof window !== "undefined") localStorage.setItem("tc_musafir_resp_lang", normalizedSw);
          }
          pendingApprovalEndStateRef.current = Boolean(data.message?.pending_approval_id);
          void qc.invalidateQueries({ queryKey: ["musafir-convs", activeOrg.id] });
          void qc.invalidateQueries({ queryKey: ["musafir-msgs", activeOrg.id, data.conversation_id] });
          if (!autoSpeakRef.current) {
            setAvatarState("idle");
          }
        } else if (data.type === "speech_chunk") {
          if (data.expression) {
            setExpression(data.expression as AvatarExpression);
          }
          if (autoSpeakRef.current) {
            void enqueueSpeech([], languageRef.current, [
              {
                text: data.text,
                language: languageRef.current,
                audio_b64: data.audio_b64,
                content_type: data.content_type,
                visemes: Array.isArray(data.visemes) ? data.visemes : undefined,
                duration_ms: typeof data.duration_ms === "number" ? data.duration_ms : undefined,
                voice_unavailable: data.voice_unavailable,
                user_notice: data.user_notice,
              },
            ]);
          }
        } else if (data.type === "error") {
          setFriendlyNotice("I'm having trouble connecting right now. Give me a moment and try again.");
          setAvatarState("error");
        }
      } catch {
        // ignore malformed frame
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

  const sendTurn = useCallback(
    async (overrideText?: string, mode: "text" | "voice" = "text") => {
      const queryText = (overrideText ?? input).trim();
      if (!queryText) return;

      const wasSpeaking = avatarState === "speaking";
      stopSpeechOutput(wasSpeaking);
      setFriendlyNotice(null);
      setLiveUserUtterance(queryText);
      if (!overrideText) setInput("");
      setAvatarState("thinking");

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
        if (res?.message?.detected_language || res?.message?.language) {
          setDetectedStyleLabel(
            LANG_BADGE_NAMES[res.message.detected_language || res.message.language] ||
              res.message.language
          );
        }
        if (res?.message?.expression) {
          setExpression(res.message.expression as AvatarExpression);
        }
        if (Array.isArray(res?.message?.intelligence_panel)) {
          setIntelligenceCards(res.message.intelligence_panel);
        }
        if (res?.message?.explicit_switch && !res?.message?.temporary_language_override) {
          const sw = res.message.explicit_switch;
          const normalizedSw: ResponseLanguage =
            sw === "gu" || sw === "gujlish" ? "gujlish" : sw === "hi" || sw === "hinglish" ? "hinglish" : "en";
          setLanguage(normalizedSw);
          if (typeof window !== "undefined") localStorage.setItem("tc_musafir_resp_lang", normalizedSw);
        }
        pendingApprovalEndStateRef.current = Boolean(res?.message?.pending_approval_id);
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["musafir-convs", activeOrg?.id] }),
          qc.invalidateQueries({ queryKey: ["musafir-msgs", activeOrg?.id, res.conversation_id] }),
        ]);

        if (autoSpeakRef.current && res?.message?.content) {
          const sentences: string[] = res.speech_sentences?.length
            ? res.speech_sentences
            : [res.message.content];
          await enqueueSpeech(
            sentences,
            (res.message.tts_language as LangCode) ||
              (res.message.language as LangCode) ||
              languageRef.current
          );
        } else {
          setAvatarState("idle");
        }
      } catch {
        setAvatarState("error");
        setFriendlyNotice("I'm having trouble connecting right now. Please try again in a moment.");
      }
    },
    [activeOrg?.id, avatarState, contextTxId, enqueueSpeech, input, qc, stopSpeechOutput]
  );

  const transcribeAndSendBlob = useCallback(
    async (audioBlob: Blob) => {
      setAvatarState("thinking");
      setMicVolume(0);
      try {
        // Fast path: stream audio directly over the active persistent WebSocket (saves HTTP /stt round-trip)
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
        let res = await doPost();
        if (res.status === 401) {
          const refreshed = await refreshAccessToken();
          if (refreshed) res = await doPost(refreshed);
        }
        if (!res.ok) {
          setAvatarState("error");
          setFriendlyNotice("I'm having trouble hearing clearly right now. Please try again or type below.");
          return;
        }
        const stt = await res.json();
        if (stt?.transcribed && stt?.text) {
          await sendTurn(stt.text, "voice");
        } else {
          setAvatarState("idle");
          setFriendlyNotice(stt?.user_message || "I didn't catch that clearly. Could you say it again?");
        }
      } catch {
        setAvatarState("error");
        setFriendlyNotice("I'm having trouble connecting to transcribe your voice. You can type your message below.");
      }
    },
    [sendTurn, contextTxId]
  );

  const startMicRecording = useCallback(
    async (existingStream?: MediaStream) => {
      setFriendlyNotice(null);
      if (avatarState === "speaking") {
        stopSpeechOutput(true);
      }

      micSessionRef.current?.cancel();
      const session = new MicRecorderSession();
      micSessionRef.current = session;
      setAvatarState("listening");

      const ok = await session.start(
        continuousModeRef.current,
        {
          onVolume: (lvl) => setMicVolume(lvl),
          onComplete: (blob) => {
            void transcribeAndSendBlob(blob);
          },
          onError: (friendlyMsg) => {
            setMicVolume(0);
            setAvatarState("error");
            setFriendlyNotice(friendlyMsg);
          },
        },
        existingStream
      );

      if (!ok) {
        micSessionRef.current = null;
      }
    },
    [avatarState, stopSpeechOutput, transcribeAndSendBlob]
  );

  startMicRecordingRef.current = (existingStream?: MediaStream) => {
    void startMicRecording(existingStream);
  };

  const handleMicButton = () => {
    if (avatarState === "listening") {
      micSessionRef.current?.stopAndEmit();
      micSessionRef.current = null;
    } else {
      void startMicRecording();
    }
  };

  const handleEndSession = () => {
    stopSpeechOutput(false);
    micSessionRef.current?.cancel();
    micSessionRef.current = null;
    setContinuousMode(false);
    setAvatarState("idle");
    setFriendlyNotice("Session paused. Your conversation history stays saved.");
  };

  const handleNewConversation = async () => {
    setFriendlyNotice(null);
    stopSpeechOutput(false);
    micSessionRef.current?.cancel();
    setLiveUserUtterance("");
    setIntelligenceCards([]);
    setDetectedStyleLabel(null);
    setExpression("attentive");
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
      setAvatarState("idle");
      await qc.invalidateQueries({ queryKey: ["musafir-convs", activeOrg?.id] });
    } catch {
      setFriendlyNotice("Couldn't start a fresh conversation right now. Please try again.");
    }
  };

  const handleDecideInlineApproval = async (approvalId: string, decision: "approve" | "reject") => {
    setFriendlyNotice(null);
    try {
      const res = await apiFetch<any>(`/approvals/${approvalId}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, decision_note: "Confirmed via MUSAFIR AI Studio" }),
      });
      setApprovalStatusMap((prev) => ({
        ...prev,
        [approvalId]: res.execution_result || (decision === "approve" ? "Approved." : "Cancelled."),
      }));
      pendingApprovalEndStateRef.current = false;
      setAvatarState("success");
      setTimeout(() => setAvatarState((c) => (c === "success" ? "idle" : c)), 1800);
      await qc.invalidateQueries({ queryKey: ["ops-approvals", activeOrg?.id] });
    } catch {
      setFriendlyNotice("Couldn't complete that confirmation right now. Check Operations Approvals or try again.");
    }
  };

  const latestAssistant = [...messages].reverse().find((m) => m.role === "assistant");

  const statusHeadline =
    avatarState === "listening"
      ? "Listening..."
      : avatarState === "thinking"
        ? "Thinking..."
        : avatarState === "speaking"
          ? "Musafir is speaking"
          : avatarState === "success"
            ? "Done"
            : avatarState === "interrupted"
              ? "Interrupted — listening..."
              : avatarState === "error"
                ? "Voice Notice"
                : "Talk to MUSAFIR";

  const avatarStatus = statusInfo?.avatar_status;
  const activeResponseOpt =
    RESPONSE_LANGUAGE_OPTIONS.find((o) => o.code === language) || RESPONSE_LANGUAGE_OPTIONS[0];

  return (
    <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-gradient-to-b from-[#F9F8F4] via-[#F4F2EC] to-[#EAE7DE] text-[#17211C]">
      {/* Soft Warm Studio Ambient Illumination */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,rgba(132,204,22,0.12),rgba(17,61,46,0.06)_48%,transparent_76%)]"
      />

      {/* COMPACT FLOATING TOP BAR */}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#E5E2D9] bg-[#F9F8F4]/85 px-2.5 backdrop-blur-md sm:px-6">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
          <Link
            href="/app"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#DDD8CC] bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-[#17211C] transition-colors hover:border-[#166534] hover:text-[#113D2E] sm:px-3"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Workspace</span>
          </Link>

          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#113D2E] px-2.5 py-1 text-[11px] font-bold tracking-wide text-white sm:px-3 sm:text-xs">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#BEF264]" />
            MUSAFIR AI
          </span>

          <span
            className={`hidden items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium sm:inline-flex ${
              wsConnected ? "bg-[#EEF7E6] text-[#113D2E]" : "bg-[#EFECE4] text-[#4B554E]"
            }`}
          >
            <Radio className={`h-3 w-3 ${wsConnected ? "text-[#65A30D]" : ""}`} />
            {wsConnected ? "Live Voice Ready" : "Standard Sync"}
          </span>

          <span
            title={
              avatarStatus?.honest_status_message ||
              "Phoneme-Synced Studio Mode active (15-viseme Audio Clock)."
            }
            className={`hidden items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium lg:inline-flex ${
              avatarStatus?.live_webrtc_ready
                ? "border-[#84CC16]/50 bg-[#EEF7E6] text-[#113D2E]"
                : "border-[#DDD8CC] bg-white/80 text-[#4B554E]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                avatarStatus?.live_webrtc_ready ? "bg-[#84CC16]" : "bg-[#65A30D]/70"
              }`}
            />
            {avatarStatus?.live_webrtc_ready ? "Live WebRTC Video" : "Phoneme-Synced Studio"}
          </span>

          {activeOrg && (
            <div className="hidden items-center gap-1.5 rounded-full border border-[#DDD8CC] bg-white/95 px-2.5 py-1 text-xs font-medium text-[#17211C] md:flex">
              <Building2 className="h-3.5 w-3.5 text-[#166534]" />
              <select
                aria-label="Organisation"
                value={activeOrg.id}
                onChange={(e) => {
                  switchOrganisation(e.target.value);
                  qc.invalidateQueries();
                }}
                className="max-w-[165px] truncate bg-transparent text-xs font-semibold text-[#113D2E] focus:outline-none"
              >
                {organisations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="relative flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setShowLangSettings((v) => !v)}
            aria-expanded={showLangSettings}
            aria-label="Response Language"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DDD8CC] bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-[#113D2E] shadow-sm transition-colors hover:border-[#166534] sm:px-3"
          >
            <Languages className="h-3.5 w-3.5 text-[#166534]" />
            <span className="hidden text-[10px] font-bold uppercase tracking-wider text-[#5C665E] md:inline">
              Response Language:
            </span>
            <span>{activeResponseOpt.shortLabel}</span>
          </button>

          {showLangSettings && (
            <div className="fixed right-2 top-16 z-50 w-[min(92vw,330px)] rounded-2xl border border-[#DDD8CC] bg-white p-4 shadow-2xl sm:absolute sm:right-0 sm:top-11">
              <div className="flex items-center justify-between border-b border-[#EFECE4] pb-2">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-[#113D2E]">
                    RESPONSE LANGUAGE
                  </div>
                  <div className="text-[11px] text-[#5C665E]">
                    Speak or type in EN, हिंदी or ગુજરાતી — switches reply without resetting chat
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLangSettings(false)}
                  aria-label="Close language settings"
                  className="rounded-lg p-1 text-slate-400 hover:bg-[#F4F2EC] hover:text-[#113D2E]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-3 space-y-1.5">
                {RESPONSE_LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => void handleSelectResponseLanguage(opt.code)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition-colors ${
                      language === opt.code
                        ? "border-[#113D2E] bg-[#113D2E] text-white"
                        : "border-[#E5E2D9] bg-[#F9F8F4] text-[#17211C] hover:border-[#166534]"
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div
                        className={`text-[10px] ${
                          language === opt.code ? "text-[#D9F99D]" : "text-[#5C665E]"
                        }`}
                      >
                        {opt.hint}
                      </div>
                    </div>
                    {language === opt.code && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#BEF264]" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowDrawer((v) => !v)}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-xs font-semibold transition-colors sm:px-3 ${
              showDrawer
                ? "border-[#166534] bg-[#EEF7E6] text-[#113D2E]"
                : "border-[#DDD8CC] bg-white/95 text-[#17211C] hover:bg-white"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5 text-[#166534]" />
            <span className="hidden sm:inline">History</span>
            {messages.length > 0 && (
              <span className="rounded-full bg-[#EFECE4] px-1.5 text-[10px] font-bold text-[#113D2E]">
                {messages.length}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* FULL-VIEWPORT HERO STAGE: AVATAR DOMINATES ~72–76% OF VIEWPORT HEIGHT */}
      <main className="relative z-10 flex w-full flex-1 flex-col items-center justify-end overflow-hidden">
        {/* Dominant Digital Human Portrait Centered in Viewport */}
        <div className="pointer-events-none absolute inset-x-0 top-1 bottom-[132px] flex items-end justify-center sm:bottom-[142px]">
          <div
            aria-hidden="true"
            style={{
              transform:
                avatarState === "listening"
                  ? `scale(${1 + micVolume * 0.12})`
                  : avatarState === "speaking"
                    ? "scale(1.04)"
                    : "scale(1)",
            }}
            className={`absolute bottom-4 h-[52dvh] w-[52dvh] max-h-[620px] max-w-[620px] rounded-full transition-transform duration-150 ${
              avatarState === "listening"
                ? "bg-[#84CC16]/20 ring-2 ring-[#84CC16]/60"
                : avatarState === "speaking"
                  ? "bg-[#166534]/12 ring-2 ring-[#166534]/40"
                  : avatarState === "thinking"
                    ? "bg-amber-300/15 ring-2 ring-amber-400/35"
                    : "bg-[#113D2E]/5"
            }`}
          />

          <MusafirAvatarCanvas
            state={avatarState}
            expression={expression}
            getViseme={getViseme}
            className="relative h-[60dvh] w-[42dvh] min-h-[300px] min-w-[210px] max-h-[840px] max-w-[590px] sm:h-[70dvh] sm:w-[49dvh] lg:h-[76dvh] lg:w-[54dvh]"
          />
        </div>

        {/* LIVE TRADECHECK INTELLIGENCE PANEL (SURFACES REAL SHIPMENT / INVOICE / DOC DATA WHILE SPEAKING) */}
        {intelligenceCards.length > 0 && (
          <aside
            aria-label="Live TradeCheck Intelligence Panel"
            className="pointer-events-auto absolute inset-x-3 top-2 z-20 mx-auto max-w-md space-y-1.5 rounded-2xl border border-white/85 bg-white/92 p-2.5 shadow-lg backdrop-blur-xl md:inset-x-auto md:right-5 md:top-4 md:mx-0 md:w-72 md:space-y-2 md:p-3 lg:w-80"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0A1A3A]">
                Live TradeCheck Pulse
              </span>
              <button
                type="button"
                onClick={() => setIntelligenceCards([])}
                aria-label="Hide intelligence panel"
                className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="max-h-[118px] space-y-1.5 overflow-y-auto md:max-h-[42dvh] md:space-y-2">
              {intelligenceCards.map((card, cIdx) => {
                const badgeCls =
                  card.tone === "critical"
                    ? "border-red-200 bg-red-50/70"
                    : card.tone === "warn"
                      ? "border-amber-200 bg-amber-50/70"
                      : card.tone === "ok"
                        ? "border-emerald-200 bg-emerald-50/60"
                        : "border-slate-200 bg-[#F8F7F4]";
                return (
                  <Link
                    key={`${card.kind}-${cIdx}`}
                    href={card.href}
                    className={`block rounded-xl border p-2 transition-colors hover:border-[#14B8A6] md:p-2.5 ${badgeCls}`}
                  >
                    <div className="text-xs font-bold text-[#0A1A3A]">{card.title}</div>
                    <div className="mt-1 grid grid-cols-1 gap-0.5 md:mt-1.5 md:gap-1">
                      {card.metrics.map((m, mIdx) => (
                        <div key={mIdx} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="shrink-0 text-slate-500">{m.label}</span>
                          <span className="min-w-0 truncate font-mono font-semibold text-[#0A1A3A]">{m.value}</span>
                        </div>
                      ))}
                    </div>
                  </Link>
                );
              })}
            </div>
          </aside>
        )}

        {/* FLOATING LIVE CAPTION + CONFIRMATION STRIP ABOVE DOCK (DOES NOT COVER FACE) */}
        <div className="relative z-20 mb-2.5 flex w-full max-w-2xl flex-col items-center px-3 sm:px-4">
          <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-[#DDD8CC] bg-white/90 px-3 py-0.5 text-xs font-bold tracking-wide text-[#113D2E] shadow-sm backdrop-blur-md">
            {avatarState === "thinking" && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#166534]" />}
            <span>{statusHeadline}</span>
            {detectedStyleLabel && (
              <span className="rounded-full bg-[#EEF7E6] px-2 py-0.5 text-[10px] font-semibold text-[#113D2E]">
                Heard: {detectedStyleLabel}
              </span>
            )}
          </div>

          {(liveUserUtterance || latestAssistant || friendlyNotice) && (
            <div className="max-h-28 w-full overflow-y-auto rounded-2xl border border-[#E5E2D9] bg-white/90 px-4 py-2.5 text-center text-xs shadow-sm backdrop-blur-md sm:text-sm">
              {liveUserUtterance && (
                <div className="mb-0.5 text-[11px] font-medium text-[#166534]">
                  You: &ldquo;{liveUserUtterance}&rdquo;
                </div>
              )}
              {latestAssistant && (
                <p className="leading-snug text-[#1E293B]">{latestAssistant.content}</p>
              )}
              {friendlyNotice && (
                <p className="mt-1 text-[11px] font-medium text-amber-800">{friendlyNotice}</p>
              )}

              {latestAssistant?.pending_approval_id && (
                <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50/95 p-2.5 text-left text-xs text-amber-950">
                  <div className="font-bold">Confirm Before Sending Externally</div>
                  {approvalStatusMap[latestAssistant.pending_approval_id] ? (
                    <div className="mt-1 font-semibold text-emerald-800">
                      {approvalStatusMap[latestAssistant.pending_approval_id]}
                    </div>
                  ) : (
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDecideInlineApproval(latestAssistant.pending_approval_id, "approve")}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#14B8A6] px-3 py-1 font-semibold text-white hover:bg-teal-600"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirm &amp; Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDecideInlineApproval(latestAssistant.pending_approval_id, "reject")}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1 font-semibold text-red-700 hover:bg-red-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* FLOATING BOTTOM INTERACTION DOCK (PROMINENT MIC ORB + TEXT + CONTROLS) */}
        <section className="relative z-30 mx-auto mb-3 w-[calc(100%-1rem)] max-w-4xl rounded-3xl border border-[#E5E2D9] bg-white/92 px-3.5 py-3 shadow-xl backdrop-blur-xl sm:mb-5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* Prominent Circular Primary Microphone Orb */}
            <button
              type="button"
              onClick={handleMicButton}
              aria-label={avatarState === "listening" ? "Send Speech" : "Speak to MUSAFIR"}
              className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full shadow-md transition-all sm:h-14 sm:w-14 ${
                avatarState === "listening"
                  ? "bg-[#166534] text-[#BEF264] ring-4 ring-[#84CC16]/45"
                  : "bg-[#113D2E] text-white hover:scale-105 hover:bg-[#166534]"
              }`}
            >
              {avatarState === "listening" ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            {avatarState === "listening" && (
              <div className="flex h-6 items-center gap-1" aria-label="Live microphone input level">
                {[0.3, 0.65, 1.0, 0.65, 0.3].map((scale, i) => (
                  <span
                    key={i}
                    style={{ height: `${Math.max(6, Math.round(6 + micVolume * 18 * scale))}px` }}
                    className="w-1 rounded-full bg-[#84CC16] transition-all duration-75"
                  />
                ))}
              </div>
            )}

            {avatarState === "speaking" && (
              <button
                type="button"
                onClick={() => stopSpeechOutput(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                <Square className="h-3 w-3" />
                Interrupt
              </button>
            )}

            {/* Text Input Pill */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendTurn(undefined, "text");
              }}
              className="flex min-w-[200px] flex-1 items-center gap-2"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  language === "hinglish"
                    ? "English, हिंदी या ગુજરાતી में बोलें — उत्तर Hinglish में मिलेगा..."
                    : language === "gujlish"
                      ? "English, हिंदी કે ગુજરાતીમાં પૂછો — જવાબ Gujlish માં મળશે..."
                      : "Ask in English, हिंदी, or ગુજરાતી — MUSAFIR replies in English..."
                }
                className="w-full rounded-full border border-[#DDD8CC] bg-[#F9F8F4] px-4 py-2.5 text-sm text-[#17211C] focus:border-[#166534] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={avatarState === "thinking" || !input.trim()}
                aria-label="Send message"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#113D2E] text-white transition-colors hover:bg-[#166534] disabled:opacity-45 sm:w-auto sm:gap-1.5 sm:px-4"
              >
                <Send className="h-3.5 w-3.5" />
                <span className="hidden text-xs font-semibold sm:inline">Send</span>
              </button>
            </form>

            {/* Voice On/Off, Hands-Free, End Session & Reset */}
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const next = !autoSpeak;
                  setAutoSpeak(next);
                  if (!next) stopSpeechOutput(false);
                }}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs font-semibold transition-colors ${
                  autoSpeak
                    ? "border-[#84CC16]/60 bg-[#EEF7E6] text-[#113D2E]"
                    : "border-[#DDD8CC] bg-white text-[#5C665E]"
                }`}
              >
                {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span className="hidden md:inline">{autoSpeak ? "Voice On" : "Muted"}</span>
              </button>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DDD8CC] bg-white px-3 py-2 text-xs font-medium text-[#17211C]">
                <input
                  type="checkbox"
                  checked={continuousMode}
                  onChange={(e) => setContinuousMode(e.target.checked)}
                  className="rounded border-[#DDD8CC]"
                />
                <span className="hidden sm:inline">Hands-Free</span>
              </label>

              <button
                type="button"
                onClick={handleEndSession}
                title="End live voice session"
                className="inline-flex items-center gap-1 rounded-full border border-[#DDD8CC] bg-white px-2.5 py-2 text-xs font-semibold text-[#17211C] transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
              >
                <PhoneOff className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">End Session</span>
              </button>

              <button
                type="button"
                onClick={handleNewConversation}
                title="Start fresh conversation"
                className="inline-flex items-center gap-1 rounded-full border border-[#DDD8CC] bg-white p-2 text-xs font-medium text-[#17211C] hover:bg-[#F9F8F4] sm:px-2.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Sleek One-Line Functional TradeCheck Quick Prompts */}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
            {QUICK_PROMPTS[language].map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => void sendTurn(prompt, "text")}
                className="rounded-full border border-[#E5E2D9] bg-[#F2EFE9] px-2.5 py-0.5 text-[11px] font-medium text-[#17211C] transition-colors hover:border-[#166534] hover:bg-white hover:text-[#113D2E]"
              >
                {prompt}
              </button>
            ))}
          </div>
        </section>
      </main>

      {/* EXPANDABLE CONVERSATION & CONTEXT DRAWER (COLLAPSED BY DEFAULT) */}
      {showDrawer && (
        <aside className="fixed inset-x-0 bottom-0 z-40 flex max-h-[78vh] flex-col rounded-t-3xl border-t border-[#E5E2D9] bg-white shadow-2xl md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[400px] md:rounded-none md:border-l md:border-t-0">
          <div className="flex items-center justify-between border-b border-[#EFECE4] px-5 py-4">
            <div className="text-sm font-bold text-[#113D2E]">Conversation &amp; Trade Context</div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleNewConversation}
                className="inline-flex items-center gap-1 rounded-full bg-[#113D2E] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#166534]"
              >
                <Plus className="h-3 w-3" />
                New
              </button>
              <button
                type="button"
                onClick={() => setShowDrawer(false)}
                aria-label="Close drawer"
                className="rounded-full p-1.5 text-[#5C665E] hover:bg-[#F4F2EC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="space-y-3 border-b border-[#EFECE4] px-5 py-3">
            <select
              value={contextTxId}
              onChange={(e) => setContextTxId(e.target.value)}
              className="w-full rounded-lg border border-[#DDD8CC] px-3 py-2 text-xs text-[#17211C]"
            >
              <option value="">All Organisation Workspace Records</option>
              {transactions.map((t) => (
                <option key={t.id} value={t.id}>
                  Focus: {t.reference_code} — {t.title}
                </option>
              ))}
            </select>

            <div className="space-y-1.5 rounded-xl bg-[#F9F8F4] p-2.5 text-[11px] text-[#4B554E]">
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <div className="min-w-0">
                  Voice:{" "}
                  <span className="break-all font-mono font-semibold text-[#113D2E]">
                    {statusInfo?.tts_provider || "edge_indian_neural"}
                  </span>
                </div>
                <div className="min-w-0">
                  STT:{" "}
                  <span className="break-all font-mono font-semibold text-[#113D2E]">
                    {statusInfo?.stt_provider || "local_faster_whisper"}
                  </span>
                </div>
              </div>
              <div className="border-t border-[#E5E2D9] pt-1 text-[10px] text-[#5C665E]">
                Avatar Engine:{" "}
                <span className="font-mono font-semibold text-[#113D2E]">
                  {avatarStatus?.active_mode || "local_phoneme_studio"}
                </span>
              </div>
            </div>

            {conversations.length > 0 && (
              <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto">
                {conversations.slice(0, 6).map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedConvId(conv.id)}
                    className={`max-w-[165px] truncate rounded-full border px-2.5 py-1 text-[11px] ${
                      selectedConvId === conv.id
                        ? "border-[#166534] bg-[#EEF7E6] font-semibold text-[#113D2E]"
                        : "border-[#DDD8CC] text-[#4B554E] hover:bg-[#F9F8F4]"
                    }`}
                  >
                    {conv.title}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            {messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div key={msg.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs ${
                      isUser
                        ? "bg-[#113D2E] text-white"
                        : "border border-[#E5E2D9] bg-[#F9F8F4] text-[#17211C]"
                    }`}
                  >
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                    {!isUser && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-1.5 text-[10px] text-slate-500">
                        <button
                          type="button"
                          onClick={() => {
                            stopSpeechOutput(false);
                            const prevAuto = autoSpeakRef.current;
                            autoSpeakRef.current = true;
                            void enqueueSpeech([msg.content], (msg.language as LangCode) || language).finally(() => {
                              autoSpeakRef.current = prevAuto;
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200 hover:text-[#14B8A6]"
                        >
                          <Volume2 className="h-3 w-3" />
                          Speak
                        </button>
                        {msg.tool_calls_log?.map((tc: any, idx: number) => (
                          <span key={idx} className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-teal-800">
                            Tool: {tc.tool}
                          </span>
                        ))}
                        {msg.citations?.map((cit: any, idx: number) => (
                          <span key={idx} className="rounded bg-white px-1.5 py-0.5 text-slate-600 ring-1 ring-slate-200">
                            Ref: {typeof cit === "string" ? cit : `${cit.source}${cit.detail ? ` — ${cit.detail}` : ""}`}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>
        </aside>
      )}
    </div>
  );
}
