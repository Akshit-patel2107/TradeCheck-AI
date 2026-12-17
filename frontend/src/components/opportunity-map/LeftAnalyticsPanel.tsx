"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Filter,
  FolderKanban,
  Home,
  LogOut,
  Plus,
  TrendingUp,
} from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip } from "recharts";
import type { AuthUser } from "@/lib/auth";
import type {
  CountrySummaryMarker,
  FilterMode,
  MapTheme,
  OverviewPayload,
} from "./types";

interface LeftAnalyticsPanelProps {
  open: boolean;
  onToggleOpen: () => void;
  theme: MapTheme;
  overview: OverviewPayload | null;
  loading: boolean;
  filterMode: FilterMode;
  onChangeFilter: (f: FilterMode) => void;
  selectedIso3: string | null;
  compareList: string[];
  onSelectCountry: (iso3: string) => void;
  onToggleCompare: (iso3: string) => void;
  user: AuthUser | null;
  orgName: string;
  onLogout: () => void;
}

const FILTER_OPTIONS: { id: FilterMode; label: string }[] = [
  { id: "all", label: "All Markets" },
  { id: "genuine_gap", label: "Genuine Gap" },
  { id: "high_score", label: "Score 72+" },
  { id: "low_tariff", label: "Duty <= 5%" },
  { id: "red_news", label: "Policy Alerts" },
];

export function LeftAnalyticsPanel({
  open,
  onToggleOpen,
  theme,
  overview,
  loading,
  filterMode,
  onChangeFilter,
  selectedIso3,
  compareList,
  onSelectCountry,
  onToggleCompare,
  user,
  orgName,
  onLogout,
}: LeftAnalyticsPanelProps) {
  const isDark = theme === "dark";
  const panelCls = isDark
    ? "bg-[#0F1D33]/90 border-white/15 text-white backdrop-blur-xl shadow-[0_18px_44px_rgba(0,0,0,0.52)]"
    : "bg-[#FCFBF7]/95 border-[rgba(15,29,51,0.12)] text-[#0F1D33] backdrop-blur-xl shadow-[0_18px_44px_-12px_rgba(15,29,51,0.24)]";
  const subCardCls = isDark
    ? "bg-white/10 border-white/15"
    : "bg-[#F7F4EC] border-[rgba(15,29,51,0.1)]";
  const mutedCls = isDark ? "text-white/70" : "text-[#6C6961]";

  const kpis = overview?.kpis;
  const top10 = overview?.top_10 || [];
  const trends = overview?.trend_series || [];

  const initials = (user?.full_name || user?.email || "U")
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || "")
    .join("");

  if (!open) {
    return (
      <div className="hidden lg:flex absolute top-3 left-3 z-20">
        <button
          type="button"
          onClick={onToggleOpen}
          title="Expand Market Pulse Panel"
          aria-label="Expand Market Pulse Panel"
          className={`tc-btn flex items-center gap-2.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-all hover:border-[#0D9488] ${panelCls}`}
        >
          <span className="h-2 w-2 rounded-full bg-[#14B8A6]" />
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#0D9488]">Market Pulse</span>
          <span className="font-mono text-[11px] tabular-nums">
            {loading ? "—" : `$${Math.round(kpis?.addressable_demand_usd_m || 0).toLocaleString()}M`}
          </span>
          <ChevronRight className="h-3.5 w-3.5 opacity-75" />
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Opportunity KPIs and Top Ranked Markets"
      className="hidden lg:flex absolute top-3 bottom-3 left-3 w-[304px] xl:w-[320px] shrink-0 flex-col justify-between gap-2.5 z-20 transition-all duration-300"
    >
      {/* Top KPI + Sparklines + Ranked Top 10 Floating Drawer */}
      <div
        className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-[20px] border ${panelCls}`}
      >
        <div className="shrink-0 space-y-2.5 border-b border-current/10 p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0D9488]">
                Market Pulse
              </p>
              <h2 className="truncate text-[13px] font-semibold" title={overview?.product?.name || "Trade Opportunity Index"}>
                {overview?.product?.name || "Trade Opportunity Index"}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="tc-chip bg-[#14B8A6]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0D9488] tabular-nums">
                {kpis?.avg_confidence_pct ?? 85}% conf
              </span>
              <button
                type="button"
                onClick={onToggleOpen}
                title="Collapse Market Pulse drawer"
                aria-label="Collapse Market Pulse drawer"
                className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                  isDark
                    ? "border-white/20 bg-white/10 text-white hover:border-[#14B8A6]"
                    : "border-[rgba(15,29,51,0.16)] bg-[#F7F4EC] text-[#0F1D33] hover:border-[#0D9488]"
                }`}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* KPI Counters with Green / Red Delta Badges */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className={`rounded-[14px] border p-2.5 ${subCardCls}`}>
              <p className={`text-[10px] font-medium ${mutedCls}`}>Addressable Demand</p>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span className="text-base font-semibold tabular-nums">
                  {loading ? "—" : `$${Math.round(kpis?.addressable_demand_usd_m || 0).toLocaleString()}M`}
                </span>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[#31876B]/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#168067]">
                  <ArrowUpRight className="h-2.5 w-2.5" />+{kpis?.demand_delta_pct ?? 0}%
                </span>
              </div>
            </div>

            <div className={`rounded-[14px] border p-2.5 ${subCardCls}`}>
              <p className={`text-[10px] font-medium ${mutedCls}`}>Genuine Gap Markets</p>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span className="text-base font-semibold tabular-nums">
                  {loading ? "—" : kpis?.genuine_gap_markets ?? 0}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                    (kpis?.gap_delta_pct ?? 0) >= 0
                      ? "bg-[#31876B]/20 text-[#168067]"
                      : "bg-[#B91C1C]/15 text-[#B91C1C]"
                  }`}
                >
                  {(kpis?.gap_delta_pct ?? 0) >= 0 ? (
                    <ArrowUpRight className="h-2.5 w-2.5" />
                  ) : (
                    <ArrowDownRight className="h-2.5 w-2.5" />
                  )}
                  +{kpis?.gap_delta_pct ?? 0}%
                </span>
              </div>
            </div>
          </div>

          {/* Trend Sparkline (Demand + Opportunity Score) */}
          {trends.length > 0 && (
            <div className={`rounded-[14px] border px-3 py-2 ${subCardCls}`}>
              <div className="flex items-center justify-between text-[10px]">
                <span className={`font-medium ${mutedCls}`}>Score &amp; Demand Curve ({overview?.timeframe})</span>
                <span className="font-mono font-semibold text-[#14B8A6] tabular-nums">
                  Avg {kpis?.avg_opportunity_score ?? 0}/100
                </span>
              </div>
              <div className="mt-1 h-12 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trends}>
                    <defs>
                      <linearGradient id="oppSpark" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#14B8A6" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#14B8A6" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <Tooltip
                      contentStyle={{
                        fontSize: 10,
                        borderRadius: 10,
                        backgroundColor: isDark ? "#0F1D33" : "#FCFBF7",
                        borderColor: isDark ? "#23395B" : "rgba(15,29,51,0.1)",
                        color: isDark ? "#FFFFFF" : "#0F1D33",
                      }}
                    />
                    <Area type="monotone" dataKey="opportunity_score" stroke="#14B8A6" strokeWidth={2} fill="url(#oppSpark)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Filter Pills (Wrapped cleanly — zero horizontal cutoff) */}
          <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
            <Filter className={`h-3.5 w-3.5 shrink-0 ${mutedCls}`} />
            {FILTER_OPTIONS.map((f) => {
              const active = filterMode === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onChangeFilter(f.id)}
                  className={`tc-chip tc-btn px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                    active
                      ? "bg-[#0F1D33] text-white"
                      : isDark
                        ? "bg-white/10 text-white/80 hover:bg-white/15"
                        : "bg-[#F7F4EC] border border-[rgba(15,29,51,0.1)] text-[#0F1D33] hover:border-[#0D9488]"
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Ranked Top 10 Destination Countries Table */}
        <div className="flex shrink-0 items-center justify-between px-4 py-2 text-[10px] font-semibold uppercase tracking-wider border-b border-current/10">
          <span className={mutedCls}>Top {top10.length} Destinations</span>
          <span className={mutedCls}>Score · Duty</span>
        </div>

        <div className="tc-scroll-contain min-h-0 flex-1 overflow-y-auto divide-y divide-current/10 px-2 py-1" role="listbox" aria-label="Top ranked destination countries">
          {loading && top10.length === 0 ? (
            <div className="space-y-2 p-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-12 rounded-xl bg-current/10 animate-pulse" />
              ))}
            </div>
          ) : top10.length === 0 ? (
            <div className={`p-5 text-center text-xs ${mutedCls}`}>
              No destinations match the active filter. Try &ldquo;All Markets&rdquo;.
            </div>
          ) : (
            top10.map((c: CountrySummaryMarker, idx: number) => {
              const selected = selectedIso3 === c.iso3;
              const inCompare = compareList.includes(c.iso3);
              return (
                <div
                  key={c.iso3}
                  role="option"
                  aria-selected={selected}
                  tabIndex={0}
                  onClick={() => onSelectCountry(c.iso3)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectCountry(c.iso3);
                    }
                  }}
                  className={`group my-1 flex cursor-pointer items-center justify-between gap-2 rounded-[14px] px-2.5 py-2 transition-colors ${
                    selected
                      ? isDark
                        ? "bg-[#14B8A6]/20 ring-1 ring-[#14B8A6]"
                        : "bg-[#E6F5F2] ring-1 ring-[#0D9488]"
                      : isDark
                        ? "hover:bg-white/10"
                        : "hover:bg-[#F7F4EC]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={`w-4 text-center font-mono text-[10px] font-semibold ${mutedCls}`}>
                      {idx + 1}
                    </span>
                    <span className="text-lg leading-none shrink-0">{c.flag}</span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate text-xs font-semibold" title={c.name}>{c.name}</span>
                        {c.has_genuine_gap && (
                          <span
                            title="Genuine Supply Gap"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#14B8A6]"
                          />
                        )}
                      </div>
                      <p className={`truncate font-mono text-[10px] tabular-nums ${mutedCls}`}>
                        ${c.demand_usd_m}M · +{c.demand_growth_pct}% · {c.transit_days}d
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-xs font-bold text-[#14B8A6]">{c.score ?? "—"}</div>
                      <div className={`text-[9px] ${mutedCls}`}>{c.effective_duty_pct}%</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCompare(c.iso3);
                      }}
                      title={inCompare ? "Remove from Compare" : "Add to Compare"}
                      aria-label={inCompare ? `Remove ${c.name} from compare` : `Add ${c.name} to compare`}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full border text-[10px] transition-colors ${
                        inCompare
                          ? "border-[#14B8A6] bg-[#14B8A6] text-white"
                          : isDark
                            ? "border-white/15 bg-white/5 text-white/70 hover:border-[#14B8A6]"
                            : "border-[var(--tc-border)] bg-white text-[var(--tc-ink-muted)] hover:border-[#14B8A6]"
                      }`}
                    >
                      {inCompare ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom-Left User Profile Chip & Quick Actions */}
      <div
        className={`flex shrink-0 items-center justify-between gap-2 rounded-[16px] border px-3 py-2.5 ${panelCls}`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--tc-navy)] text-[11px] font-semibold text-white">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">{user?.full_name || "Analyst"}</p>
            <p className={`truncate text-[10px] ${mutedCls}`}>{orgName}</p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Link
            href="/app"
            title="Command Centre"
            aria-label="Command Centre"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
              isDark
                ? "border-white/15 hover:bg-white/10 text-white/80"
                : "border-[var(--tc-border)] hover:border-[#14B8A6] text-[var(--tc-ink)]"
            }`}
          >
            <Home className="h-3.5 w-3.5" />
          </Link>
          <Link
            href="/app/transactions"
            title="Transactions"
            aria-label="Transactions"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
              isDark
                ? "border-white/15 hover:bg-white/10 text-white/80"
                : "border-[var(--tc-border)] hover:border-[#14B8A6] text-[var(--tc-ink)]"
            }`}
          >
            <FolderKanban className="h-3.5 w-3.5" />
          </Link>
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
              isDark
                ? "border-white/15 hover:bg-red-500/20 text-white/80"
                : "border-[var(--tc-border)] hover:border-red-300 text-[var(--tc-ink-muted)]"
            }`}
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
