"use client";

import React, { useState } from "react";
import { Bot, Send, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { accentBtnCls, inputCls } from "@/components/app/ui";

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
    <div className="bg-white border border-slate-200/85 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col h-[580px] overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200/75 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
            <Sparkles className="w-3.5 h-3.5" />
          </span>
          <h3 className="text-sm font-semibold text-slate-900">TradeCheck AI Copilot</h3>
        </div>
        <div className="flex items-center gap-1 flex-wrap">
          {COPILOT_LANG_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              onClick={() => setLangPref(opt.code)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                langPref === opt.code
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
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
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 leading-relaxed">
              Ask questions grounded directly in this transaction&apos;s extracted fields, document pages, LC checks, and India EXIM regulatory rules.
            </div>
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void ask(q)}
                  className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-teal-600 hover:text-teal-800 text-slate-700 font-medium transition-colors"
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
                  ? "bg-[#0A1A3A] text-white"
                  : "bg-slate-50 border border-slate-200/80 text-slate-800"
              }`}
            >
              {t.role === "assistant" && (
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-teal-700 mb-1.5">
                  <span className="flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5" />
                    <span>Grounded Synthesis ({t.meta?.provider_used || "rag"})</span>
                  </span>
                  {t.meta?.response_style && (
                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[9px] font-mono uppercase text-slate-700">
                      {t.meta.detected_language || t.meta.response_style}
                    </span>
                  )}
                </div>
              )}
              {t.content}
              {t.meta?.citations && t.meta.citations.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-200 flex flex-wrap gap-1.5">
                  {t.meta.citations.map((c, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono text-slate-600"
                    >
                      {c.source} · {c.rule}
                    </span>
                  ))}
                </div>
              )}
              {t.meta?.disclaimer && (
                <p className="mt-2 text-[10px] text-slate-500 italic">{t.meta.disclaimer}</p>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="text-xs text-slate-500 font-medium">
            Synthesizing evidence across extracted trade documents...
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
        className="p-3.5 border-t border-slate-200/75 bg-slate-50/40 flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask in English, हिंदी, ગુજરાતી, Hinglish, or Gujlish..."
          className={`${inputCls} flex-1`}
        />
        <button type="submit" disabled={loading || !input.trim()} className={accentBtnCls}>
          <Send className="w-3.5 h-3.5" />
          Ask
        </button>
      </form>
    </div>
  );
}
