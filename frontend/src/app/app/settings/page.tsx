"use client";

import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, CheckCircle2, CreditCard, KeyRound, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AppPageHeader, BannerAlert, SurfaceCard, accentBtnCls, inputCls, secondaryBtnCls, selectCls } from "@/components/app/ui";
import { loadGeminiConfig, saveGeminiConfig, type GeminiModelOption } from "@/lib/geminiSettings";

export default function SettingsPage() {
  const { activeOrg } = useAuth();
  const { data: org, isError, error } = useQuery<any>({
    queryKey: ["current-org", activeOrg?.id],
    queryFn: () => apiFetch("/organisations/current"),
    enabled: Boolean(activeOrg),
  });

  const [geminiKey, setGeminiKey] = useState("");
  const [geminiModel, setGeminiModel] = useState<GeminiModelOption>("gemini-3.5-flash-lite");
  const [geminiStatus, setGeminiStatus] = useState<string | null>(null);

  useEffect(() => {
    const cfg = loadGeminiConfig();
    setGeminiKey(cfg.apiKey);
    setGeminiModel(cfg.model);
  }, []);

  const handleSaveGemini = (e: React.FormEvent) => {
    e.preventDefault();
    saveGeminiConfig({ apiKey: geminiKey, model: geminiModel });
    setGeminiStatus(
      geminiKey.trim()
        ? `Saved locally with ${geminiModel}. Non-blocking Gemini enrichment is active.`
        : "Cleared client Gemini key — Opportunity Map and MUSAFIR will run on Verified Ledger fallback."
    );
  };

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Workspace Configuration"
        title="Organisation Settings"
        description="Organisation profile, subscription quota, and multi-tenant data isolation controls."
      />

      {isError && (
        <BannerAlert tone="error">
          {error instanceof Error ? error.message : "Failed to load organisation settings."}
        </BannerAlert>
      )}

      <div className="grid lg:grid-cols-2 gap-5">
        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[var(--tc-teal)]" />
              Organisation Identity
            </span>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="min-w-0 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3.5">
              <span className="text-[var(--tc-ink-muted)]">Organisation Name</span>
              <p title={org?.name || activeOrg?.name || ""} className="font-semibold text-[var(--tc-ink)] mt-1 truncate">
                {org?.name || activeOrg?.name}
              </p>
            </div>
            <div className="min-w-0 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3.5">
              <span className="text-[var(--tc-ink-muted)]">Jurisdiction</span>
              <p className="font-semibold text-[var(--tc-ink)] mt-1">{org?.country || "India"}</p>
            </div>
            <div className="min-w-0 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3.5">
              <span className="text-[var(--tc-ink-muted)]">DGFT IEC Code</span>
              <p className="font-mono font-semibold text-[var(--tc-ink)] mt-1 truncate">{org?.iec_code || "Not set"}</p>
            </div>
            <div className="min-w-0 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3.5">
              <span className="text-[var(--tc-ink-muted)]">Your Role</span>
              <p className="font-semibold text-[var(--tc-teal)] mt-1 uppercase truncate">
                {(org?.role || "").replace(/_/g, " ")}
              </p>
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[var(--tc-teal)]" />
              Subscription Tier &amp; Metering
            </span>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="min-w-0 p-3.5 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)]">
              <span className="text-[var(--tc-ink-muted)]">Plan Tier</span>
              <p className="font-semibold text-base text-[var(--tc-ink)] mt-1 truncate">
                {org?.subscription?.plan_tier || "FREE"}
              </p>
            </div>
            <div className="min-w-0 p-3.5 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)]">
              <span className="text-[var(--tc-ink-muted)]">Monthly Doc Limit</span>
              <p className="font-mono font-semibold text-base text-[var(--tc-ink)] mt-1 tabular-nums">
                {org?.subscription?.monthly_doc_limit ?? 25}
              </p>
            </div>
            <div className="min-w-0 p-3.5 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)]">
              <span className="text-[var(--tc-ink-muted)]">Seat Limit</span>
              <p className="font-mono font-semibold text-base text-[var(--tc-ink)] mt-1 tabular-nums">
                {org?.subscription?.seats_limit ?? 3}
              </p>
            </div>
          </div>
        </SurfaceCard>
      </div>

      <SurfaceCard
        title={
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--tc-teal)]" />
            Active Security Guarantees
          </span>
        }
      >
        <p className="text-sm leading-relaxed text-[var(--tc-ink-body)]">
          All documents uploaded to this organisation are stored privately, accessed exclusively via short-lived HMAC signed URLs, sanitized against embedded prompt-injection patterns, and isolated at both the API dependency and PostgreSQL RLS layers.
        </p>
      </SurfaceCard>

      <SurfaceCard
        title={
          <span className="inline-flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--tc-teal)]" />
            Optional Gemini Deep Intelligence (Client Key &amp; Model)
          </span>
        }
        subtitle="Connect an optional browser-local Google Gemini API key to unlock live grounded Deep Insights in Opportunity Map and MUSAFIR AI. Deterministic Verified Ledger intelligence always works without a key."
        action={
          <span
            className={`tc-chip border px-2.5 py-0.5 text-[11px] font-semibold ${
              geminiKey.trim()
                ? "border-[var(--tc-teal)]/30 bg-[var(--tc-teal-soft)] text-[var(--tc-teal)]"
                : "border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)]"
            }`}
          >
            {geminiKey.trim() ? "Gemini Key Configured" : "Verified Ledger Only"}
          </span>
        }
      >
        <form onSubmit={handleSaveGemini} className="space-y-4">
          {geminiStatus && (
            <BannerAlert tone="success">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                {geminiStatus}
              </span>
            </BannerAlert>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
            <div className="sm:col-span-7 min-w-0">
              <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--tc-ink-body)] mb-1.5">
                <KeyRound className="h-3.5 w-3.5 text-[var(--tc-teal)]" />
                Google Gemini API Key (stored strictly in local browser storage)
              </label>
              <input
                type="password"
                autoComplete="off"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIzaSy... (leave blank for Verified Ledger fallback)"
                className={`${inputCls} font-mono`}
              />
            </div>
            <div className="sm:col-span-5 min-w-0">
              <label className="block text-xs font-medium text-[var(--tc-ink-body)] mb-1.5">
                Preferred Model
              </label>
              <select
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value as GeminiModelOption)}
                className={`${selectCls} w-full`}
              >
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Low-Latency Trade Intel)</option>
                <option value="gemini-3-flash-preview">gemini-3-flash-preview (Deep Policy &amp; Duty Analysis)</option>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-[var(--tc-ink-muted)]">
              Requests never transmit workspace credentials; only structured corridor metrics &amp; prompts are sent directly to Gemini.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              {geminiKey.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setGeminiKey("");
                    saveGeminiConfig({ apiKey: "", model: geminiModel });
                    setGeminiStatus("Gemini key removed from browser storage.");
                  }}
                  className={secondaryBtnCls}
                >
                  <Trash2 className="h-3.5 w-3.5 text-[var(--tc-red)]" />
                  Clear Key
                </button>
              )}
              <button type="submit" className={accentBtnCls}>
                Save Gemini Config
              </button>
            </div>
          </div>
        </form>
      </SurfaceCard>
    </div>
  );
}
