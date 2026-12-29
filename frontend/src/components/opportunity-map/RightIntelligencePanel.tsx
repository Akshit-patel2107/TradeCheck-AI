"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bell,
  BellRing,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  HelpCircle,
  Loader2,
  Mic,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Ship,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { API_BASE, apiFetch } from "@/lib/api";
import {
  runOptionalGeminiEnrichment,
  type GeminiEnrichResponse,
  type InsightLang,
} from "@/lib/geminiSettings";
import type {
  CountryDetailPayload,
  IntelligenceTabId,
  LandedCostResult,
  MapTheme,
} from "./types";

interface RightIntelligencePanelProps {
  open: boolean;
  onToggleOpen: () => void;
  theme: MapTheme;
  detail: CountryDetailPayload | null;
  loading: boolean;
  activeTab: IntelligenceTabId;
  onChangeTab: (t: IntelligenceTabId) => void;
  compareList: string[];
  onToggleCompare: (iso3: string) => void;
  onOpenReport: () => void;
  onOpenWhyScore: () => void;
  onAskMusafir: (prompt?: string) => void;
  onCloseMobileSelection?: () => void;
  isFollowingAlert: boolean;
  onToggleAlert: (active: boolean) => void;
}

const TABS: { id: IntelligenceTabId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "demand", label: "Demand" },
  { id: "supply_gap", label: "Supply Gap" },
  { id: "tariffs_rules", label: "Tariffs & Rules" },
  { id: "logistics", label: "Logistics" },
  { id: "cost_profit", label: "Cost & Profit" },
  { id: "competitors", label: "Competitors" },
  { id: "buyers_suppliers", label: "Buyers" },
  { id: "news", label: "News" },
  { id: "sources_confidence", label: "Sources & Conf." },
];

export function RightIntelligencePanel({
  open,
  onToggleOpen,
  theme,
  detail,
  loading,
  activeTab,
  onChangeTab,
  compareList,
  onToggleCompare,
  onOpenReport,
  onOpenWhyScore,
  onAskMusafir,
  onCloseMobileSelection,
  isFollowingAlert,
  onToggleAlert,
}: RightIntelligencePanelProps) {
  const isDark = theme === "dark";
  const tabNavRef = useRef<HTMLElement | null>(null);
  const [snap, setSnap] = useState<"peek" | "half" | "full">("peek");
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [logSort, setLogSort] = useState<"cost" | "speed">("cost");
  const [buyerVerifiedOnly, setBuyerVerifiedOnly] = useState(false);
  const [newsImpactFilter, setNewsImpactFilter] = useState<"all" | "green" | "amber" | "red">("all");
  const [exportingChecklist, setExportingChecklist] = useState(false);
  const [insightLang, setInsightLang] = useState<InsightLang>("en");
  const [geminiInsightLoading, setGeminiInsightLoading] = useState(false);
  const [geminiInsight, setGeminiInsight] = useState<GeminiEnrichResponse | null>(null);

  // Landed Cost interactive state synced cleanly from backend defaults
  const [incoterm, setIncoterm] = useState<"EXW" | "FOB" | "CIF" | "DDP">("CIF");
  const [tariffSlider, setTariffSlider] = useState<number>(3.7);
  const [freightIdx, setFreightIdx] = useState<number>(1.0);
  const [fxRate, setFxRate] = useState<number>(84.2);
  const [volumeUnits, setVolumeUnits] = useState<number>(10);
  const [sellingPrice, setSellingPrice] = useState<number>(50000);
  const [liveCost, setLiveCost] = useState<LandedCostResult | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);

  useEffect(() => {
    if (!detail?.cost_profit) return;
    const d = detail.cost_profit.defaults;
    setIncoterm((d.incoterm as any) || "CIF");
    setTariffSlider(Number(d.duty_pct ?? 3.7));
    setFreightIdx(1.0);
    setFxRate(Number(d.fx_rate_inr ?? 84.2));
    setVolumeUnits(Number(d.volume_units ?? 10));
    setSellingPrice(Number(d.selling_price_usd ?? 50000));
    setLiveCost(detail.cost_profit.calculated);
    setCheckedIds({});
    setGeminiInsight(null);
  }, [detail?.iso3, detail?.product?.id]);

  const handleRunGeminiDeepInsight = async (langOverride?: InsightLang) => {
    if (!detail) return;
    const targetLang = langOverride || insightLang;
    setGeminiInsightLoading(true);
    const res = await runOptionalGeminiEnrichment({
      cacheId: `oppmap_${detail.product.id}_${detail.origin.iso3}_${detail.iso3}`,
      lang: targetLang,
      systemInstruction:
        "You are TradeCheck AI's Senior Global EXIM Strategist. Analyze this exact bilateral corridor strictly using the supplied metrics. Do not invent figures; provide actionable entry strategy, tariff/compliance bottlenecks, and margin protection tips.",
      prompt: `Generate a structured Deep Trade Insight for exporting ${detail.product.name} (${detail.product.hs_code}) from ${detail.origin.name} to ${detail.name}. Include 1) Demand & Supply Gap thesis, 2) Duty & Compliance gate checks, 3) Landed Margin & Freight lever.`,
      groundedContext: {
        corridor: `${detail.origin.iso3} -> ${detail.iso3}`,
        product: detail.product,
        score: detail.score_bundle?.score,
        confidence_pct: detail.score_bundle?.confidence,
        mini_stats: detail.overview?.mini_stats,
        summary_bullets: detail.overview?.bullets,
      },
      fallbackMarkdown: `Verified Ledger Deep Brief — ${detail.product.name} (${detail.origin.name} -> ${detail.name}):\n• Demand & Gap: Annual import market $${detail.overview?.mini_stats?.annual_demand_usd_m ?? 0}M (${(detail.overview?.mini_stats?.supply_gap_class || "normal").replace(/_/g, " ")}).\n• Tariff Gate: Effective duty ${detail.overview?.mini_stats?.effective_duty_pct ?? 0}% with estimated corridor margin ${detail.overview?.mini_stats?.estimated_margin_pct ?? 0}%.\n• Action: Open "Tariffs & Rules" to export the HS compliance checklist, and add a browser-local Gemini API key in Configuration to enrich with live Gemini Pro/Flash commentary.`,
    });
    setGeminiInsight(res);
    setGeminiInsightLoading(false);
  };

  // Live backend recalculation on slider / incoterm changes
  useEffect(() => {
    if (!detail?.cost_profit || detail.limited_data) return;
    const d = detail.cost_profit.defaults;
    const timer = window.setTimeout(async () => {
      setCalcLoading(true);
      try {
        const res = await apiFetch<LandedCostResult>("/opportunity-map/landed-cost", {
          method: "POST",
          body: JSON.stringify({
            product: detail.product.id,
            origin: detail.origin.iso3,
            destination_iso3: detail.iso3,
            incoterm,
            purchase_price_usd: Number(d.purchase_price_usd) * (volumeUnits / 10),
            packaging_usd: Number(d.packaging_usd),
            inland_transport_usd: Number(d.inland_transport_usd),
            export_docs_usd: Number(d.export_docs_usd),
            export_clearance_usd: Number(d.export_clearance_usd),
            freight_usd: Number(d.freight_usd) * freightIdx * (volumeUnits / 10),
            insurance_usd: Number(d.insurance_usd),
            duty_pct: tariffSlider,
            tax_pct: Number(d.tax_pct),
            warehousing_usd: Number(d.warehousing_usd),
            destination_transport_usd: Number(d.destination_transport_usd),
            selling_price_usd: sellingPrice * (volumeUnits / 10),
            fx_rate_inr: fxRate,
            volume_units: volumeUnits,
          }),
        });
        setLiveCost(res);
      } catch {
        // retain previous calc
      } finally {
        setCalcLoading(false);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [incoterm, tariffSlider, freightIdx, fxRate, volumeUnits, sellingPrice, detail]);

  const panelCls = isDark
    ? "bg-[#0F1D33]/95 border-white/15 text-white shadow-[0_18px_44px_rgba(0,0,0,0.52)]"
    : "bg-white/85 border-[#E6E3DC] text-[#0F1D33] shadow-[0_12px_36px_-10px_rgba(15,29,51,0.08),0_2px_8px_rgba(15,29,51,0.04)]";
  const subCls = isDark
    ? "bg-white/10 border-white/15"
    : "bg-[#F7F6F2]/90 border-[#E6E3DC]";
  const mutedCls = isDark ? "text-white/75" : "text-[#475569]";

  const exportChecklistPdf = async () => {
    if (!detail?.tariffs_rules) return;
    setExportingChecklist(true);
    try {
      const token = localStorage.getItem("tc_access_token");
      const orgId = localStorage.getItem("tc_org_id");
      const res = await fetch(`${API_BASE}/opportunity-map/compliance-checklist/pdf`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(orgId ? { "X-Organisation-Id": orgId } : {}),
        },
        body: JSON.stringify({
          country_name: detail.name,
          product_name: detail.product.name,
          hs_code: detail.tariffs_rules.hs_code,
          items: detail.tariffs_rules.checklist.map((it) => ({
            label: it.label,
            category: it.category,
            checked: Boolean(checkedIds[it.id]),
            source: it.source,
          })),
        }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `TradeCheck_Checklist_${detail.iso3}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } finally {
      setExportingChecklist(false);
    }
  };

  const exportBuyersCsv = () => {
    if (!detail?.buyers_suppliers) return;
    const rows = [
      ["Company", "Type", "City", "Contact", "Website", "Verification Status", "Source"],
      ...detail.buyers_suppliers.leads.map((l) => [
        l.company,
        l.type,
        l.city,
        l.contact,
        l.website,
        l.verified ? "VERIFIED" : "UNVERIFIED (PUBLIC LISTING)",
        l.source,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `TradeCheck_Buyers_${detail.iso3}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sortedRoutes = [...(detail?.logistics || [])].sort((a, b) =>
    logSort === "cost" ? a.total_usd - b.total_usd : a.transit_days - b.transit_days
  );
  const filteredLeads = (detail?.buyers_suppliers?.leads || []).filter((l) =>
    buyerVerifiedOnly ? l.verified : true
  );
  const filteredNews = (detail?.news?.items || []).filter((n) =>
    newsImpactFilter === "all" ? true : n.impact === newsImpactFilter
  );

  const inCompare = detail ? compareList.includes(detail.iso3) : false;

  const contentBody = !detail && !loading ? (
    <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#14B8A6]/15 text-[#14B8A6]">
        <Sparkles className="h-6 w-6" />
      </div>
      <h3 className="mt-3 text-sm font-semibold">Select any country on Earth</h3>
      <p className={`mt-1 max-w-xs text-xs leading-relaxed ${mutedCls}`}>
        Hover over any country for a 150ms live signal peek, or click to fly the camera and inspect demand, supply gaps, duties, logistics, buyers, and grounded AI strategy.
      </p>
    </div>
  ) : loading ? (
    <div className="flex-1 space-y-3 p-5">
      <div className="h-16 rounded-2xl bg-current/10 animate-pulse" />
      <div className="grid grid-cols-3 gap-2">
        <div className="h-16 rounded-xl bg-current/10 animate-pulse" />
        <div className="h-16 rounded-xl bg-current/10 animate-pulse" />
        <div className="h-16 rounded-xl bg-current/10 animate-pulse" />
      </div>
      <div className="h-36 rounded-2xl bg-current/10 animate-pulse" />
    </div>
  ) : detail ? (
    <>
      {/* Selected Country + Active Product & Origin Header */}
      <div className="shrink-0 border-b border-current/10 px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="text-2xl leading-none shrink-0">{detail.flag}</span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="font-serif truncate text-[17px] font-medium leading-tight tracking-[-0.015em]">
                  {detail.iso2 ? `${detail.iso2} ` : ""}{detail.name}
                </h2>
                {!detail.limited_data && detail.score_bundle.score !== null && (
                  <button
                    type="button"
                    onClick={onOpenWhyScore}
                    className="tc-chip inline-flex items-center gap-1 bg-[#14B8A6]/20 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0D9488] hover:bg-[#14B8A6]/30"
                    title="Click to inspect weighted score formula & confidence"
                  >
                    Score {detail.score_bundle.score}
                    <HelpCircle className="h-3 w-3" />
                  </button>
                )}
              </div>
              <p
                title={`${detail.origin.name} → ${detail.name} · ${detail.product.name} (${detail.product.hs_code})`}
                className={`truncate font-mono text-[10px] ${mutedCls}`}
              >
                {detail.origin.flag} {detail.origin.name} → {detail.name} · {detail.product.name} ({detail.product.hs_code})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className={`tc-chip border border-current/15 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${mutedCls}`}>
              {detail.score_bundle.confidence}% conf
            </span>
            <button
              type="button"
              onClick={onToggleOpen}
              title="Collapse destination drawer"
              aria-label="Collapse destination drawer"
              className={`hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                isDark
                  ? "border-white/20 bg-white/10 text-white hover:border-[#14B8A6]"
                  : "border-[rgba(15,29,51,0.16)] bg-[#F7F4EC] text-[#0F1D33] hover:border-[#0D9488]"
              }`}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            {onCloseMobileSelection && (
              <button
                type="button"
                onClick={onCloseMobileSelection}
                aria-label="Close country sheet"
                className="lg:hidden inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-current/10"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* 10 Horizontally Scrollable Tabs with Smooth Nav Controls */}
        <div className="mt-3 flex items-center gap-1">
          <button
            type="button"
            onClick={() => tabNavRef.current?.scrollBy({ left: -140, behavior: "smooth" })}
            aria-label="Scroll tabs left"
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${
              isDark
                ? "border-white/20 bg-white/10 text-white hover:border-[#14B8A6]"
                : "border-[rgba(15,29,51,0.16)] bg-[#F7F4EC] text-[#0F1D33] hover:border-[#0D9488]"
            }`}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <nav ref={tabNavRef} aria-label="Country Intelligence Sections" className="tc-scroll-contain flex flex-1 gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChangeTab(t.id)}
                  className={`tc-chip tc-btn shrink-0 whitespace-nowrap px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                    active
                      ? "bg-[#0F1D33] text-white shadow-sm"
                      : isDark
                        ? "bg-white/10 text-white/80 hover:bg-white/15"
                        : "bg-[#F7F4EC] border border-[rgba(15,29,51,0.1)] text-[#0F1D33] hover:border-[#0D9488]"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => tabNavRef.current?.scrollBy({ left: 140, behavior: "smooth" })}
            aria-label="Scroll tabs right"
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${
              isDark
                ? "border-white/20 bg-white/10 text-white hover:border-[#14B8A6]"
                : "border-[rgba(15,29,51,0.16)] bg-[#F7F4EC] text-[#0F1D33] hover:border-[#0D9488]"
            }`}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Active Tab Content */}
      <div className="tc-scroll-contain min-h-0 flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {detail.limited_data ? (
          <div className="rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF] p-4 text-[#3730A3] space-y-2">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Limited Trade Intelligence Available</span>
            </div>
            <p className="text-xs leading-relaxed">
              No reliable bilateral import demand, tariff schedule, or freight lane telemetry is indexed for{" "}
              <strong>{detail.name}</strong> and <strong>{detail.product.name}</strong>. TradeCheck AI withholds scores rather than fabricating estimates.
            </p>
          </div>
        ) : (
          <>
            {/* TAB 1: OVERVIEW */}
            {activeTab === "overview" && (
              <div className="space-y-4">
                <div className={`rounded-2xl border p-3.5 space-y-2 ${subCls}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[#14B8A6]" />
                      Grounded AI Trade Summary
                    </span>
                    <span className={`font-mono text-[10px] ${mutedCls}`}>{detail.overview.provider}</span>
                  </div>
                  <ul className="space-y-1.5 leading-relaxed">
                    {detail.overview.bullets.map((b, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#14B8A6]" />
                        <span className="min-w-0 break-words">{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Non-blocking Deep Insight / Enrich with Gemini */}
                <div className={`rounded-2xl border p-3.5 space-y-2.5 ${subCls}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" />
                      <span className="font-semibold">Deep Insight / Enrich with Gemini</span>
                    </div>
                    <div className="flex items-center gap-1">
                      {(["en", "hi", "gu"] as InsightLang[]).map((l) => (
                        <button
                          key={l}
                          type="button"
                          onClick={() => {
                            setInsightLang(l);
                            if (geminiInsight) void handleRunGeminiDeepInsight(l);
                          }}
                          className={`tc-chip px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            insightLang === l
                              ? "bg-[#0F1D33] text-white"
                              : isDark
                                ? "bg-white/10 text-white/75"
                                : "bg-[#FCFBF7] border border-[rgba(15,29,51,0.1)] text-[var(--tc-ink-muted)]"
                          }`}
                        >
                          {l}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={geminiInsightLoading}
                        onClick={() => void handleRunGeminiDeepInsight()}
                        className="tc-chip tc-btn ml-1 inline-flex items-center gap-1 bg-[#0D9488] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#0B7D73] disabled:opacity-60"
                      >
                        {geminiInsightLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                        {geminiInsightLoading ? "Enriching..." : geminiInsight ? "Refresh" : "Enrich"}
                      </button>
                    </div>
                  </div>

                  {geminiInsightLoading && (
                    <div className="space-y-1.5 pt-1">
                      <div className="tc-skeleton h-3 w-2/5 rounded" />
                      <div className="tc-skeleton h-3 w-5/6 rounded" />
                      <div className="tc-skeleton h-3 w-3/4 rounded" />
                    </div>
                  )}

                  {!geminiInsightLoading && geminiInsight && (
                    <div className="space-y-1.5 pt-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`tc-chip px-2 py-0.5 text-[10px] font-semibold ${
                            geminiInsight.sourceBadge === "Gemini Enriched"
                              ? "bg-[#E6F5F2] text-[#0D9488]"
                              : "bg-[#EEF2FF] text-[#4338CA]"
                          }`}
                        >
                          {geminiInsight.sourceBadge} · {geminiInsight.modelUsed}
                          {geminiInsight.cached ? " (cached)" : ""}
                        </span>
                        {geminiInsight.errorNotice && (
                          <button
                            type="button"
                            onClick={() => void handleRunGeminiDeepInsight()}
                            className="text-[10px] font-semibold text-[#0D9488] hover:underline"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                      {geminiInsight.errorNotice && (
                        <p className="text-[10px] text-[#4338CA]">{geminiInsight.errorNotice}</p>
                      )}
                      <p className="tc-indic-safe whitespace-pre-wrap break-words leading-relaxed">
                        {geminiInsight.markdown}
                      </p>
                    </div>
                  )}
                </div>

                {/* 6 Mini Stat Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { k: "Import Demand", v: `$${detail.overview.mini_stats.annual_demand_usd_m}M`, src: "UN Comtrade" },
                    { k: "Supply Gap", v: (detail.overview.mini_stats.supply_gap_class || "Normal").replace(/_/g, " "), src: "UN Comtrade" },
                    { k: "Eff. Duty", v: `${detail.overview.mini_stats.effective_duty_pct}%`, src: "WTO / FTA" },
                    { k: "Freight Est.", v: `$${detail.overview.mini_stats.freight_range_usd?.[0]}–$${detail.overview.mini_stats.freight_range_usd?.[1]}`, src: "Estimate" },
                    { k: "Est. Margin", v: `${detail.overview.mini_stats.estimated_margin_pct}%`, src: "Calculator" },
                    { k: "Score", v: `${detail.overview.mini_stats.opportunity_score}/100`, src: `${detail.score_bundle.confidence}% conf` },
                  ].map((st) => (
                    <div key={st.k} className={`rounded-xl border p-2.5 ${subCls}`}>
                      <p className={`text-[10px] ${mutedCls}`}>{st.k}</p>
                      <p className="mt-0.5 break-words leading-tight capitalize font-mono text-xs font-semibold tabular-nums" title={st.v}>{st.v}</p>
                      <p className={`text-[9px] font-mono ${mutedCls}`}>{st.src}</p>
                    </div>
                  ))}
                </div>

                {/* Quick Action CTAs */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={onOpenReport}
                    className="tc-btn inline-flex items-center justify-center gap-1.5 bg-[var(--tc-navy)] px-3 py-2 text-[11px] font-semibold text-white hover:bg-[var(--tc-navy-700)]"
                  >
                    <FileCheck2 className="h-3.5 w-3.5 text-[#14B8A6]" />
                    Decision Report
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTab("buyers_suppliers")}
                    className="tc-btn inline-flex items-center justify-center gap-1.5 bg-[#14B8A6] px-3 py-2 text-[11px] font-semibold text-white hover:bg-[#11736D]"
                  >
                    <Users className="h-3.5 w-3.5" />
                    Find Buyers
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTab("cost_profit")}
                    className={`tc-btn inline-flex items-center justify-center gap-1.5 border px-3 py-2 text-[11px] font-semibold ${subCls}`}
                  >
                    <Calculator className="h-3.5 w-3.5 text-[#14B8A6]" />
                    Landed Cost
                  </button>
                  <button
                    type="button"
                    onClick={() => onAskMusafir(`Analyze exporting ${detail.product.name} from ${detail.origin.name} to ${detail.name}`)}
                    className={`tc-btn inline-flex items-center justify-center gap-1.5 border px-3 py-2 text-[11px] font-semibold ${subCls}`}
                  >
                    <Mic className="h-3.5 w-3.5 text-[#1769AA]" />
                    Ask MUSAFIR
                  </button>
                </div>

                {/* Top News */}
                {detail.overview.top_news?.length > 0 && (
                  <div className="space-y-2">
                    <p className={`text-[11px] font-semibold uppercase tracking-wider ${mutedCls}`}>Top Trade Signals</p>
                    {detail.overview.top_news.map((n: any) => (
                      <div key={n.id} className={`rounded-xl border p-2.5 ${subCls}`}>
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold leading-snug">{n.headline}</p>
                          <span
                            className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                              n.impact === "red" ? "bg-[#E11D48]" : n.impact === "amber" ? "bg-[#4F46E5]" : "bg-[#0D9488]"
                            }`}
                          />
                        </div>
                        <p className={`mt-1 font-mono text-[10px] ${mutedCls}`}>
                          {n.source} · {n.published_date}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: DEMAND */}
            {activeTab === "demand" && detail.demand && (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className={mutedCls}>Source: {detail.demand.source_id}</span>
                  <span className={mutedCls}>Vintage: {detail.demand.vintage}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className={`rounded-xl border p-2.5 ${subCls}`}>
                    <p className={`text-[10px] ${mutedCls}`}>Annual Import</p>
                    <p className="mt-1 font-mono text-sm font-semibold tabular-nums">${detail.demand.annual_value_usd_m}M</p>
                  </div>
                  <div className={`rounded-xl border p-2.5 ${subCls}`}>
                    <p className={`text-[10px] ${mutedCls}`}>YoY Growth</p>
                    <p className="mt-1 font-mono text-sm font-semibold text-[#14B8A6] tabular-nums">+{detail.demand.yoy_growth_pct}%</p>
                  </div>
                  <div className={`rounded-xl border p-2.5 ${subCls}`}>
                    <p className={`text-[10px] ${mutedCls}`}>Import Dep.</p>
                    <p className="mt-1 font-mono text-sm font-semibold tabular-nums">{detail.demand.import_dependency_pct}%</p>
                  </div>
                </div>

                <div className={`rounded-2xl border p-3 ${subCls}`}>
                  <p className="mb-2 text-[11px] font-semibold">5-Year Import Value ($M USD)</p>
                  <div className="h-40 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={detail.demand.series_5y}>
                        <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#23395B" : "#E2E8ED"} vertical={false} />
                        <XAxis dataKey="year" tick={{ fontSize: 10, fill: "#738091" }} />
                        <YAxis tick={{ fontSize: 10, fill: "#738091" }} />
                        <Tooltip />
                        <Area type="monotone" dataKey="value_usd_m" stroke="#14B8A6" fill="#14B8A6" fillOpacity={0.2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={`rounded-xl border p-3 ${subCls}`}>
                  <p className="font-semibold">Seasonality &amp; Demand Drivers</p>
                  <p className={`mt-1 break-words leading-relaxed ${mutedCls}`}>{detail.demand.seasonality_pattern}</p>
                  <ul className="mt-2 space-y-1.5">
                    {detail.demand.demand_drivers.map((dr) => (
                      <li key={dr} className="flex items-start gap-1.5">
                        <TrendingUp className="mt-0.5 h-3 w-3 shrink-0 text-[#0D9488]" />
                        <span className="min-w-0 break-words leading-relaxed">{dr}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <p className={`mb-1.5 text-[11px] font-semibold ${mutedCls}`}>Adjacent Product Demand</p>
                  <div className="flex flex-wrap gap-1.5">
                    {detail.demand.adjacent_products.map((adj) => (
                      <span
                        key={adj}
                        className={`rounded-[10px] border px-2.5 py-1 text-[10px] font-mono whitespace-normal break-words ${subCls}`}
                      >
                        {adj}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: SUPPLY GAP */}
            {activeTab === "supply_gap" && detail.supply_gap && (
              <div className="space-y-4">
                <div className={`rounded-2xl border p-3.5 ${subCls}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`tc-chip px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                        detail.supply_gap.has_genuine_gap
                          ? "bg-[#E6F5F2] text-[#0D9488]"
                          : "bg-[#EEF2FF] text-[#4338CA]"
                      }`}
                    >
                      {detail.supply_gap.classification.replace(/_/g, " ")}
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums">
                      Self-Sufficiency: {detail.supply_gap.self_sufficiency_pct}%
                    </span>
                  </div>
                  <p className="mt-2 leading-relaxed">{detail.supply_gap.explanation}</p>
                  <p className={`mt-1.5 text-[11px] font-mono ${mutedCls}`}>{detail.supply_gap.gap_trend}</p>
                </div>

                {/* Production vs Consumption vs Imports Bar */}
                <div className={`rounded-2xl border p-3 ${subCls}`}>
                  <p className="mb-2 text-[11px] font-semibold">Production vs Consumption vs Imports (MT)</p>
                  <div className="h-36 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={[
                          { name: "Production", value: detail.supply_gap.production_mt },
                          { name: "Imports", value: detail.supply_gap.imports_mt },
                          { name: "Consumption", value: detail.supply_gap.consumption_mt },
                        ]}
                      >
                        <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#738091" }} />
                        <YAxis tick={{ fontSize: 10, fill: "#738091" }} />
                        <Tooltip />
                        <Bar dataKey="value" fill="#14B8A6" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold">Dependency on Top Suppliers</p>
                  {detail.supply_gap.top_supplier_dependencies.map((s) => (
                    <div key={s.country} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span>{s.country}</span>
                        <span className="font-mono tabular-nums">{s.share_pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-current/10 overflow-hidden">
                        <div className="h-full bg-[#14B8A6] rounded-full" style={{ width: `${s.share_pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 4: TARIFFS & RULES */}
            {activeTab === "tariffs_rules" && detail.tariffs_rules && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                  <span className={`tc-chip px-2 py-0.5 font-mono font-semibold uppercase ${
                    detail.tariffs_rules.tariff_coverage_status === "available"
                      ? "bg-[#E6F5F2] text-[#0D9488]"
                      : "bg-[#EEF2FF] text-[#4338CA]"
                  }`}>
                    Coverage: {(detail.tariffs_rules.tariff_coverage_status || "partial").replace(/_/g, " ")}
                  </span>
                  {detail.tariffs_rules.source_url && (
                    <a
                      href={detail.tariffs_rules.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#0D9488] hover:underline truncate max-w-[180px]"
                      title={detail.tariffs_rules.source_authority}
                    >
                      <span className="truncate">{detail.tariffs_rules.source_authority || "Official Portal"}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className={`rounded-xl border p-2.5 ${subCls}`}>
                    <p className={`text-[10px] ${mutedCls}`}>MFN Duty</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">{detail.tariffs_rules.mfn_duty_pct}%</p>
                  </div>
                  <div className={`rounded-xl border p-2.5 ${subCls}`}>
                    <p className={`text-[10px] ${mutedCls}`}>FTA / Pref.</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold text-[#14B8A6] tabular-nums">{detail.tariffs_rules.fta_duty_pct}%</p>
                  </div>
                  <div className={`rounded-xl border p-2.5 ${subCls}`}>
                    <p className={`text-[10px] ${mutedCls}`}>Import VAT/IGST</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">{detail.tariffs_rules.import_vat_pct}%</p>
                  </div>
                </div>

                <div className={`rounded-xl border p-3 space-y-1.5 ${subCls}`}>
                  <p className="font-semibold font-mono text-[11px]">
                    HS {detail.tariffs_rules.hs_code} · Base: {(detail.tariffs_rules.tax_base || "cif_plus_duty").replace(/_/g, " ")}
                  </p>
                  <p>{detail.tariffs_rules.fta_note}</p>
                  {detail.tariffs_rules.vat_name && (
                    <p className={mutedCls}><strong>Tax Rule:</strong> {detail.tariffs_rules.vat_name}</p>
                  )}
                  <p className={mutedCls}><strong>Packaging:</strong> {detail.tariffs_rules.packaging_rules}</p>
                </div>

                {detail.tariffs_rules.agreements && detail.tariffs_rules.agreements.length > 0 && (
                  <div className="space-y-2">
                    <p className="font-semibold text-xs">Trade Agreements &amp; Rules of Origin</p>
                    {detail.tariffs_rules.agreements.map((ag) => (
                      <div key={ag.code} className={`rounded-xl border p-2.5 space-y-1 ${subCls}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[11px]">{ag.name}</span>
                          <span className="tc-chip bg-[#14B8A6]/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#0D9488] shrink-0">
                            {ag.agreement_type}
                          </span>
                        </div>
                        <p className={`text-[10px] ${mutedCls}`}>
                          <strong>Origin Rule ({ag.applicable_rule_of_origin.criterion_type}):</strong> {ag.applicable_rule_of_origin.product_specific_rule}
                        </p>
                        <p className={`font-mono text-[10px] ${mutedCls}`}>
                          CoO Form: {ag.applicable_rule_of_origin.required_coo_form}
                        </p>
                        <p className="text-[10px] text-[#4338CA]">{ag.eligibility_warning}</p>
                      </div>
                    ))}
                  </div>
                )}

                {detail.tariffs_rules.remedies && detail.tariffs_rules.remedies.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-xs text-[#B91C1C]">Trade Remedies &amp; Carbon / Quota Alerts</p>
                    {detail.tariffs_rules.remedies.map((rem, rIdx) => (
                      <div key={rIdx} className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-2.5 text-[10px] text-[#991B1B] space-y-0.5">
                        <p className="font-semibold">{rem.title}</p>
                        <p>{rem.rate_display}</p>
                      </div>
                    ))}
                  </div>
                )}

                {detail.tariffs_rules.ntm_measures && detail.tariffs_rules.ntm_measures.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-xs">Sector Non-Tariff Measures (NTMs)</p>
                    {detail.tariffs_rules.ntm_measures.map((ntm, nIdx) => (
                      <div key={nIdx} className={`rounded-xl border p-2.5 space-y-1 ${subCls}`}>
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-[11px] leading-snug">{ntm.title}</span>
                          <span className={`tc-chip px-1.5 py-0.5 text-[9px] font-bold uppercase shrink-0 ${
                            ntm.mandatory_level === "mandatory" ? "bg-[#FEF2F2] text-[#B91C1C]" : "bg-[#EEF2FF] text-[#4338CA]"
                          }`}>
                            {ntm.mandatory_level}
                          </span>
                        </div>
                        <p className={`text-[10px] leading-relaxed ${mutedCls}`}>{ntm.summary}</p>
                        <p className={`font-mono text-[9px] ${mutedCls}`}>Authority: {ntm.authority_name}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">Tickable Compliance Checklist</span>
                    <button
                      type="button"
                      disabled={exportingChecklist}
                      onClick={() => void exportChecklistPdf()}
                      className="tc-btn inline-flex items-center gap-1 bg-[var(--tc-navy)] px-2.5 py-1 text-[10px] font-semibold text-white"
                    >
                      <Download className="h-3 w-3" />
                      {exportingChecklist ? "Exporting..." : "Export PDF"}
                    </button>
                  </div>
                  {detail.tariffs_rules.checklist.map((item) => (
                    <label key={item.id} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 ${subCls}`}>
                      <input
                        type="checkbox"
                        checked={Boolean(checkedIds[item.id])}
                        onChange={(e) => setCheckedIds((p) => ({ ...p, [item.id]: e.target.checked }))}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium leading-snug">{item.label}</p>
                        <p className={`text-[10px] font-mono ${mutedCls}`}>
                          {item.category} · Eff. {item.effective_date} · {item.verification_status.replace(/_/g, " ")}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>

                <div className="rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] p-3 text-[11px] text-[#3730A3] leading-relaxed">
                  {detail.tariffs_rules.customs_disclaimer}
                </div>
              </div>
            )}

            {/* TAB 5: LOGISTICS */}
            {activeTab === "logistics" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Routes ({detail.origin.port} → {detail.port})</span>
                  <div className="flex gap-1">
                    {(["cost", "speed"] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setLogSort(s)}
                        className={`tc-chip px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                          logSort === s ? "bg-[#14B8A6] text-white" : subCls
                        }`}
                      >
                        Sort: {s}
                      </button>
                    ))}
                  </div>
                </div>

                {sortedRoutes.map((rt) => (
                  <div key={rt.id} className={`rounded-2xl border p-3.5 space-y-2.5 ${subCls}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold flex items-center gap-1.5">
                          <Ship className="h-3.5 w-3.5 text-[#14B8A6]" />
                          {rt.label}
                        </p>
                        <p className={`font-mono text-[10px] ${mutedCls}`}>
                          {rt.origin_port} → {rt.destination_port}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-sm font-bold tabular-nums">${rt.total_usd.toLocaleString()}</p>
                        <span className="tc-chip border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 text-[9px] font-semibold uppercase text-[#4338CA]">
                          {rt.cost_basis}
                        </span>
                      </div>
                    </div>
                    <div className={`flex flex-wrap gap-3 font-mono text-[10px] ${mutedCls}`}>
                      <span>Transit: {rt.transit_days}d</span>
                      <span>Reliability: {rt.reliability_pct}%</span>
                      <span>Line: {rt.line_style}</span>
                    </div>
                    <div className="space-y-1 border-t border-current/10 pt-2">
                      {rt.itemized.map((it) => (
                        <div key={it.item} className="flex items-center justify-between text-[11px]">
                          <span className={mutedCls}>{it.item}</span>
                          <span className="font-mono tabular-nums">
                            ${it.amount_usd.toLocaleString()} <span className="text-[9px] opacity-70">({it.basis})</span>
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className={`text-[10px] ${mutedCls}`}>{rt.disruption_notes}</p>
                  </div>
                ))}
              </div>
            )}

            {/* TAB 6: COST & PROFIT */}
            {activeTab === "cost_profit" && liveCost && (
              <div className="space-y-4">
                {/* Incoterm Visual Responsibility Selector */}
                <div className={`rounded-2xl border p-3 space-y-2 ${subCls}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Incoterm 2020 Handoff</span>
                    {calcLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#14B8A6]" />}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(["EXW", "FOB", "CIF", "DDP"] as const).map((inc) => (
                      <button
                        key={inc}
                        type="button"
                        onClick={() => setIncoterm(inc)}
                        className={`tc-btn py-1.5 font-mono text-xs font-bold ${
                          incoterm === inc ? "bg-[#14B8A6] text-white" : "border border-current/15"
                        }`}
                      >
                        {inc}
                      </button>
                    ))}
                  </div>
                  <p className={`text-[11px] leading-relaxed ${mutedCls}`}>{liveCost.incoterm_handoff}</p>
                </div>

                {/* Live Scenario Sliders */}
                <div className={`rounded-2xl border p-3 space-y-2.5 ${subCls}`}>
                  <p className="font-semibold">Live Scenario Sliders</p>
                  <div className="space-y-2 text-[11px]">
                    <label className="block">
                      <div className="flex justify-between font-mono">
                        <span>Import Duty (%)</span>
                        <span>{tariffSlider.toFixed(1)}%</span>
                      </div>
                      <input type="range" min={0} max={35} step={0.5} value={tariffSlider} onChange={(e) => setTariffSlider(Number(e.target.value))} className="w-full accent-[#14B8A6]" />
                    </label>
                    <label className="block">
                      <div className="flex justify-between font-mono">
                        <span>Freight Index</span>
                        <span>{freightIdx.toFixed(2)}x</span>
                      </div>
                      <input type="range" min={0.6} max={2.0} step={0.05} value={freightIdx} onChange={(e) => setFreightIdx(Number(e.target.value))} className="w-full accent-[#14B8A6]" />
                    </label>
                    <label className="block">
                      <div className="flex justify-between font-mono">
                        <span>FX Rate (INR / USD)</span>
                        <span>₹{fxRate.toFixed(1)}</span>
                      </div>
                      <input type="range" min={78} max={92} step={0.2} value={fxRate} onChange={(e) => setFxRate(Number(e.target.value))} className="w-full accent-[#14B8A6]" />
                    </label>
                    <label className="block">
                      <div className="flex justify-between font-mono">
                        <span>Shipment Volume (Units)</span>
                        <span>{volumeUnits}</span>
                      </div>
                      <input type="range" min={1} max={100} step={1} value={volumeUnits} onChange={(e) => setVolumeUnits(Number(e.target.value))} className="w-full accent-[#14B8A6]" />
                    </label>
                    <label className="flex items-center justify-between gap-2 pt-1">
                      <span className="font-semibold">Target Sell Price (10-unit base USD)</span>
                      <input
                        type="number"
                        value={sellingPrice}
                        onChange={(e) => setSellingPrice(Math.max(100, Number(e.target.value)))}
                        className="w-28 rounded-lg border border-current/20 bg-transparent px-2 py-1 text-right font-mono text-xs"
                      />
                    </label>
                  </div>
                </div>

                {/* Output Summary */}
                <div className={`rounded-2xl border p-3.5 space-y-2 ${subCls}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Landed Cost &amp; Margin ({liveCost.cost_basis})</span>
                    <span className="tc-chip bg-[#14B8A6]/20 px-2 py-0.5 text-[10px] font-semibold text-[#0D9488]">
                      {liveCost.risk_flag}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
                    <div>Landed (USD): <strong>${liveCost.total_landed_cost_usd.toLocaleString()}</strong></div>
                    <div>Landed (INR): <strong>₹{liveCost.total_landed_cost_inr.toLocaleString()}</strong></div>
                    <div>Duty Paid: <strong>${liveCost.import_duty_usd.toLocaleString()}</strong></div>
                    <div>Import Tax: <strong>${liveCost.import_taxes_usd.toLocaleString()}</strong></div>
                    {(liveCost.sws_amount_usd ?? 0) > 0 && (
                      <div>India SWS: <strong>${liveCost.sws_amount_usd?.toLocaleString()}</strong></div>
                    )}
                    {((liveCost.mpf_usd ?? 0) > 0 || (liveCost.hmf_usd ?? 0) > 0) && (
                      <div>US MPF+HMF: <strong>${((liveCost.mpf_usd || 0) + (liveCost.hmf_usd || 0)).toFixed(2)}</strong></div>
                    )}
                    {liveCost.taxable_customs_base_usd !== undefined && (
                      <div className="col-span-2 text-[10px] opacity-80">
                        Tax Base ({(liveCost.tax_base_formula || "cif_plus_duty").replace(/_/g, " ")}): ${liveCost.taxable_customs_base_usd.toLocaleString()}
                      </div>
                    )}
                    <div>Gross Profit: <strong className="text-[#14B8A6]">${liveCost.gross_profit_usd.toLocaleString()}</strong></div>
                    <div>Margin: <strong className="text-[#14B8A6]">{liveCost.profit_margin_pct}%</strong></div>
                    <div className="col-span-2">Break-Even / Unit: <strong>${liveCost.break_even_price_usd.toLocaleString()}</strong></div>
                  </div>
                  <p className={`text-[10px] ${mutedCls}`}>{liveCost.disclaimer}</p>
                </div>
              </div>
            )}

            {/* TAB 7: COMPETITORS */}
            {activeTab === "competitors" && detail.competitors && (
              <div className="space-y-4">
                <div className={`rounded-2xl border p-3.5 ${subCls}`}>
                  <p className="font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-[#14B8A6]" />
                    Can {detail.origin.name} Compete Verdict
                  </p>
                  <p className="mt-1.5 leading-relaxed">{detail.competitors.can_origin_compete_verdict}</p>
                  <div className={`mt-2 flex flex-wrap gap-3 font-mono text-[10px] ${mutedCls}`}>
                    <span>Origin Share: {detail.competitors.origin_share_pct}%</span>
                    <span>Price Index: {detail.competitors.origin_price_index}x</span>
                    <span>HHI: {detail.competitors.hhi_concentration}</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="font-semibold">Top Supplier Countries &amp; Relative Pricing</p>
                  {detail.competitors.top_suppliers.map((sup) => (
                    <div key={sup.country} className={`rounded-xl border p-2.5 flex items-center justify-between ${subCls}`}>
                      <div>
                        <p className="font-semibold">{sup.country}</p>
                        <p className={`text-[10px] font-mono ${mutedCls}`}>Price index {sup.avg_price_index}x market median</p>
                      </div>
                      <span className="font-mono text-sm font-bold text-[#14B8A6] tabular-nums">{sup.share_pct}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 8: BUYERS & SUPPLIERS */}
            {activeTab === "buyers_suppliers" && detail.buyers_suppliers && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer">
                    <input type="checkbox" checked={buyerVerifiedOnly} onChange={(e) => setBuyerVerifiedOnly(e.target.checked)} />
                    Verified Only
                  </label>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={exportBuyersCsv} className={`tc-btn border px-2.5 py-1 text-[10px] font-semibold ${subCls}`}>
                      <Download className="h-3 w-3 inline mr-1" />CSV
                    </button>
                    <Link href="/app/counterparties" className="tc-btn bg-[var(--tc-navy)] px-2.5 py-1 text-[10px] font-semibold text-white">
                      Open Directory <ExternalLink className="h-3 w-3 inline ml-1" />
                    </Link>
                  </div>
                </div>

                {filteredLeads.length === 0 ? (
                  <p className={`py-6 text-center ${mutedCls}`}>No leads match the selected verification filter.</p>
                ) : (
                  filteredLeads.map((ld, idx) => (
                    <div key={`${ld.company}-${ld.city}-${idx}`} className={`rounded-2xl border p-3 space-y-1.5 ${subCls}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold truncate" title={ld.company}>{ld.company}</p>
                          <p className={`text-[10px] ${mutedCls}`}>{ld.type} · {ld.city}</p>
                        </div>
                        <span
                          className={`tc-chip inline-flex items-center gap-1 px-2 py-0.5 text-[9px] font-bold uppercase shrink-0 ${
                            ld.verified
                              ? "bg-[#E6F5F2] text-[#0D9488]"
                              : "bg-[#EEF2FF] text-[#4338CA]"
                          }`}
                        >
                          {ld.verified ? <ShieldCheck className="h-2.5 w-2.5" /> : <ShieldAlert className="h-2.5 w-2.5" />}
                          {ld.verified ? "Verified" : "Unverified"}
                        </span>
                      </div>
                      <p title={`${ld.contact} · ${ld.website}`} className={`font-mono text-[10px] truncate ${mutedCls}`}>{ld.contact} · {ld.website}</p>
                      <p className={`text-[10px] ${mutedCls}`}>Source: {ld.source}</p>
                    </div>
                  ))
                )}

                <p className={`rounded-xl border p-2.5 text-[10px] leading-relaxed ${subCls} ${mutedCls}`}>
                  {detail.buyers_suppliers.legal_note}
                </p>
              </div>
            )}

            {/* TAB 9: NEWS */}
            {activeTab === "news" && detail.news && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1">
                    {(["all", "green", "amber", "red"] as const).map((imp) => (
                      <button
                        key={imp}
                        type="button"
                        onClick={() => setNewsImpactFilter(imp)}
                        className={`tc-chip px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                          newsImpactFilter === imp ? "bg-[#14B8A6] text-white" : subCls
                        }`}
                      >
                        {imp}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleAlert(!isFollowingAlert)}
                    className={`tc-chip inline-flex items-center gap-1 border px-2.5 py-1 text-[10px] font-semibold ${
                      isFollowingAlert
                        ? "border-[#14B8A6] bg-[#14B8A6] text-white"
                        : subCls
                    }`}
                  >
                    {isFollowingAlert ? <BellRing className="h-3 w-3" /> : <Bell className="h-3 w-3" />}
                    {isFollowingAlert ? "Following Market" : "Follow Market"}
                  </button>
                </div>

                {filteredNews.map((item) => (
                  <div key={item.id} className={`rounded-2xl border p-3 space-y-1.5 ${subCls}`}>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold leading-snug">{item.headline}</span>
                      <span
                        className={`tc-chip px-2 py-0.5 text-[9px] font-bold uppercase shrink-0 ${
                          item.impact === "red"
                            ? "bg-[#FEF2F2] text-[#B91C1C]"
                            : item.impact === "amber"
                              ? "bg-[#EEF2FF] text-[#4338CA]"
                              : "bg-[#E6F5F2] text-[#0D9488]"
                        }`}
                      >
                        {item.impact}
                      </span>
                    </div>
                    <p className={`text-[11px] leading-relaxed ${mutedCls}`}>{item.summary}</p>
                    <p className="text-[11px] font-medium text-[#14B8A6]">Impact: {item.business_impact}</p>
                    <p className={`font-mono text-[9px] ${mutedCls}`}>
                      {item.source} · {item.published_date} · [{item.source_id}]
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* TAB 10: SOURCES & CONFIDENCE */}
            {activeTab === "sources_confidence" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Weighted Score &amp; Audit Sources</span>
                  <button
                    type="button"
                    onClick={onOpenWhyScore}
                    className="text-[11px] font-semibold text-[#14B8A6] hover:underline"
                  >
                    Inspect Formula →
                  </button>
                </div>
                <div className="space-y-2">
                  {detail.sources_confidence.sources.map((src) => (
                    <div key={src.source_id} className={`rounded-xl border p-2.5 flex items-start justify-between gap-2 ${subCls}`}>
                      <div className="min-w-0">
                        <p className="font-semibold">{src.source_name}</p>
                        <p className={`text-[10px] ${mutedCls}`}>{src.metric}</p>
                        <p className={`font-mono text-[9px] ${mutedCls}`}>{src.source_id} · {src.vintage}</p>
                      </div>
                      <span className="tc-chip bg-[#14B8A6]/20 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0D9488] shrink-0">
                        {src.confidence}%
                      </span>
                    </div>
                  ))}
                </div>

                {detail.sources_confidence.coverage_matrix && (
                  <div className={`rounded-xl border p-3 space-y-1.5 text-[10px] ${subCls}`}>
                    <p className="font-semibold text-[11px]">Corridor Coverage Matrix</p>
                    <div className="grid grid-cols-3 gap-1.5 font-mono uppercase">
                      <div>Tariff: <strong>{detail.sources_confidence.coverage_matrix.tariff_coverage_status}</strong></div>
                      <div>NTM: <strong>{detail.sources_confidence.coverage_matrix.regulation_coverage_status}</strong></div>
                      <div>Stats: <strong>{detail.sources_confidence.coverage_matrix.stats_coverage_status}</strong></div>
                    </div>
                    <p className={mutedCls}>
                      Stats Feed: {detail.sources_confidence.coverage_matrix.source_freshness?.stats_source || "UN Comtrade"}
                    </p>
                  </div>
                )}

                {detail.sources_confidence.missing_or_outdated.length > 0 && (
                  <div className="rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] p-3 text-[11px] text-[#3730A3] space-y-1">
                    <p className="font-semibold">Missing / Outdated Data Notices</p>
                    {detail.sources_confidence.missing_or_outdated.map((m, i) => (
                      <p key={i}>• {m}</p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Persistent Panel Footer Actions */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-current/10 p-3">
        <button
          type="button"
          onClick={onOpenReport}
          className="tc-btn inline-flex flex-1 items-center justify-center gap-1.5 bg-[var(--tc-navy)] px-3 py-2 text-[11px] font-semibold text-white hover:bg-[var(--tc-navy-700)]"
        >
          <FileText className="h-3.5 w-3.5 text-[#14B8A6]" />
          Decision Report
        </button>
        <button
          type="button"
          onClick={() => onAskMusafir()}
          className="tc-btn inline-flex items-center justify-center gap-1.5 bg-[#1769AA] px-3 py-2 text-[11px] font-semibold text-white hover:bg-[#114A80]"
        >
          <Mic className="h-3.5 w-3.5" />
          MUSAFIR
        </button>
        <button
          type="button"
          onClick={() => onToggleCompare(detail.iso3)}
          className={`tc-btn inline-flex items-center justify-center gap-1 border px-3 py-2 text-[11px] font-semibold ${
            inCompare ? "border-[#14B8A6] bg-[#14B8A6] text-white" : subCls
          }`}
        >
          {inCompare ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          {inCompare ? "In Compare" : "Compare"}
        </button>
      </div>
    </>
  ) : null;

  return (
    <>
      {/* Desktop Right Collapsible Floating Drawer */}
      {!open ? (
        <div className="pointer-events-none hidden lg:flex fixed top-[168px] 2xl:top-[116px] right-3 z-20">
          <button
            type="button"
            onClick={onToggleOpen}
            title="Expand Destination Intelligence Drawer"
            aria-label="Expand Destination Intelligence Drawer"
            style={{ backdropFilter: "blur(20px)" }}
            className={`pointer-events-auto tc-btn flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-all hover:border-[#0D9488] ${panelCls}`}
          >
            <ChevronLeft className="h-3.5 w-3.5 opacity-75" />
            <span>{detail?.flag || "🌐"}</span>
            <span className="truncate max-w-[120px] font-serif text-[13px] font-medium">{detail?.name || "Inspect Market"}</span>
            {detail?.score_bundle?.score != null && (
              <span className="font-mono text-[11px] font-bold text-[#4F46E5] tabular-nums">
                {detail.score_bundle.score}
              </span>
            )}
          </button>
        </div>
      ) : (
        <aside
          aria-label="Country Intelligence Contextual Panel"
          className="pointer-events-none hidden lg:flex fixed top-[168px] 2xl:top-[116px] bottom-[96px] right-3 w-[310px] shrink-0 flex-col z-20 transition-all duration-300"
        >
          <div
            style={{ backdropFilter: "blur(20px)" }}
            className={`pointer-events-auto flex min-h-0 flex-1 flex-col overflow-hidden rounded-[22px] border ${panelCls}`}
          >
            {contentBody}
          </div>
        </aside>
      )}

      {/* Mobile & Tablet Draggable-Snap Bottom Sheet (Peek / Half / Full) */}
      {(detail || loading) && (
        <aside
          aria-label="Mobile Country Intelligence Sheet"
          className={`lg:hidden fixed inset-x-0 bottom-0 z-[45] flex flex-col rounded-t-[24px] border-t shadow-2xl transition-all duration-200 ${panelCls} ${
            snap === "peek" ? "h-[144px]" : snap === "half" ? "h-[56dvh]" : "h-[86dvh]"
          }`}
        >
          <div className="flex shrink-0 items-center justify-center gap-3 pt-2 pb-1">
            <div className="h-1 w-10 rounded-full bg-current/25" />
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Increase sheet height"
                onClick={() => setSnap((s) => (s === "peek" ? "half" : "full"))}
                className="rounded-full p-1 hover:bg-current/10"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Reduce sheet height"
                onClick={() => setSnap((s) => (s === "full" ? "half" : "peek"))}
                className="rounded-full p-1 hover:bg-current/10"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{contentBody}</div>
        </aside>
      )}
    </>
  );
}
