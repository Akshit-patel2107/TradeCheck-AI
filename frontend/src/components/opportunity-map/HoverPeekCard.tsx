"use client";

import React from "react";
import { AlertCircle, ArrowUpRight, ShieldAlert, TrendingUp } from "lucide-react";
import type { HoverPeekPayload, MapTheme } from "./types";

interface HoverPeekCardProps {
  peek: HoverPeekPayload | null;
  position: { x: number; y: number; isTouch: boolean } | null;
  theme: MapTheme;
  leftInsetPx?: number;
  rightInsetPx?: number;
  onSelect: () => void;
  onClose?: () => void;
}

export function HoverPeekCard({
  peek,
  position,
  theme,
  leftInsetPx = 0,
  rightInsetPx = 0,
  onSelect,
  onClose,
}: HoverPeekCardProps) {
  if (!peek || !position) return null;

  const isDark = theme === "dark";
  const scoreVal = Number.isFinite(Number(peek.score)) ? Number(peek.score) : 0;
  const radius = 17;
  const circ = 2 * Math.PI * radius;
  const offset = circ - (Math.min(100, Math.max(0, scoreVal)) / 100) * circ;

  const cardBg = isDark
    ? "bg-[#0F1D33]/95 text-white border-white/15 shadow-[0_18px_40px_rgba(0,0,0,0.55)]"
    : "bg-white/90 text-[#0F1D33] border-[#E6E3DC] shadow-[0_16px_40px_-8px_rgba(15,29,51,0.16)]";

  if (position.isTouch) {
    return (
      <div className="pointer-events-none fixed inset-x-3 bottom-24 z-40 sm:hidden">
        <div style={{ backdropFilter: "blur(20px)" }} className={`pointer-events-auto rounded-[20px] border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-2xl leading-none">{peek.flag}</span>
              <div className="min-w-0">
                <h4 className="truncate text-sm font-semibold">{peek.name}</h4>
                <p className={`text-[11px] ${isDark ? "text-white/65" : "text-[#64748B]"}`}>
                  {peek.limited_data ? "Limited Data Indexed" : `Confidence ${peek.confidence}% · ${peek.data_vintage || "2025"}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSelect}
              className="tc-btn pointer-events-auto inline-flex items-center gap-1 bg-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white"
            >
              Inspect <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className={`mt-2 pointer-events-auto text-[11px] underline ${isDark ? "text-white/60" : "text-[#64748B]"}`}
            >
              Dismiss preview
            </button>
          )}
        </div>
      </div>
    );
  }

  // Collision-safe cursor offset on desktop — stays strictly inside unobstructed globe canvas bounds
  const winW = typeof window !== "undefined" ? window.innerWidth : 1440;
  const winH = typeof window !== "undefined" ? window.innerHeight : 900;
  const minLeft = winW >= 1024 ? Math.max(24, leftInsetPx + 16) : 16;
  const maxRight = winW >= 1024 ? Math.max(minLeft, winW - rightInsetPx - 320) : winW - 300;
  const left = Math.min(Math.max(minLeft, position.x + 18), maxRight);
  const top = Math.min(Math.max(118, position.y - 24), winH - 310);

  return (
    <div
      role="status"
      aria-live="polite"
      style={{ left, top, backdropFilter: "blur(20px)" }}
      className={`pointer-events-none fixed z-40 w-[284px] rounded-[20px] border p-3.5 transition-all duration-150 ${cardBg}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="text-2xl leading-none shrink-0">{peek.flag}</span>
          <div className="min-w-0">
            <h4 className="truncate text-sm font-semibold">{peek.name}</h4>
            <p className={`truncate text-[10px] font-mono ${isDark ? "text-white/65" : "text-[var(--tc-ink-muted)]"}`}>
              {peek.iso3} · {peek.data_vintage || "Unverified vintage"}
            </p>
          </div>
        </div>

        {!peek.limited_data && peek.score !== null ? (
          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
            <svg className="h-11 w-11 -rotate-90" viewBox="0 0 42 42">
              <circle
                cx="21"
                cy="21"
                r={radius}
                fill="none"
                stroke={isDark ? "rgba(255,255,255,0.14)" : "#E2E8ED"}
                strokeWidth="4"
              />
              <circle
                cx="21"
                cy="21"
                r={radius}
                fill="none"
                stroke="#14B8A6"
                strokeWidth="4"
                strokeDasharray={circ}
                strokeDashoffset={offset}
                strokeLinecap="round"
              />
            </svg>
            <span className="absolute font-mono text-[11px] font-bold tabular-nums">{Math.round(scoreVal)}</span>
          </div>
        ) : (
          <span className="tc-chip bg-[#EEF2FF] border border-[#C7D2FE] px-2 py-0.5 text-[10px] font-semibold text-[#4338CA]">
            Limited
          </span>
        )}
      </div>

      {peek.limited_data ? (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] p-2.5 text-[11px] text-[#3730A3]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>No reliable bilateral trade telemetry indexed yet for this country.</span>
        </div>
      ) : (
        <div className="mt-3 space-y-2 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className={isDark ? "text-white/65" : "text-[var(--tc-ink-muted)]"}>Import Demand</span>
            <span className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums">
              ${peek.annual_demand_usd_m}M
              <span className="inline-flex items-center text-[#14B8A6]">
                <TrendingUp className="h-3 w-3 mr-0.5" />+{peek.demand_growth_pct}%
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className={isDark ? "text-white/65" : "text-[var(--tc-ink-muted)]"}>Supply Gap</span>
            <span
              className={`font-semibold capitalize ${
                peek.supply_gap_class === "genuine_shortage" ? "text-[#14B8A6]" : ""
              }`}
            >
              {(peek.supply_gap_class || "normal").replace(/_/g, " ")}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className={isDark ? "text-white/65" : "text-[var(--tc-ink-muted)]"}>MFN / FTA Duty</span>
            <span className="font-mono font-semibold tabular-nums">
              {peek.mfn_duty_pct}% / <span className="text-[#14B8A6]">{peek.fta_duty_pct}%</span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className={isDark ? "text-white/65" : "text-[var(--tc-ink-muted)]"}>Freight ({peek.freight_basis})</span>
            <span className="font-mono font-semibold tabular-nums">
              ${peek.freight_range_usd?.[0]?.toLocaleString()}–${peek.freight_range_usd?.[1]?.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-current/10">
            <span className={isDark ? "text-white/65" : "text-[var(--tc-ink-muted)]"}>
              Confidence {peek.confidence}%
            </span>
            <div className="flex items-center gap-1.5 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#0D9488]" />
                {peek.news_counts?.green ?? 0}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#4F46E5]" />
                {peek.news_counts?.amber ?? 0}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#E11D48]" />
                {peek.news_counts?.red ?? 0}
              </span>
            </div>
          </div>
        </div>
      )}

      <div
        className={`mt-2.5 flex items-center justify-between text-[10px] ${
          isDark ? "text-cyan-300/85" : "text-[var(--tc-teal)]"
        } font-semibold`}
      >
        <span>Click to fly camera &amp; open 10-tab analysis</span>
        <ShieldAlert className="h-3 w-3" />
      </div>
    </div>
  );
}
