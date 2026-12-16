"use client";

import React, { useState } from "react";
import { Bot, Send, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api";

interface CopilotResponse {
  answer: string;
  provider_used: string;
  detected_language?: string;
  response_style?: string;
  citations: { source: string; rule: string }[];
  disclaimer: string;
}

const COPILOT_LANG_OPTIONS = [
  { code: "auto", label: "Auto" },
  { code: "en", label: "EN" },
  { code: "hi", label: "हिंदी" },
  { code: "gu", label: "ગુજરાતી" },
  { code: "hinglish", label: "Hinglish" },
  { code: "gujlish", label: "Gujlish" },
];

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  meta?: CopilotResponse;
}

const SUGGESTED_QUESTIONS = [
  "Why was my invoice flagged?",
  "Compare my invoice and packing list.",
  "Which documents are missing?",
  "Aa invoice ma GST calculation sachu che?",
  "Mera LC discrepancy aur critical issues explain karo.",
  "Generate a summary for my documentation team.",
];

export function CopilotPanel({ transactionId }: { transactionId: string }) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [langPref, setLangPref] = useState("auto");
  const [loading, setLoading] = useState(false);

  const ask = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || loading) return;
    setTurns((prev) => [...prev, { role: "user", content: q }]);
    setInput("");
    setLoading(true);
    try {
      const res = await apiFetch<CopilotResponse>(`/transactions/${transactionId}/copilot`, {
        method: "POST",
        body: JSON.stringify({ question: q, preferred_language: langPref }),
      });
      setTurns((prev) => [...prev, { role: "assistant", content: res.answer, meta: res }]);
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        { role: "assistant", content: err instanceof Error ? err.message : "Copilot query failed." },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white border border-[#E2E8ED] rounded-xl flex flex-col h-[560px]">
      <div className="px-5 py-3.5 border-b border-[#E2E8ED] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#168C85]" />
          <h3 className="text-sm font-bold text-[#14283D]">TradeCheck AI Copilot</h3>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {COPILOT_LANG_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              onClick={() => setLangPref(opt.code)}
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                langPref === opt.code
                  ? "bg-[#14283D] text-white border-[#14283D]"
                  : "bg-[#F5F7F8] text-[#475569] border-[#E2E8ED] hover:border-[#168C85]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {turns.length === 0 && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#F5F7F8] border border-[#E2E8ED] text-xs text-[#233244]">
              Ask questions grounded directly in this transaction&apos;s extracted fields, document pages, LC checks, and India EXIM regulatory rules.
            </div>
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void ask(q)}
                  className="text-xs px-3 py-1.5 rounded-lg border border-[#E2E8ED] bg-white hover:border-[#168C85] text-[#14283D] font-medium transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, idx) => (
          <div key={idx} className={`flex ${t.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-2xl rounded-xl p-4 text-xs leading-relaxed whitespace-pre-wrap ${
                t.role === "user"
                  ? "bg-[#14283D] text-white"
                  : "bg-[#F5F7F8] border border-[#E2E8ED] text-[#233244]"
              }`}
            >
              {t.role === "assistant" && (
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#168C85] mb-1.5">
                  <span className="flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5" />
                    <span>Grounded Synthesis ({t.meta?.provider_used || "rag"})</span>
                  </span>
                  {t.meta?.response_style && (
                    <span className="px-1.5 py-0.5 rounded bg-white border border-[#E2E8ED] text-[9px] font-mono uppercase text-[#14283D]">
                      {t.meta.detected_language || t.meta.response_style}
                    </span>
                  )}
                </div>
              )}
              {t.content}
              {t.meta?.citations && t.meta.citations.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-[#E2E8ED] flex flex-wrap gap-1.5">
                  {t.meta.citations.map((c, i) => (
                    <span key={i} className="px-2 py-0.5 rounded bg-white border border-[#E2E8ED] text-[10px] font-mono text-[#738091]">
                      {c.source} · {c.rule}
                    </span>
                  ))}
                </div>
              )}
              {t.meta?.disclaimer && (
                <p className="mt-2 text-[10px] text-[#738091] italic">{t.meta.disclaimer}</p>
              )}
            </div>
          </div>
        ))}
        {loading && <p className="text-xs text-[#738091]">Retrieving transaction context...</p>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
        className="p-3 border-t border-[#E2E8ED] flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask in English, हिंदी, ગુજરાતી, Hinglish, or Gujlish..."
          className="flex-1 px-3.5 py-2.5 rounded-lg border border-[#E2E8ED] text-xs focus:outline-none focus:border-[#168C85]"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#168C85] hover:bg-[#106F69] text-white text-xs font-semibold disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          Ask
        </button>
      </form>
    </div>
  );
}
