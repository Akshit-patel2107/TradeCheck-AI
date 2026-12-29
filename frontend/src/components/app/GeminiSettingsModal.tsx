"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Sparkles, Trash2, X } from "lucide-react";
import { loadGeminiConfig, saveGeminiConfig, type GeminiModelOption } from "@/lib/geminiSettings";

interface GeminiSettingsModalProps {
  open: boolean;
  onClose: () => void;
  dark?: boolean;
  onSaved?: () => void;
}

export function GeminiSettingsModal({ open, onClose, dark = false, onSaved }: GeminiSettingsModalProps) {
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState<GeminiModelOption>("gemini-3.5-flash-lite");
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!open) return;
    const cfg = loadGeminiConfig();
    setApiKey(cfg.apiKey);
    setModel(cfg.model);
    setSavedNotice(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveGeminiConfig({ apiKey, model });
    setSavedNotice(true);
    onSaved?.();
    window.setTimeout(() => {
      onClose();
    }, 550);
  };

  const handleClear = () => {
    setApiKey("");
    saveGeminiConfig({ apiKey: "", model });
    setSavedNotice(true);
    onSaved?.();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Optional Gemini Intelligence Settings"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0F1D33]/55 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-[20px] border p-6 space-y-4 text-xs shadow-2xl ${
          dark ? "bg-[#0F1D33] border-white/15 text-white" : "bg-[#FCFBF7] border-[rgba(15,29,51,0.1)] text-[#0F1D33]"
        }`}
      >
        <div className="flex items-center justify-between border-b border-current/10 pb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0D9488]/15 text-[#0D9488]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-semibold">Optional Gemini AI Layer</h3>
              <p className="text-[11px] opacity-70">Supplemental insights alongside Verified Ledger truth</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-current/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 font-semibold">
              <KeyRound className="h-3.5 w-3.5 text-[#0D9488]" />
              Gemini API Key (Optional · Browser-Only)
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIza... (leave empty for Verified Ledger / Server Mode)"
              className="w-full min-h-[42px] rounded-xl border border-current/15 bg-transparent px-3.5 py-2 font-mono text-xs focus:border-[#0D9488] focus:outline-none"
            />
            <p className="mt-1 text-[10px] opacity-70 leading-relaxed">
              Stored locally in your browser (`localStorage`). TradeCheck works 100% offline/without a key using deterministic Verified Ledger calculations.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block font-semibold">Model Selection</label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite", sub: "Fast Q&A & Peeks" },
                  { id: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview", sub: "Deep Regulatory Analysis" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setModel(m.id)}
                  className={`rounded-xl border p-2.5 text-left transition-colors ${
                    model === m.id
                      ? "border-[#0D9488] bg-[#0D9488]/12"
                      : "border-current/15 hover:border-[#0D9488]/50"
                  }`}
                >
                  <p className="font-semibold">{m.label}</p>
                  <p className="text-[10px] opacity-70">{m.sub}</p>
                </button>
              ))}
            </div>
          </div>

          {savedNotice && (
            <div className="flex items-center gap-1.5 rounded-xl bg-[#0D9488]/15 px-3 py-2 text-[11px] font-semibold text-[#0D9488]">
              <CheckCircle2 className="h-3.5 w-3.5" /> Preferences updated
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={handleClear}
              className="tc-btn inline-flex min-h-[40px] items-center gap-1.5 border border-current/15 px-3 text-xs font-semibold opacity-80 hover:opacity-100"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear Key
            </button>
            <button
              type="submit"
              className="tc-btn inline-flex min-h-[40px] items-center gap-1.5 bg-[#0D9488] px-4 text-xs font-semibold text-white hover:bg-[#0F766E]"
            >
              Save AI Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
