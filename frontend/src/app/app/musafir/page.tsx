"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Languages,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Plus,
  Radio,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import { MusafirAvatarCanvas } from "@/components/musafir/MusafirAvatarCanvas";
import { API_BASE, BACKEND_ORIGIN, apiFetch, refreshAccessToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AvatarState, LipSyncDriver } from "@/lib/musafirVoiceRig";

type LangCode = "en" | "hi" | "gu";

const LANG_OPTIONS: { code: LangCode; label: string; bcp47: string }[] = [
  { code: "en", label: "English", bcp47: "en-IN" },
  { code: "hi", label: "हिन्दी", bcp47: "hi-IN" },
  { code: "gu", label: "ગુજરાતી", bcp47: "gu-IN" },
];

const QUICK_PROMPTS: Record<LangCode, string[]> = {
  en: [
    "Hello MUSAFIR, how is my business doing today?",
    "Show overdue export invoices",
    "Which shipments are currently delayed?",
    "Prepare a payment reminder for my overdue invoice",
    "Explain FOB vs CIF in simple terms",
  ],
  hi: [
    "नमस्ते मुसाफिर, आज मेरा बिज़नेस कैसा चल रहा है?",
    "मेरी बकाया निर्यात इनवॉइस दिखाएं",
    "कौन से शिपमेंट delayed हैं?",
    "FOB और CIF में क्या अंतर है?",
  ],
  gu: [
    "નમસ્તે મુસાફિર, આજે મારો બિઝનેસ કેવો ચાલી રહ્યો છે?",
    "મારા બાકી એક્સપોર્ટ ઇન્વૉઇસ બતાવો",
    "કયા શિપમેન્ટ મોડા પડ્યા છે?",
  ],
};

interface QueuedChunk {
  text: string;
  language: LangCode;
  audio_b64?: string | null;
  content_type?: string;
  voice_profile?: { lang?: string; pitch?: number; rate?: number };
}

export default function MusafirStudioPage() {
  const { activeOrg } = useAuth();
  const qc = useQueryClient();

  const [language, setLanguage] = useState<LangCode>("en");
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [contextTxId, setContextTxId] = useState<string>("");
  const [input, setInput] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [avatarState, setAvatarState] = useState<AvatarState>("idle");
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [continuousMode, setContinuousMode] = useState(false);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(true);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [approvalStatusMap, setApprovalStatusMap] = useState<Record<string, string>>({});

  const lipSyncRef = useRef<LipSyncDriver | null>(null);
  if (!lipSyncRef.current && typeof window !== "undefined") {
    lipSyncRef.current = new LipSyncDriver();
  }

  const wsRef = useRef<WebSocket | null>(null);
  const recognitionRef = useRef<any>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transcriptBufferRef = useRef<string>("");
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const playbackQueueRef = useRef<QueuedChunk[]>([]);
  const isPlayingQueueRef = useRef(false);
  const pendingApprovalEndStateRef = useRef(false);
  const continuousModeRef = useRef(continuousMode);
  const languageRef = useRef(language);
  const autoSpeakRef = useRef(autoSpeak);
  const selectedConvIdRef = useRef(selectedConvId);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  continuousModeRef.current = continuousMode;
  languageRef.current = language;
  autoSpeakRef.current = autoSpeak;
  selectedConvIdRef.current = selectedConvId;

  const { data: statusInfo } = useQuery<any>({
    queryKey: ["musafir-status", activeOrg?.id],
    queryFn: () => apiFetch("/musafir/status"),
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
  }, [messages.length]);

  const getViseme = useCallback(() => {
    if (!lipSyncRef.current) {
      return { aperture: 0, spread: 0.08, round: 0, energy: 0, smile: 0.16 };
    }
    return lipSyncRef.current.sample(avatarState);
  }, [avatarState]);

  const stopSpeechOutput = useCallback((markInterrupted = false) => {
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
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (markInterrupted) {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "interrupt" }));
      }
      setAvatarState("interrupted");
      setTimeout(() => {
        setAvatarState((curr) => (curr === "interrupted" ? "idle" : curr));
      }, 900);
    } else {
      setAvatarState((curr) => (curr === "speaking" ? "idle" : curr));
    }
  }, []);

  const stopListening = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore double stop
      }
      recognitionRef.current = null;
    }
  }, []);

  const startVoiceCaptureRef = useRef<() => void>(() => {});

  const playNextInQueue = useCallback(() => {
    if (isPlayingQueueRef.current) return;
    const next = playbackQueueRef.current.shift();
    if (!next) {
      lipSyncRef.current?.stop();
      setAvatarState("idle");
      if (continuousModeRef.current && !pendingApprovalEndStateRef.current) {
        setTimeout(() => {
          startVoiceCaptureRef.current();
        }, 380);
      }
      return;
    }

    isPlayingQueueRef.current = true;
    setAvatarState("speaking");

    const onChunkFinished = () => {
      isPlayingQueueRef.current = false;
      playNextInQueue();
    };

    if (next.audio_b64) {
      try {
        const raw = atob(next.audio_b64);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        const blob = new Blob([bytes], { type: next.content_type || "audio/mpeg" });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioElRef.current = audio;
        lipSyncRef.current?.attachAudioElement(audio);
        audio.onended = () => {
          URL.revokeObjectURL(url);
          audioElRef.current = null;
          onChunkFinished();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          audioElRef.current = null;
          onChunkFinished();
        };
        void audio.play().catch(onChunkFinished);
        return;
      } catch {
        onChunkFinished();
        return;
      }
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const utter = new SpeechSynthesisUtterance(next.text);
      const bcp =
        next.voice_profile?.lang ||
        LANG_OPTIONS.find((l) => l.code === next.language)?.bcp47 ||
        "en-IN";
      utter.lang = bcp;
      utter.pitch = next.voice_profile?.pitch ?? 0.86;
      utter.rate = next.voice_profile?.rate ?? 0.96;

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find(
          (v) =>
            v.lang.toLowerCase().startsWith(next.language) &&
            /male|rishi|prabhat|madhur|rav|daniel|david/i.test(v.name)
        ) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(next.language)) ||
        voices.find((v) => v.lang.toLowerCase().startsWith("en-in"));
      if (preferred) utter.voice = preferred;

      lipSyncRef.current?.startBoundarySync(next.text);
      utter.onboundary = (ev: SpeechSynthesisEvent) => {
        lipSyncRef.current?.onSpeechBoundary(ev.charIndex || 0, ev.charLength || 5);
      };
      utter.onend = onChunkFinished;
      utter.onerror = onChunkFinished;
      window.speechSynthesis.speak(utter);
    } else {
      onChunkFinished();
    }
  }, []);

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

      // HTTP REST sentence-by-sentence fallback when WS not used (e.g. Listen replay)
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
          if (res.ok && res.headers.get("content-type")?.includes("audio")) {
            const arr = new Uint8Array(await res.arrayBuffer());
            let bin = "";
            for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
            playbackQueueRef.current.push({
              text: sentence,
              language: lang,
              audio_b64: btoa(bin),
              content_type: "audio/mpeg",
            });
          } else {
            const meta = res.ok ? await res.json().catch(() => null) : null;
            playbackQueueRef.current.push({
              text: sentence,
              language: lang,
              voice_profile: meta?.voice_profile,
            });
          }
          playNextInQueue();
        } catch {
          playbackQueueRef.current.push({ text: sentence, language: lang });
          playNextInQueue();
        }
      }
    },
    [playNextInQueue]
  );

  // Establish persistent authenticated WebSocket for low-latency streaming turns & barge-in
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
          if (data.state === "processing") setAvatarState("processing");
          else if (data.state === "interrupted") setAvatarState("interrupted");
        } else if (data.type === "turn_result") {
          if (data.conversation_id && data.conversation_id !== selectedConvIdRef.current) {
            setSelectedConvId(data.conversation_id);
          }
          pendingApprovalEndStateRef.current = Boolean(data.message?.pending_approval_id);
          void qc.invalidateQueries({ queryKey: ["musafir-convs", activeOrg.id] });
          void qc.invalidateQueries({ queryKey: ["musafir-msgs", activeOrg.id, data.conversation_id] });
          if (!autoSpeakRef.current) {
            setAvatarState("idle");
          }
        } else if (data.type === "speech_chunk") {
          if (autoSpeakRef.current) {
            void enqueueSpeech([], languageRef.current, [
              {
                text: data.text,
                language: languageRef.current,
                audio_b64: data.audio_b64,
                content_type: data.content_type,
                voice_profile: data.voice_profile,
              },
            ]);
          }
        } else if (data.type === "error") {
          setError(data.detail || "Realtime voice connection error.");
          setAvatarState("error");
        }
      } catch {
        // ignore malformed frame
      }
    };

    ws.onerror = () => {
      setWsConnected(false);
    };

    ws.onclose = () => {
      if (!closedByUser) setWsConnected(false);
    };

    return () => {
      closedByUser = true;
      ws.close();
      wsRef.current = null;
      stopSpeechOutput(false);
      stopListening();
    };
  }, [activeOrg, enqueueSpeech, qc, stopListening, stopSpeechOutput]);

  const sendTurn = useCallback(
    async (overrideText?: string, mode: "text" | "voice" = "text") => {
      const queryText = (overrideText ?? input).trim();
      if (!queryText) return;

      const wasSpeaking = avatarState === "speaking";
      stopSpeechOutput(wasSpeaking);
      setError(null);
      setVoiceNotice(null);
      setLiveTranscript(mode === "voice" ? queryText : "");
      if (!overrideText) setInput("");
      setAvatarState("processing");

      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: "turn",
            conversation_id: selectedConvIdRef.current,
            message: queryText,
            preferred_language: languageRef.current,
            input_mode: mode,
            context_transaction_id: contextTxId || null,
            speak: autoSpeakRef.current,
          })
        );
        return;
      }

      // Clean REST fallback if WebSocket is unavailable
      try {
        const res = await apiFetch<any>("/musafir/chat", {
          method: "POST",
          body: JSON.stringify({
            conversation_id: selectedConvIdRef.current,
            message: queryText,
            preferred_language: languageRef.current,
            input_mode: mode,
            context_transaction_id: contextTxId || null,
          }),
        });
        if (res?.conversation_id && res.conversation_id !== selectedConvIdRef.current) {
          setSelectedConvId(res.conversation_id);
        }
        pendingApprovalEndStateRef.current = Boolean(res?.message?.pending_approval_id);
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["musafir-convs", activeOrg?.id] }),
          qc.invalidateQueries({ queryKey: ["musafir-msgs", activeOrg?.id, res.conversation_id] }),
        ]);

        if (autoSpeakRef.current && res?.message?.content) {
          const sentences: string[] = res.speech_sentences?.length ? res.speech_sentences : [res.message.content];
          await enqueueSpeech(sentences, (res.message.language as LangCode) || languageRef.current);
        } else {
          setAvatarState("idle");
        }
      } catch (err) {
        setAvatarState("error");
        setError(err instanceof Error ? err.message : "MUSAFIR request failed.");
      }
    },
    [activeOrg?.id, avatarState, contextTxId, enqueueSpeech, input, qc, stopSpeechOutput]
  );

  const startVoiceCapture = useCallback(() => {
    setVoiceNotice(null);
    setError(null);

    if (avatarState === "speaking") {
      // Immediate barge-in interruption
      stopSpeechOutput(true);
    }

    const SpeechRec =
      typeof window !== "undefined"
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRec) {
      setVoiceNotice(
        "Browser Web Speech microphone recognition is unavailable here. Type your question below — MUSAFIR will still answer and speak aloud cleanly."
      );
      return;
    }

    stopListening();
    const rec = new SpeechRec();
    rec.lang = LANG_OPTIONS.find((l) => l.code === languageRef.current)?.bcp47 || "en-IN";
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    transcriptBufferRef.current = "";
    recognitionRef.current = rec;
    setLiveTranscript("");
    setAvatarState("listening");

    const commitBufferedSpeech = () => {
      const spoken = transcriptBufferRef.current.trim();
      stopListening();
      if (spoken) {
        void sendTurn(spoken, "voice");
      } else {
        setAvatarState("idle");
      }
    };

    rec.onresult = (event: any) => {
      let full = "";
      for (let i = 0; i < event.results.length; i++) {
        full += event.results[i][0].transcript + " ";
      }
      const trimmed = full.trim();
      transcriptBufferRef.current = trimmed;
      setLiveTranscript(trimmed);

      // End-of-speech silence window (1.15s) prevents cutting off final words cleanly
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = setTimeout(commitBufferedSpeech, 1150);
    };

    rec.onerror = (ev: any) => {
      stopListening();
      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
        setAvatarState("error");
        setVoiceNotice("Microphone permission denied. Allow mic access or type below to talk with MUSAFIR.");
      } else if (ev?.error === "no-speech") {
        setAvatarState("idle");
      } else {
        setAvatarState("error");
        setVoiceNotice(`Voice capture stopped (${ev?.error || "unavailable"}). You can retry or type below.`);
      }
    };

    rec.onend = () => {
      setAvatarState((curr) => (curr === "listening" ? "idle" : curr));
    };

    try {
      rec.start();
    } catch {
      setAvatarState("error");
      setVoiceNotice("Could not access microphone device.");
    }
  }, [avatarState, sendTurn, stopListening, stopSpeechOutput]);

  startVoiceCaptureRef.current = startVoiceCapture;

  const handleMicToggle = () => {
    if (avatarState === "listening") {
      const buffered = transcriptBufferRef.current.trim();
      stopListening();
      if (buffered) void sendTurn(buffered, "voice");
      else setAvatarState("idle");
    } else {
      startVoiceCapture();
    }
  };

  const handleNewConversation = async () => {
    setError(null);
    stopSpeechOutput(false);
    stopListening();
    setLiveTranscript("");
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start new conversation.");
    }
  };

  const handleDecideInlineApproval = async (approvalId: string, decision: "approve" | "reject") => {
    setError(null);
    try {
      const res = await apiFetch<any>(`/approvals/${approvalId}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, decision_note: "Confirmed via MUSAFIR AI Voice Studio" }),
      });
      setApprovalStatusMap((prev) => ({ ...prev, [approvalId]: `${res.status}: ${res.execution_result}` }));
      pendingApprovalEndStateRef.current = false;
      setAvatarState("idle");
      await qc.invalidateQueries({ queryKey: ["ops-approvals", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm approval.");
    }
  };

  const latestAssistant = [...messages].reverse().find((m) => m.role === "assistant");

  const statusHeadline =
    avatarState === "listening"
      ? "Listening to you..."
      : avatarState === "processing"
        ? "Thinking & checking TradeCheck records..."
        : avatarState === "speaking"
          ? "MUSAFIR is speaking"
          : avatarState === "interrupted"
            ? "Interrupted — ready for your next question"
            : avatarState === "error"
              ? "Voice or connection notice"
              : "Talk to MUSAFIR — Ready when you are";

  return (
    <div className="grid gap-6 xl:grid-cols-12">
      {/* PRIMARY CENTERPIECE: VOICE-FIRST EMBODIED AVATAR STUDIO */}
      <div className={showHistoryDrawer ? "xl:col-span-7" : "xl:col-span-12"}>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          {/* Top Compact Header: Identity + Language + Mode Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 font-mono text-[11px] font-semibold text-teal-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                MUSAFIR AI STUDIO
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  wsConnected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                }`}
              >
                <Radio className="h-3 w-3" />
                {wsConnected ? "Realtime WS" : "HTTP Sync"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Language Switcher */}
              <div className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 p-0.5">
                <Languages className="ml-2 mr-1 h-3.5 w-3.5 text-teal-600" />
                {LANG_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setLanguage(opt.code)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                      language === opt.code
                        ? "bg-[#0A1A3A] text-white"
                        : "text-slate-600 hover:text-[#0A1A3A]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowHistoryDrawer((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <MessageSquare className="h-3.5 w-3.5 text-teal-600" />
                {showHistoryDrawer ? "Hide Thread" : "Show Thread"}
              </button>
            </div>
          </div>

          {/* Center Interactive Portrait Stage */}
          <div className="mt-6 flex flex-col items-center text-center">
            <div className="relative flex flex-col items-center">
              <div className="relative h-72 w-72 overflow-hidden rounded-3xl border border-slate-200 bg-black shadow-lg sm:h-80 sm:w-80">
                <MusafirAvatarCanvas state={avatarState} getViseme={getViseme} className="h-full w-full" />

                {/* Clean subtle top-right state badge */}
                <div className="absolute right-3 top-3 rounded-full bg-black/70 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur-sm">
                  {avatarState}
                </div>
              </div>

              {/* Conversational Status Headline */}
              <div className="mt-4 flex items-center gap-2 text-base font-bold text-[#0A1A3A]">
                {avatarState === "processing" && <Loader2 className="h-4 w-4 animate-spin text-teal-600" />}
                <span>{statusHeadline}</span>
              </div>

              {/* Live Voice Caption / Active Response Readout */}
              <div className="mt-2 w-full max-w-2xl rounded-2xl border border-slate-100 bg-slate-50/90 px-4 py-3 text-sm text-slate-700">
                {liveTranscript && (
                  <div className="mb-1.5 text-xs font-medium text-teal-700">
                    You: &ldquo;{liveTranscript}&rdquo;
                  </div>
                )}
                {latestAssistant ? (
                  <p className="whitespace-pre-wrap leading-relaxed text-slate-800">{latestAssistant.content}</p>
                ) : (
                  <p className="text-slate-500">
                    Press Speak or type a question below. Ask about your live TradeCheck shipments, overdue invoices, landed profit, or general trade questions.
                  </p>
                )}

                {latestAssistant?.pending_approval_id && (
                  <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-left text-xs text-amber-950">
                    <div className="font-bold">Confirmation Required Before External Action</div>
                    {approvalStatusMap[latestAssistant.pending_approval_id] ? (
                      <div className="mt-1 font-semibold text-emerald-800">
                        {approvalStatusMap[latestAssistant.pending_approval_id]}
                      </div>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleDecideInlineApproval(latestAssistant.pending_approval_id, "approve")}
                          className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Confirm &amp; Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDecideInlineApproval(latestAssistant.pending_approval_id, "reject")}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancel Draft
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {(error || voiceNotice) && (
              <div className="mt-3 w-full max-w-2xl rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
                {error || voiceNotice}
              </div>
            )}

            {/* Primary Voice + Text Controls */}
            <div className="mt-5 flex w-full max-w-2xl flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleMicToggle}
                className={`inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold shadow-sm transition-all ${
                  avatarState === "listening"
                    ? "bg-teal-600 text-white hover:bg-teal-700"
                    : "bg-[#0A1A3A] text-white hover:bg-[#17306B]"
                }`}
              >
                {avatarState === "listening" ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                {avatarState === "listening" ? "Stop & Send Speech" : "Speak to MUSAFIR"}
              </button>

              {avatarState === "speaking" && (
                <button
                  type="button"
                  onClick={() => stopSpeechOutput(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  <Square className="h-3.5 w-3.5" />
                  Interrupt / Stop
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const next = !autoSpeak;
                  setAutoSpeak(next);
                  if (!next) stopSpeechOutput(false);
                }}
                title={autoSpeak ? "Mute voice output" : "Unmute voice output"}
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-3 text-xs font-semibold ${
                  autoSpeak
                    ? "border-teal-200 bg-teal-50 text-teal-800"
                    : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                {autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                {autoSpeak ? "Voice On" : "Muted"}
              </button>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={continuousMode}
                  onChange={(e) => setContinuousMode(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Hands-Free Loop
              </label>

              <button
                type="button"
                onClick={handleNewConversation}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>

            {/* Text Input Fallback (Also speaks automatically unless muted) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendTurn(undefined, "text");
              }}
              className="mt-4 flex w-full max-w-2xl items-center gap-2"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  language === "hi"
                    ? "ट्रेड, शिपमेंट, इनवॉइस या कोई भी सवाल टाइप करें (MUSAFIR बोलकर जवाब देगा)..."
                    : language === "gu"
                      ? "ટ્રેડ, શિપમેન્ટ, ઇન્વૉઇસ કે કોઈ પણ પ્રશ્ન લખો (MUSAFIR બોલીને જવાબ આપશે)..."
                      : "Type any question here — MUSAFIR answers with synchronized voice & text..."
                }
                className="flex-1 rounded-full border border-slate-200 px-4 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={avatarState === "processing" || !input.trim()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0A1A3A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#17306B] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </form>

            {/* Quick Conversation Starters */}
            <div className="mt-4 flex max-w-2xl flex-wrap justify-center gap-1.5">
              {QUICK_PROMPTS[language].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendTurn(prompt, "text")}
                  className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700 hover:border-teal-500 hover:bg-white hover:text-teal-700"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* SECONDARY COLUMN: PERSISTENT SESSIONS, TRANSCRIPT, CONTEXT & ADAPTER TELEMETRY */}
      {showHistoryDrawer && (
        <div className="flex flex-col gap-4 xl:col-span-5">
          {/* Context Filter + Voice Status */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Workspace Context &amp; Voice Engine
              </div>
              <button
                type="button"
                onClick={handleNewConversation}
                className="inline-flex items-center gap-1 rounded-full bg-[#0A1A3A] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#17306B]"
              >
                <Plus className="h-3 w-3" />
                New Session
              </button>
            </div>

            <select
              value={contextTxId}
              onChange={(e) => setContextTxId(e.target.value)}
              className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
            >
              <option value="">All Organisation Workspace Records</option>
              {transactions.map((t) => (
                <option key={t.id} value={t.id}>
                  Focus TX: {t.reference_code} — {t.title}
                </option>
              ))}
            </select>

            <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600 sm:grid-cols-2">
              <div className="min-w-0">
                LLM: <span className="break-all font-mono font-semibold">{statusInfo?.llm_provider || "deterministic_tools"}</span>
              </div>
              <div className="min-w-0">
                Voice: <span className="break-all font-mono font-semibold">{statusInfo?.tts_provider || "browser_web_speech_fallback"}</span>
              </div>
              <div className="min-w-0">
                Avatar: <span className="break-all font-mono font-semibold">{statusInfo?.rig_mode || "photoreal_landmark_canvas"}</span>
              </div>
              <div className="min-w-0">
                STT: <span className="break-all font-mono font-semibold">{statusInfo?.stt_provider || "browser_speech_recognition_fallback"}</span>
              </div>
            </div>

            {/* Session selector */}
            <div className="mt-3 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
              {conversations.slice(0, 6).map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedConvId(conv.id)}
                  className={`max-w-[180px] truncate rounded-full border px-3 py-1 text-[11px] ${
                    selectedConvId === conv.id
                      ? "border-teal-600 bg-teal-50 font-semibold text-teal-900"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {conv.title}
                </button>
              ))}
            </div>
          </div>

          {/* Full Persistent Message Log */}
          <div className="flex h-[52vh] flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-500">
              Conversation Transcript ({messages.length})
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.map((msg) => {
                const isUser = msg.role === "user";
                return (
                  <div key={msg.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs ${
                        isUser
                          ? "bg-[#0A1A3A] text-white"
                          : "border border-slate-200 bg-slate-50 text-slate-800"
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
                            className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200 hover:text-teal-700"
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
          </div>
        </div>
      )}
    </div>
  );
}
