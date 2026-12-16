"use client";

import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  XCircle,
} from "lucide-react";
import { API_BASE, apiFetch, refreshAccessToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type VisualState = "idle" | "listening" | "thinking" | "speaking" | "confirmation" | "error";
type LangCode = "en" | "hi" | "gu";

const LANG_OPTIONS: { code: LangCode; label: string; bcp47: string }[] = [
  { code: "en", label: "English", bcp47: "en-IN" },
  { code: "hi", label: "हिन्दी (Hindi)", bcp47: "hi-IN" },
  { code: "gu", label: "ગુજરાતી (Gujarati)", bcp47: "gu-IN" },
];

const QUICK_PROMPTS: Record<LangCode, string[]> = {
  en: [
    "Show overdue export invoices and total exposure",
    "Which shipments are currently delayed?",
    "Stage a payment reminder for my overdue invoice",
    "How do I calculate FOB vs CIF landed profit?",
  ],
  hi: [
    "मेरी बकाया निर्यात इनवॉइस दिखाएं",
    "कौन से शिपमेंट में देरी हो रही है?",
    "ओवरड्यू इनवॉइस के लिए रिमाइंडर ड्राफ्ट तैयार करें",
  ],
  gu: [
    "મારા બાકી એક્સપોર્ટ ઇન્વૉઇસ બતાવો",
    "કયા શિપમેન્ટ મોડા પડ્યા છે?",
    "ઓવરડ્યુ ઇન્વૉઇસ માટે રિમાઇન્ડર ડ્રાફ્ટ તૈયાર કરો",
  ],
};

export default function MusafirPage() {
  const { activeOrg } = useAuth();
  const qc = useQueryClient();

  const [language, setLanguage] = useState<LangCode>("en");
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [contextTxId, setContextTxId] = useState<string>("");
  const [input, setInput] = useState("");
  const [visualState, setVisualState] = useState<VisualState>("idle");
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [approvalStatusMap, setApprovalStatusMap] = useState<Record<string, string>>({});

  const recognitionRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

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

  const stopAllAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setVisualState((prev) => (prev === "speaking" ? "idle" : prev));
  };

  const speakResponse = async (text: string, lang: LangCode, hasConfirmation: boolean) => {
    stopAllAudio();
    if (!text.trim()) return;

    try {
      setVisualState("speaking");
      const token = typeof window !== "undefined" ? localStorage.getItem("tc_access_token") : null;
      const orgId = typeof window !== "undefined" ? localStorage.getItem("tc_org_id") : null;

      const doTtsFetch = (overrideToken?: string | null) =>
        fetch(`${API_BASE}/musafir/tts`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(overrideToken ?? token ? { Authorization: `Bearer ${overrideToken ?? token}` } : {}),
            ...(orgId ? { "X-Organisation-Id": orgId } : {}),
          },
          body: JSON.stringify({ text: text.slice(0, 1200), language: lang }),
        });

      let res = await doTtsFetch();
      if (res.status === 401) {
        const refreshed = await refreshAccessToken();
        if (refreshed) res = await doTtsFetch(refreshed);
      }

      if (res.ok && res.headers.get("content-type")?.includes("audio")) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          setVisualState(hasConfirmation ? "confirmation" : "idle");
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          audioRef.current = null;
          setVisualState(hasConfirmation ? "confirmation" : "idle");
        };
        await audio.play();
        return;
      }

      // Honest calibrated browser speech synthesis fallback when neural TTS keys are unconfigured
      const meta = res.ok ? await res.json().catch(() => null) : null;
      const bcp = meta?.voice_profile?.lang || LANG_OPTIONS.find((l) => l.code === lang)?.bcp47 || "en-IN";
      const pitch = meta?.voice_profile?.pitch ?? 0.86;
      const rate = meta?.voice_profile?.rate ?? 0.95;

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = bcp;
        utter.pitch = pitch;
        utter.rate = rate;
        const voices = window.speechSynthesis.getVoices();
        const preferred =
          voices.find((v) => v.lang.toLowerCase().startsWith(lang) && /male|rishi|prabhat|madhur|david/i.test(v.name)) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(lang)) ||
          voices.find((v) => v.lang.toLowerCase().startsWith("en-in"));
        if (preferred) utter.voice = preferred;
        utter.onend = () => setVisualState(hasConfirmation ? "confirmation" : "idle");
        utter.onerror = () => setVisualState(hasConfirmation ? "confirmation" : "idle");
        window.speechSynthesis.speak(utter);
      } else {
        setVisualState(hasConfirmation ? "confirmation" : "idle");
      }
    } catch {
      setVisualState(hasConfirmation ? "confirmation" : "idle");
    }
  };

  const handleSendMessage = async (overrideText?: string, mode: "text" | "voice" = "text") => {
    const queryText = (overrideText ?? input).trim();
    if (!queryText) return;

    stopAllAudio();
    setError(null);
    if (!overrideText) setInput("");
    setVisualState("thinking");

    try {
      const res = await apiFetch<any>("/musafir/chat", {
        method: "POST",
        body: JSON.stringify({
          conversation_id: selectedConvId,
          message: queryText,
          preferred_language: language,
          input_mode: mode,
          context_transaction_id: contextTxId || null,
        }),
      });

      if (res?.conversation_id && res.conversation_id !== selectedConvId) {
        setSelectedConvId(res.conversation_id);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["musafir-convs", activeOrg?.id] }),
        qc.invalidateQueries({ queryKey: ["musafir-msgs", activeOrg?.id, res.conversation_id] }),
      ]);

      const hasPending = Boolean(res?.message?.pending_approval_id);
      if (autoSpeak && res?.message?.content) {
        await speakResponse(res.message.content, language, hasPending);
      } else {
        setVisualState(hasPending ? "confirmation" : "idle");
      }
    } catch (err) {
      setVisualState("error");
      setError(err instanceof Error ? err.message : "MUSAFIR encountered an error.");
    }
  };

  const handleToggleMic = () => {
    setVoiceNote(null);
    if (visualState === "speaking") {
      // Barge-in interruption: stop MUSAFIR speaking and immediately capture voice
      stopAllAudio();
    }

    if (visualState === "listening" && recognitionRef.current) {
      recognitionRef.current.stop();
      setVisualState("idle");
      return;
    }

    const SpeechRec =
      typeof window !== "undefined"
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRec) {
      setVoiceNote(
        "Live browser SpeechRecognition is unavailable in this browser session. Type your question below or upload audio via /musafir/stt."
      );
      return;
    }

    const rec = new SpeechRec();
    rec.lang = LANG_OPTIONS.find((l) => l.code === language)?.bcp47 || "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;
    setVisualState("listening");

    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      setVisualState("idle");
      if (transcript) {
        setInput(transcript);
        void handleSendMessage(transcript, "voice");
      }
    };
    rec.onerror = () => {
      setVisualState("error");
      setVoiceNote("Microphone permission denied or speech capture unavailable.");
    };
    rec.onend = () => {
      setVisualState((curr) => (curr === "listening" ? "idle" : curr));
    };
    rec.start();
  };

  const handleNewConversation = async () => {
    setError(null);
    stopAllAudio();
    try {
      const conv = await apiFetch<any>("/musafir/conversations", {
        method: "POST",
        body: JSON.stringify({
          title: "New Trade Advisory Session",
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
        body: JSON.stringify({ decision, decision_note: "Confirmed via MUSAFIR AI workspace" }),
      });
      setApprovalStatusMap((prev) => ({ ...prev, [approvalId]: `${res.status}: ${res.execution_result}` }));
      setVisualState("idle");
      await qc.invalidateQueries({ queryKey: ["ops-approvals", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm approval.");
    }
  };

  const ringClass =
    visualState === "listening"
      ? "ring-4 ring-teal-400 animate-pulse"
      : visualState === "thinking"
        ? "ring-4 ring-amber-400 animate-pulse"
        : visualState === "speaking"
          ? "ring-4 ring-sky-400"
          : visualState === "confirmation"
            ? "ring-4 ring-amber-500"
            : visualState === "error"
              ? "ring-4 ring-red-500"
              : "ring-2 ring-slate-200";

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left Column: MUSAFIR Persona + Conversation Memory */}
      <div className="space-y-4 lg:col-span-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-4">
            <div className={`relative h-20 w-20 shrink-0 overflow-hidden rounded-full bg-slate-900 transition-all ${ringClass}`}>
              <img
                src="/assets/musafir-avatar.jpg"
                alt="MUSAFIR AI — TradeCheck Trade Advisor"
                className="h-full w-full object-cover object-top"
              />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-teal-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                MUSAFIR AI
              </div>
              <h1 className="mt-1 text-lg font-bold text-[#0A1A3A]">Multilingual Trade Advisor</h1>
              <p className="text-xs capitalize text-slate-500">
                Status: <span className="font-semibold text-[#0A1A3A]">{visualState}</span>
              </p>
            </div>
          </div>

          {/* Language Selector + Auto Speak + Interrupt */}
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <Languages className="h-3.5 w-3.5 text-teal-600" />
                Voice &amp; Response Language
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {LANG_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setLanguage(opt.code)}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-medium ${
                      language === opt.code
                        ? "border-teal-600 bg-teal-50 text-teal-800"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label.split(" ")[0]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={autoSpeak}
                  onChange={(e) => setAutoSpeak(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Speak replies aloud (Baritone)
              </label>
              {visualState === "speaking" && (
                <button
                  type="button"
                  onClick={stopAllAudio}
                  className="inline-flex items-center gap-1 rounded-full bg-red-50 px-3 py-1 font-semibold text-red-700 hover:bg-red-100"
                >
                  <Square className="h-3 w-3" />
                  Interrupt
                </button>
              )}
            </div>

            {/* Honest Voice & AI Adapter Telemetry */}
            <div className="rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
              <div>
                Reasoning: <span className="font-mono font-semibold">{statusInfo?.llm_provider || "deterministic_workspace"}</span>
              </div>
              <div>
                Voice Synth:{" "}
                <span className="font-mono font-semibold">
                  {statusInfo?.neural_voice_configured ? statusInfo.tts_provider : "calibrated_web_speech_fallback"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Conversation Sessions */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Persistent Sessions
            </h2>
            <button
              type="button"
              onClick={handleNewConversation}
              className="inline-flex items-center gap-1 rounded-full bg-[#0A1A3A] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#17306B]"
            >
              <Plus className="h-3 w-3" />
              New Chat
            </button>
          </div>
          <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto">
            {conversations.length === 0 ? (
              <p className="text-xs text-slate-500">Send a message to start your first persistent MUSAFIR thread.</p>
            ) : (
              conversations.map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedConvId(conv.id)}
                  className={`w-full rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                    selectedConvId === conv.id
                      ? "border-teal-500 bg-teal-50/60 font-semibold text-[#0A1A3A]"
                      : "border-slate-100 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <div className="truncate">{conv.title}</div>
                  <div className="mt-0.5 text-[10px] uppercase text-slate-400">{conv.preferred_language}</div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Right Column: Live Chat, Tool Citations, Voice Capture & Inline Approvals */}
      <div className="flex h-[78vh] flex-col rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
          <div className="text-sm font-bold text-[#0A1A3A]">Live Workspace Conversation</div>
          <select
            value={contextTxId}
            onChange={(e) => setContextTxId(e.target.value)}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
          >
            <option value="">All Workspace Records (No TX filter)</option>
            {transactions.map((t) => (
              <option key={t.id} value={t.id}>
                Context: {t.reference_code} — {t.title}
              </option>
            ))}
          </select>
        </div>

        {(error || voiceNote) && (
          <div className="mx-5 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
            {error || voiceNote}
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {messages.length === 0 && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <div className="text-sm font-bold text-[#0A1A3A]">
                Ask MUSAFIR anything about your shipments, invoices, margins, compliance, or global trade
              </div>
              <div className="flex flex-wrap gap-2">
                {QUICK_PROMPTS[language].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSendMessage(prompt, "text")}
                    className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-500 hover:text-teal-700"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === "user";
            const resolvedStatus = msg.pending_approval_id ? approvalStatusMap[msg.pending_approval_id] : null;
            return (
              <div key={msg.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                    isUser
                      ? "bg-[#0A1A3A] text-white"
                      : "border border-slate-200 bg-slate-50 text-slate-800"
                  }`}
                >
                  <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>

                  {!isUser && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-500">
                      <button
                        type="button"
                        onClick={() => void speakResponse(msg.content, (msg.language as LangCode) || language, Boolean(msg.pending_approval_id))}
                        className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200 hover:text-teal-700"
                      >
                        <Volume2 className="h-3 w-3" />
                        Listen
                      </button>
                      {msg.tool_calls_log?.map((tc: any, idx: number) => (
                        <span key={idx} className="rounded bg-teal-50 px-2 py-0.5 font-mono text-[10px] text-teal-800">
                          Tool: {tc.tool}
                        </span>
                      ))}
                      {msg.citations?.map((cit: any, idx: number) => (
                        <span key={idx} className="rounded bg-white px-2 py-0.5 text-[10px] text-slate-600 ring-1 ring-slate-200">
                          Ref: {typeof cit === "string" ? cit : `${cit.source}${cit.detail ? ` — ${cit.detail}` : ""}`}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.pending_approval_id && (
                    <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                      <div className="font-bold">Confirmation Required Before Sending</div>
                      {resolvedStatus ? (
                        <div className="mt-1 font-medium text-emerald-800">{resolvedStatus}</div>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleDecideInlineApproval(msg.pending_approval_id, "approve")}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Confirm &amp; Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDecideInlineApproval(msg.pending_approval_id, "reject")}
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
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {/* Input + Mic Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendMessage(undefined, "text");
          }}
          className="flex items-center gap-2 border-t border-slate-100 p-4"
        >
          <button
            type="button"
            onClick={handleToggleMic}
            title={visualState === "listening" ? "Stop listening" : "Speak in selected language"}
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors ${
              visualState === "listening"
                ? "border-teal-600 bg-teal-600 text-white"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-500 hover:text-teal-700"
            }`}
          >
            {visualState === "listening" ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              language === "hi"
                ? "ट्रेड, शिपमेंट, इनवॉइस या कम्प्लायंस के बारे में पूछें..."
                : language === "gu"
                  ? "ટ્રેડ, શિપમેન્ટ, ઇન્વૉઇસ કે નિયમો વિશે પૂછો..."
                  : "Ask MUSAFIR about overdue invoices, shipment delays, margins, or trade rules..."
            }
            className="flex-1 rounded-full border border-slate-200 px-4 py-2.5 text-sm focus:border-teal-500 focus:outline-none"
          />

          <button
            type="submit"
            disabled={visualState === "thinking" || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0A1A3A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#17306B] disabled:opacity-50"
          >
            {visualState === "thinking" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
