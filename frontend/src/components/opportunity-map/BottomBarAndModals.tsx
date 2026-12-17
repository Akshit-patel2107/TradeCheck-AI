"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Download,
  FolderKanban,
  Globe2,
  Home,
  Loader2,
  LogOut,
  Map as MapIcon,
  Mic,
  Route,
  Send,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import type {
  CatalogCountry,
  CountryDetailPayload,
  CountrySummaryMarker,
  FilterMode,
  GlobeConfig,
  MapTheme,
  TimeframeMode,
  ViewMode,
} from "./types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

interface BottomHUDProps {
  theme: MapTheme;
  viewMode: ViewMode;
  onChangeViewMode: (v: ViewMode) => void;
  timeframe: TimeframeMode;
  onChangeTimeframe: (t: TimeframeMode) => void;
  month: number;
  onChangeMonth: (m: number) => void;
  compareList: string[];
  allCountries: CountrySummaryMarker[];
  onRemoveCompare: (iso3: string) => void;
  onOpenCompareModal: () => void;
  origin: CatalogCountry;
  selectedCountry: CountrySummaryMarker | null;
  filterMode: FilterMode;
  onChangeFilter: (f: FilterMode) => void;
  musafirInput: string;
  onChangeMusafirInput: (s: string) => void;
  onAskMusafir: (q?: string) => void;
  musafirAnswer: { answer: string; cited_sources: string[]; provider?: string } | null;
  musafirLoading: boolean;
  onDismissMusafir: () => void;
  cachePolicy: string;
  userName?: string;
  orgName?: string;
  onLogout?: () => void;
}

export function BottomHUD({
  theme,
  viewMode,
  onChangeViewMode,
  timeframe,
  onChangeTimeframe,
  month,
  onChangeMonth,
  compareList,
  allCountries,
  onRemoveCompare,
  onOpenCompareModal,
  origin,
  selectedCountry,
  filterMode,
  onChangeFilter,
  musafirInput,
  onChangeMusafirInput,
  onAskMusafir,
  musafirAnswer,
  musafirLoading,
  onDismissMusafir,
  cachePolicy,
  userName = "AKSHIT",
  orgName = "VA LOGISTICS",
  onLogout,
}: BottomHUDProps) {
  const isDark = theme === "dark";
  const glassCls = isDark
    ? "bg-[#0F1D33]/90 border-white/15 text-white shadow-[0_14px_34px_rgba(0,0,0,0.45)]"
    : "bg-white/85 border-slate-900/10 text-[#0F1D33] shadow-[0_12px_36px_-10px_rgba(15,29,51,0.10),0_2px_8px_rgba(15,29,51,0.04)]";
  const mutedCls = isDark ? "text-white/75" : "text-[#475569]";

  const initials = (userName || "A")
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || "")
    .join("");

  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-30 flex flex-col gap-2">
      {/* Grounded MUSAFIR Inline Reply Bubble */}
      {musafirAnswer && (
        <div className="pointer-events-auto mx-auto w-full max-w-xl">
          <div style={{ backdropFilter: "blur(20px)" }} className={`rounded-[18px] border px-4 py-3 text-xs shadow-xl ${glassCls}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]" />
                <div>
                  <p className="leading-relaxed">{musafirAnswer.answer}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {musafirAnswer.cited_sources?.map((s) => (
                      <span key={s} className="tc-chip bg-[#E6F5F2] px-2 py-0.5 font-mono text-[9px] font-semibold text-[#0D9488]">
                        {s}
                      </span>
                    ))}
                    <Link
                      href={`/app/musafir`}
                      className="text-[10px] font-semibold text-[#4F46E5] hover:underline ml-1"
                    >
                      Continue in MUSAFIR Studio →
                    </Link>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onDismissMusafir}
                aria-label="Close MUSAFIR reply"
                className="rounded-full p-1 hover:bg-current/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DETACHED FLOATING BOTTOM ISLANDS (Bottom-Left | Bottom-Center | Bottom-Right) */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-2.5">
        {/* BOTTOM-LEFT: Quick Filters + Active Corridor Arc Pill + AKSHIT · VA LOGISTICS Profile Card */}
        <div className="pointer-events-auto hidden lg:flex flex-col items-start gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedCountry && (
              <div
                style={{ backdropFilter: "blur(20px)" }}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] ${glassCls}`}
              >
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-[#0D9488]">
                  Active Corridor
                </span>
                <span className="font-semibold whitespace-nowrap">
                  {origin.flag} {origin.iso3} → {selectedCountry.flag} {selectedCountry.iso3}
                </span>
                <span className={`font-mono text-[10px] ${mutedCls} whitespace-nowrap`}>
                  · {selectedCountry.transit_days}d ({selectedCountry.freight_basis})
                </span>
                <svg width="42" height="14" viewBox="0 0 76 28" aria-hidden="true" className="shrink-0">
                  <path d="M6 22 Q 38 2, 70 18" stroke="#4F46E5" strokeWidth="2.5" fill="none" strokeDasharray="3 2" />
                  <circle cx="6" cy="22" r="3" fill="#06B6D4" />
                  <circle cx="70" cy="18" r="3.5" fill="#0D9488" />
                </svg>
              </div>
            )}

            <div className="flex items-center gap-1">
              {(["all", "genuine_gap", "high_score"] as FilterMode[]).map((fm) => (
                <button
                  key={fm}
                  type="button"
                  onClick={() => onChangeFilter(fm)}
                  style={{ backdropFilter: "blur(20px)" }}
                  className={`tc-chip tc-btn border px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                    filterMode === fm ? "border-[#0D9488] bg-[#0D9488] text-white" : glassCls
                  }`}
                >
                  {fm === "all" ? "All" : fm === "genuine_gap" ? "Genuine Gap" : "Top 72+"}
                </button>
              ))}
            </div>
          </div>

          <div
            style={{ backdropFilter: "blur(20px)" }}
            className={`inline-flex items-center gap-3 rounded-[16px] border px-3 py-1.5 ${glassCls}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0F1D33] text-[10px] font-semibold text-white">
                {initials}
              </div>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[11px] font-semibold">{userName}</p>
                <p className={`truncate text-[9px] font-mono ${mutedCls}`}>{orgName}</p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Link
                href="/app"
                title="Command Centre"
                aria-label="Command Centre"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                  isDark ? "border-white/15 hover:border-[#14B8A6]" : "border-slate-900/10 bg-[#F8FAFC] hover:border-[#0D9488]"
                }`}
              >
                <Home className="h-3 w-3" />
              </Link>
              <Link
                href="/app/transactions"
                title="Transactions"
                aria-label="Transactions"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                  isDark ? "border-white/15 hover:border-[#14B8A6]" : "border-slate-900/10 bg-[#F8FAFC] hover:border-[#0D9488]"
                }`}
              >
                <FolderKanban className="h-3 w-3" />
              </Link>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  title="Sign out"
                  aria-label="Sign out"
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                    isDark ? "border-white/15 hover:border-red-400" : "border-slate-900/10 bg-[#F8FAFC] hover:border-red-300"
                  }`}
                >
                  <LogOut className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* BOTTOM-CENTER: Segmented View Switcher (Globe | Map | Routes) + Ask MUSAFIR AI Prompt Bar */}
        <div className="pointer-events-auto flex flex-col items-center gap-1.5 mx-auto">
          <div
            style={{ backdropFilter: "blur(20px)" }}
            className={`inline-flex items-center gap-1 rounded-full border p-1 ${glassCls}`}
          >
            {[
              { id: "globe" as ViewMode, label: "Globe", icon: Globe2 },
              { id: "map" as ViewMode, label: "Map", icon: MapIcon },
              { id: "routes" as ViewMode, label: "Routes", icon: Route },
            ].map((v) => {
              const Icon = v.icon;
              const active = viewMode === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onChangeViewMode(v.id)}
                  className={`tc-chip inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? isDark
                        ? "bg-[#0D9488] text-white shadow-sm"
                        : "bg-[#0F1D33] text-white shadow-sm"
                      : isDark
                        ? "text-white/80 hover:bg-white/10"
                        : "text-[#0F1D33] hover:bg-slate-900/5"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? "text-[#14B8A6]" : ""}`} />
                  <span>{v.label}</span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onAskMusafir();
            }}
            style={{ backdropFilter: "blur(20px)" }}
            className={`flex h-9 w-[min(92vw,390px)] items-center gap-1.5 rounded-full border pl-1.5 pr-1.5 ${glassCls}`}
          >
            <Link
              href="/app/musafir"
              title="Open MUSAFIR Voice Studio"
              aria-label="Open MUSAFIR Voice Studio"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#4F46E5] text-white hover:bg-[#3730A3] transition-colors"
            >
              <Mic className="h-3.5 w-3.5" />
            </Link>
            <input
              value={musafirInput}
              onChange={(e) => onChangeMusafirInput(e.target.value)}
              placeholder="Ask MUSAFIR about tariffs, buyers, margins..."
              aria-label="MUSAFIR Global Opportunity Command Bar"
              className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none placeholder:text-current/50"
            />
            <button
              type="submit"
              disabled={musafirLoading || !musafirInput.trim()}
              aria-label="Submit MUSAFIR command"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0D9488] text-white disabled:opacity-40"
            >
              {musafirLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
            </button>
          </form>
        </div>

        {/* BOTTOM-RIGHT: Compare Chips + Timeline Slider */}
        <div className="pointer-events-auto flex flex-wrap lg:flex-col items-center lg:items-end justify-center gap-1.5">
          {compareList.length > 0 && (
            <div
              style={{ backdropFilter: "blur(20px)" }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${glassCls}`}
            >
              <span className="hidden sm:inline font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-[#0D9488]">
                Compare
              </span>
              <div className="hidden sm:flex items-center gap-1">
                {compareList.map((iso) => {
                  const c = allCountries.find((x) => x.iso3 === iso);
                  return (
                    <span
                      key={iso}
                      className={`tc-chip inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-semibold ${
                        isDark ? "border-white/15 bg-white/10" : "border-slate-900/10 bg-[#F8FAFC]"
                      }`}
                    >
                      <span>{c?.flag || "🌐"}</span>
                      <span>{iso}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveCompare(iso)}
                        aria-label={`Remove ${iso}`}
                        className="hover:text-[#E11D48]"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={onOpenCompareModal}
                className="tc-chip tc-btn bg-[#0D9488] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#0B7D73]"
              >
                Compare ({compareList.length}/4)
              </button>
            </div>
          )}

          <div
            style={{ backdropFilter: "blur(20px)" }}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 ${glassCls}`}
          >
            <div className="flex items-center gap-0.5">
              {(["30d", "12m", "24m"] as TimeframeMode[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => onChangeTimeframe(tf)}
                  className={`tc-chip px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                    timeframe === tf ? "bg-[#0F1D33] text-white" : mutedCls
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
            <span className="h-3 w-px bg-current/15 hidden sm:block" />
            <label className="hidden sm:flex items-center gap-1.5 text-[10px] font-mono">
              <span className={mutedCls}>{MONTHS[month - 1]}</span>
              <input
                type="range"
                min={1}
                max={12}
                value={month}
                onChange={(e) => onChangeMonth(Number(e.target.value))}
                aria-label="Seasonal month scrub"
                className="w-16 xl:w-20 accent-[#0D9488]"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ConfigurationModal({
  open,
  onClose,
  theme,
  config,
  onChangeConfig,
}: {
  open: boolean;
  onClose: () => void;
  theme: MapTheme;
  config: GlobeConfig;
  onChangeConfig: (next: GlobeConfig) => void;
}) {
  if (!open) return null;
  const isDark = theme === "dark";
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Globe & Shader Configuration"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1D33]/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-[20px] border p-6 space-y-4 ${
          isDark ? "bg-[#14233C] border-white/15 text-white" : "bg-[#FCFBF7] border-[rgba(15,29,51,0.1)] text-[var(--tc-ink)]"
        }`}
      >
        <div className="flex items-center justify-between border-b border-current/10 pb-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[#14B8A6]" />
            Globe &amp; Shader Configuration
          </h3>
          <button type="button" onClick={onClose} className="rounded-full p-1 hover:bg-current/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5 text-xs">
          {[
            { key: "showBorders" as const, label: "Natural Earth Country Borders" },
            { key: "showClouds" as const, label: "Rotating NASA Cloud Layer" },
            { key: "showNightLights" as const, label: "NASA Black Marble Night Lights" },
            { key: "showAnalysisGrid" as const, label: "Translucent Geodesic Analysis Grid" },
            { key: "autoRotate" as const, label: "Gentle Idle Auto-Orbit" },
          ].map((row) => (
            <label key={row.key} className="flex items-center justify-between rounded-xl border border-current/10 px-3.5 py-2.5 cursor-pointer">
              <span>{row.label}</span>
              <input
                type="checkbox"
                checked={config[row.key]}
                onChange={(e) => onChangeConfig({ ...config, [row.key]: e.target.checked })}
              />
            </label>
          ))}

          <div className="flex items-center justify-between rounded-xl border border-current/10 px-3.5 py-2.5">
            <span>Solar Lighting Mode</span>
            <select
              value={config.solarMode}
              onChange={(e) => onChangeConfig({ ...config, solarMode: e.target.value as "utc" | "daylight" })}
              className="rounded-lg border border-current/20 bg-transparent px-2 py-1 text-xs"
            >
              <option value="utc" className="text-slate-900">Real UTC Day/Night Terminator</option>
              <option value="daylight" className="text-slate-900">Camera Sunlit Focus</option>
            </select>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-current/10 px-3.5 py-2.5">
            <span>Earth Resolution Tier</span>
            <select
              value={config.textureTier}
              onChange={(e) => onChangeConfig({ ...config, textureTier: e.target.value as any })}
              className="rounded-lg border border-current/20 bg-transparent px-2 py-1 text-xs"
            >
              <option value="auto" className="text-slate-900">Auto GPU Detection (2K–8K)</option>
              <option value="8k" className="text-slate-900">8K Desktop NASA</option>
              <option value="4k" className="text-slate-900">4K Balanced</option>
              <option value="2k" className="text-slate-900">2K Lightweight</option>
            </select>
          </div>
        </div>
        <p className="text-[10px] opacity-65">
          Future Upgrade Path: CesiumJS 3D terrain elevation tiles can replace Three.js Earth geometry without altering intelligence APIs.
        </p>
      </div>
    </div>
  );
}

export function WhyScoreModal({
  open,
  onClose,
  theme,
  detail,
}: {
  open: boolean;
  onClose: () => void;
  theme: MapTheme;
  detail: CountryDetailPayload | null;
}) {
  if (!open || !detail) return null;
  const isDark = theme === "dark";
  const why = detail.score_bundle.why_this_score;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Why Score Formula"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1D33]/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`tc-scroll-contain w-full max-w-xl max-h-[85dvh] overflow-y-auto rounded-[20px] border p-6 space-y-4 text-xs ${
          isDark ? "bg-[#14233C] border-white/15 text-white" : "bg-[#FCFBF7] border-[rgba(15,29,51,0.1)] text-[var(--tc-ink)]"
        }`}
      >
        <div className="flex items-center justify-between border-b border-current/10 pb-3">
          <div>
            <h3 className="text-base font-semibold">Why Score {detail.score_bundle.score ?? "N/A"}/100 — {detail.flag} {detail.name}</h3>
            <p className="text-[11px] opacity-70 font-mono">Confidence: {why.confidence}% · Backend Deterministic Formula</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-1 hover:bg-current/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2">
          {why.factors.map((f) => (
            <div key={f.key} className="rounded-xl border border-current/12 p-3">
              <div className="flex justify-between font-semibold">
                <span>{f.label} ({f.weight_pct}% weight)</span>
                <span className="font-mono text-[#14B8A6] tabular-nums">
                  {f.raw_score}/100 (+{f.weighted_contribution})
                </span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-current/10 overflow-hidden">
                <div className="h-full bg-[#14B8A6] rounded-full" style={{ width: `${f.raw_score}%` }} />
              </div>
            </div>
          ))}
        </div>

        {why.opportunities?.length > 0 && (
          <div>
            <p className="font-semibold text-[#14B8A6] mb-1">Opportunities</p>
            <ul className="space-y-1 opacity-85">{why.opportunities.map((o, i) => <li key={i}>• {o}</li>)}</ul>
          </div>
        )}
        {why.risks?.length > 0 && (
          <div>
            <p className="font-semibold text-[#4F46E5] mb-1">Risks &amp; Guardrails</p>
            <ul className="space-y-1 opacity-85">{why.risks.map((r, i) => <li key={i}>• {r}</li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}

export function CompareCountriesModal({
  open,
  onClose,
  theme,
  items,
  loading,
}: {
  open: boolean;
  onClose: () => void;
  theme: MapTheme;
  items: any[];
  loading: boolean;
}) {
  if (!open) return null;
  const isDark = theme === "dark";
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Side-by-Side Country Comparison"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1D33]/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`tc-scroll-contain w-full max-w-4xl max-h-[85dvh] overflow-y-auto rounded-[20px] border p-6 space-y-4 text-xs ${
          isDark ? "bg-[#14233C] border-white/15 text-white" : "bg-[#FCFBF7] border-[rgba(15,29,51,0.1)] text-[var(--tc-ink)]"
        }`}
      >
        <div className="flex items-center justify-between border-b border-current/10 pb-3">
          <h3 className="text-base font-semibold">Side-by-Side Country Comparison (Up to 4 Markets)</h3>
          <button type="button" onClick={onClose} className="rounded-full p-1 hover:bg-current/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading ? (
          <div className="py-12 text-center">Loading comparison matrix...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-current/15 font-semibold opacity-75">
                <tr>
                  <th className="py-2.5 pr-4">Metric</th>
                  {items.map((it) => (
                    <th key={it.iso3} className="py-2.5 px-3">
                      {it.flag} {it.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-current/10 font-mono tabular-nums">
                <tr>
                  <td className="py-2.5 pr-4 font-sans font-medium">Opportunity Score</td>
                  {items.map((it) => <td key={it.iso3} className="py-2.5 px-3 text-[#14B8A6] font-bold">{it.score ?? "N/A"}/100</td>)}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans font-medium">Est. Margin</td>
                  {items.map((it) => <td key={it.iso3} className="py-2.5 px-3">{it.estimated_margin_pct ?? "—"}%</td>)}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans font-medium">Sea Transit (Est.)</td>
                  {items.map((it) => <td key={it.iso3} className="py-2.5 px-3">{it.transit_days ?? "—"} days</td>)}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans font-medium">Effective Duty</td>
                  {items.map((it) => <td key={it.iso3} className="py-2.5 px-3">{it.effective_duty_pct ?? "—"}%</td>)}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans font-medium">News Risk Level</td>
                  {items.map((it) => <td key={it.iso3} className="py-2.5 px-3">{it.risk_level || "—"}</td>)}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-sans font-medium">Data Confidence</td>
                  {items.map((it) => <td key={it.iso3} className="py-2.5 px-3">{it.confidence}%</td>)}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function DecisionReportModal({
  open,
  onClose,
  theme,
  reportData,
  loading,
  onDownloadPdf,
}: {
  open: boolean;
  onClose: () => void;
  theme: MapTheme;
  reportData: { report: any; country: string; product: string } | null;
  loading: boolean;
  onDownloadPdf: () => void;
}) {
  if (!open) return null;
  const isDark = theme === "dark";
  const r = reportData?.report;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI Trade Decision Report"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1D33]/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`tc-scroll-contain w-full max-w-2xl max-h-[85dvh] overflow-y-auto rounded-[20px] border p-6 space-y-4 text-xs ${
          isDark ? "bg-[#14233C] border-white/15 text-white" : "bg-[#FCFBF7] border-[rgba(15,29,51,0.1)] text-[var(--tc-ink)]"
        }`}
      >
        <div className="flex items-center justify-between border-b border-current/10 pb-3">
          <div>
            <h3 className="text-base font-semibold">AI Trade Decision Report</h3>
            {reportData && <p className="text-[11px] opacity-70">{reportData.product} → {reportData.country} · {r?.provider}</p>}
          </div>
          <div className="flex items-center gap-2">
            {r && (
              <button
                type="button"
                onClick={onDownloadPdf}
                className="tc-btn inline-flex items-center gap-1.5 bg-[#14B8A6] px-3 py-1.5 text-[11px] font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" /> Download PDF
              </button>
            )}
            <button type="button" onClick={onClose} className="rounded-full p-1 hover:bg-current/10">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {loading || !r ? (
          <div className="flex items-center justify-center gap-2 py-12">
            <Loader2 className="h-5 w-5 animate-spin text-[#14B8A6]" />
            <span>Synthesizing grounded Gemini Pro Trade Decision Report...</span>
          </div>
        ) : (
          <div className="space-y-3 leading-relaxed">
            <div className="rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 p-3 font-semibold text-[#14B8A6]">
              Verdict: {r.recommendation}
            </div>
            <p>{r.executive_summary}</p>
            <div>
              <p className="font-semibold mb-1">Regulatory &amp; Tariff Summary</p>
              <p className="opacity-85">{r.regulatory_checklist_summary}</p>
            </div>
            <div>
              <p className="font-semibold mb-1">Logistics &amp; Margin</p>
              <p className="opacity-85">{r.logistics_and_margin_summary}</p>
            </div>
            <div>
              <p className="font-semibold mb-1">Competitive Position</p>
              <p className="opacity-85">{r.competitive_strategy}</p>
            </div>
            <div className="rounded-xl border border-current/15 p-3 text-[10px] opacity-80 space-y-1">
              <p className="font-semibold">Cited Sources &amp; Limitations</p>
              {r.cited_sources?.map((s: string, idx: number) => <p key={idx}>• {s}</p>)}
              <p className="pt-1 italic">{r.limitations_and_disclaimers}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
