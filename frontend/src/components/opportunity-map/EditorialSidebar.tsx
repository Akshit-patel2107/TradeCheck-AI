"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderKanban,
  GitCompareArrows,
  Globe2,
  Home,
  LogOut,
  Mic,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { TradeCheckLogo } from "@/components/marketing/Navbar";
import type { AuthUser } from "@/lib/auth";
import type { CountrySummaryMarker, MapTheme } from "./types";

interface EditorialSidebarProps {
  open: boolean;
  onToggleOpen: () => void;
  theme: MapTheme;
  compareList: string[];
  allCountries: CountrySummaryMarker[];
  selectedIso3: string | null;
  onSelectCountry: (iso3: string) => void;
  onRemoveCompare: (iso3: string) => void;
  onOpenConfig: () => void;
  onOpenScenarios: () => void;
  onOpenCompare: () => void;
  onOpenReport: () => void;
  onOpenGemini: () => void;
  canExportReport: boolean;
  user: AuthUser | null;
  orgName: string;
  onLogout: () => void;
}

export function EditorialSidebar({
  open,
  onToggleOpen,
  theme,
  compareList,
  allCountries,
  selectedIso3,
  onSelectCountry,
  onRemoveCompare,
  onOpenConfig,
  onOpenScenarios,
  onOpenCompare,
  onOpenReport,
  onOpenGemini,
  canExportReport,
  user,
  orgName,
  onLogout,
}: EditorialSidebarProps) {
  const isDark = theme === "dark";
  const shellCls = isDark
    ? "bg-[#0F1D33]/90 border-white/15 text-white shadow-[0_14px_38px_rgba(0,0,0,0.45)]"
    : "bg-white/85 border-[#E6E3DC] text-[#0F1D33] shadow-[0_12px_36px_-10px_rgba(15,29,51,0.08),0_2px_8px_rgba(15,29,51,0.04)]";
  const mutedCls = isDark ? "text-white/60" : "text-[#64748B]";
  const hoverCls = isDark ? "hover:bg-white/10" : "hover:bg-[#F1EFEA]";

  const initials = (user?.full_name || user?.email || "A")
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || "")
    .join("");

  if (!open) {
    return null;
  }

  return (
    <aside
      aria-label="Global Opportunity Navigation Sidebar"
      style={{ backdropFilter: "blur(20px)" }}
      className={`hidden xl:flex w-[238px] shrink-0 flex-col justify-between rounded-[22px] border overflow-hidden transition-all duration-300 ${shellCls}`}
    >
      {/* Top Brand Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 border-b border-current/10 px-3.5 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href="/app/intelligence"
            title="Back to Trade & HS Intel"
            aria-label="Back to Trade & HS Intel"
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
              isDark
                ? "border-white/15 hover:border-[#14B8A6]"
                : "border-[#E6E3DC] bg-[#F7F6F2] hover:border-[#0D9488]"
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Link>
          <Link href="/app" className="min-w-0 truncate" title="TradeCheck AI Command Centre">
            <TradeCheckLogo />
          </Link>
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          title="Collapse navigation sidebar"
          aria-label="Collapse navigation sidebar"
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${
            isDark
              ? "border-white/15 hover:border-[#14B8A6]"
              : "border-[#E6E3DC] bg-[#F7F6F2] hover:border-[#0D9488]"
          }`}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Grouped Navigation Sections */}
      <div className="tc-scroll-contain flex-1 overflow-y-auto px-3 py-3 space-y-4 text-xs">
        {/* MAIN */}
        <div className="space-y-1">
          <p className={`px-2.5 pb-1 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] ${mutedCls}`}>
            Main
          </p>
          <div
            className={`flex items-center gap-2.5 rounded-[12px] px-3 py-2 font-semibold ${
              isDark
                ? "bg-[#4F46E5]/25 text-white border border-[#4F46E5]/40"
                : "bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE]"
            }`}
          >
            <Globe2 className="h-4 w-4 shrink-0 text-[#4F46E5]" />
            <span className="truncate">Opportunity Map</span>
          </div>
          <button
            type="button"
            onClick={onOpenConfig}
            className={`flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 font-medium transition-colors ${hoverCls}`}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-[#0D9488]" />
            <span className="truncate">Configuration</span>
          </button>
          <button
            type="button"
            onClick={onOpenScenarios}
            className={`flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 font-medium transition-colors ${hoverCls}`}
          >
            <BookmarkPlus className="h-4 w-4 shrink-0 text-[#0D9488]" />
            <span className="truncate">New Scenario</span>
          </button>
        </div>

        {/* QUICK CORRIDORS / COMPARE INBOX */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-2.5">
            <p className={`font-mono text-[9px] font-semibold uppercase tracking-[0.14em] ${mutedCls}`}>
              Quick Corridors
            </p>
            <button
              type="button"
              onClick={onOpenCompare}
              className="font-mono text-[10px] font-semibold text-[#4F46E5] hover:underline"
            >
              {compareList.length}/4
            </button>
          </div>
          {compareList.length === 0 ? (
            <p className={`px-2.5 py-2 text-[11px] ${mutedCls}`}>
              Click + on any market to stage corridor comparisons.
            </p>
          ) : (
            <div className="space-y-1">
              {compareList.map((iso) => {
                const c = allCountries.find((x) => x.iso3 === iso);
                const active = selectedIso3 === iso;
                return (
                  <div
                    key={iso}
                    className={`flex items-center justify-between gap-2 rounded-[12px] border px-2.5 py-1.5 transition-colors ${
                      active
                        ? isDark
                          ? "border-[#14B8A6] bg-[#14B8A6]/15"
                          : "border-[#0D9488]/40 bg-[#E6F5F2]/80"
                        : isDark
                          ? "border-white/10 bg-white/5"
                          : "border-[#E6E3DC] bg-[#F7F6F2]/90"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectCountry(iso)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span className="text-sm leading-none">{c?.flag || "🌐"}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-[11px]">{c?.name || iso}</p>
                        <p className={`font-mono text-[9px] ${mutedCls}`}>
                          {iso} {c?.score != null ? `· ${c.score}` : ""}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveCompare(iso)}
                      aria-label={`Remove ${iso} from quick corridors`}
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full hover:text-[#E11D48] ${mutedCls}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={onOpenCompare}
                className={`mt-1 flex w-full items-center justify-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  isDark
                    ? "border-white/15 bg-white/5 hover:border-[#14B8A6]"
                    : "border-[#E6E3DC] bg-white hover:border-[#0D9488]"
                }`}
              >
                <GitCompareArrows className="h-3.5 w-3.5 text-[#0D9488]" />
                Compare Matrix ({compareList.length}/4)
              </button>
            </div>
          )}
        </div>

        {/* OTHER */}
        <div className="space-y-1">
          <p className={`px-2.5 pb-1 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] ${mutedCls}`}>
            Other
          </p>
          <Link
            href="/app/musafir"
            className={`flex items-center gap-2.5 rounded-[12px] px-3 py-2 font-medium transition-colors ${hoverCls}`}
          >
            <Mic className="h-4 w-4 shrink-0 text-[#06B6D4]" />
            <span className="truncate">MUSAFIR AI</span>
          </Link>
          <button
            type="button"
            disabled={!canExportReport}
            onClick={onOpenReport}
            className={`flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 font-medium transition-colors disabled:opacity-45 ${hoverCls}`}
          >
            <FileText className="h-4 w-4 shrink-0 text-[#4F46E5]" />
            <span className="truncate">Decision Reports</span>
          </button>
          <button
            type="button"
            onClick={onOpenGemini}
            className={`flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 font-medium transition-colors ${hoverCls}`}
          >
            <Sparkles className="h-4 w-4 shrink-0 text-[#0D9488]" />
            <span className="truncate">Gemini Intelligence</span>
          </button>
        </div>
      </div>

      {/* Bottom Anchored Profile Card */}
      <div className="shrink-0 border-t border-current/10 p-3">
        <div
          className={`flex items-center justify-between gap-2 rounded-[14px] border px-2.5 py-2 ${
            isDark ? "border-white/15 bg-white/5" : "border-[#E6E3DC] bg-[#F7F6F2]"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0F1D33] text-[11px] font-semibold text-white">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold">{user?.full_name || "AKSHIT"}</p>
              <p className={`truncate text-[10px] ${mutedCls}`}>{orgName}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Link
              href="/app"
              title="Command Centre"
              aria-label="Command Centre"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                isDark
                  ? "border-white/15 hover:border-[#14B8A6]"
                  : "border-[#E6E3DC] bg-white hover:border-[#0D9488]"
              }`}
            >
              <Home className="h-3 w-3" />
            </Link>
            <Link
              href="/app/transactions"
              title="Transactions"
              aria-label="Transactions"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                isDark
                  ? "border-white/15 hover:border-[#14B8A6]"
                  : "border-[#E6E3DC] bg-white hover:border-[#0D9488]"
              }`}
            >
              <FolderKanban className="h-3 w-3" />
            </Link>
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                isDark
                  ? "border-white/15 hover:border-red-400"
                  : "border-[#E6E3DC] bg-white hover:border-red-300"
              }`}
            >
              <LogOut className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
