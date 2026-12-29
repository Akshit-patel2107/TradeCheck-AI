"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookmarkPlus,
  Download,
  GitCompareArrows,
  Moon,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { TradeCheckLogo } from "@/components/marketing/Navbar";
import { GeminiSettingsModal } from "@/components/app/GeminiSettingsModal";
import { API_BASE, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
const PhotorealGlobe = dynamic(
  () => import("@/components/opportunity-map/PhotorealGlobe").then((m) => m.PhotorealGlobe),
  { ssr: false }
);
const SatelliteFallbackMap = dynamic(
  () => import("@/components/opportunity-map/SatelliteFallbackMap").then((m) => m.SatelliteFallbackMap),
  { ssr: false }
);
import { HoverPeekCard } from "@/components/opportunity-map/HoverPeekCard";
import { LeftAnalyticsPanel } from "@/components/opportunity-map/LeftAnalyticsPanel";
import { RightIntelligencePanel } from "@/components/opportunity-map/RightIntelligencePanel";
import {
  BottomHUD,
  CompareCountriesModal,
  ConfigurationModal,
  DecisionReportModal,
  WhyScoreModal,
} from "@/components/opportunity-map/BottomBarAndModals";
import type {
  CatalogCountry,
  CatalogProduct,
  CountryDetailPayload,
  FilterMode,
  GlobeConfig,
  HoverPeekPayload,
  IntelligenceTabId,
  MapTheme,
  OverviewPayload,
  TimeframeMode,
  ViewMode,
} from "@/components/opportunity-map/types";

export default function GlobalOpportunityMapPage() {
  const { user, activeOrg, logout } = useAuth();

  // Light Glass Mode default for business users; Dark Command-Center toggle for analysts
  const [theme, setTheme] = useState<MapTheme>("light");
  const [viewMode, setViewMode] = useState<ViewMode>("globe");
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [expandedStage, setExpandedStage] = useState(false);
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(true);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(true);
  const [isDesktop, setIsDesktop] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [topSearch, setTopSearch] = useState("");
  const [topSearchFocused, setTopSearchFocused] = useState(false);
  const topSearchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const syncVp = () => setIsDesktop(window.innerWidth >= 1024);
    syncVp();
    window.addEventListener("resize", syncVp);
    return () => window.removeEventListener("resize", syncVp);
  }, []);

  const [selectedProduct, setSelectedProduct] = useState<string>("steel-flanges");
  const [selectedOrigin, setSelectedOrigin] = useState<string>("IND");
  const [timeframe, setTimeframe] = useState<TimeframeMode>("12m");
  const [month, setMonth] = useState<number>(6);
  const [filterMode, setFilterMode] = useState<FilterMode>("all");

  const [selectedIso3, setSelectedIso3] = useState<string | null>("DEU");
  const [hoveredIso3, setHoveredIso3] = useState<string | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number; isTouch: boolean } | null>(null);
  const [hoverPeek, setHoverPeek] = useState<HoverPeekPayload | null>(null);

  const [activeTab, setActiveTab] = useState<IntelligenceTabId>("overview");
  const [compareList, setCompareList] = useState<string[]>(["DEU", "ARE"]);

  const [configOpen, setConfigOpen] = useState(false);
  const [whyScoreOpen, setWhyScoreOpen] = useState(false);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [compareData, setCompareData] = useState<any[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportData, setReportData] = useState<any>(null);
  const [reportLoading, setReportLoading] = useState(false);

  const [scenariosOpen, setScenariosOpen] = useState(false);
  const [scenarioName, setScenarioName] = useState("");
  const [musafirInput, setMusafirInput] = useState("");
  const [musafirLoading, setMusafirLoading] = useState(false);
  const [musafirAnswer, setMusafirAnswer] = useState<{ answer: string; cited_sources: string[]; provider?: string } | null>(null);

  const [config, setConfig] = useState<GlobeConfig>({
    showBorders: true,
    showClouds: true,
    showNightLights: true,
    showAnalysisGrid: false,
    autoRotate: true,
    textureTier: "auto",
    solarMode: "utc",
  });

  // Catalog fetch
  const { data: catalog } = useQuery<{
    products: CatalogProduct[];
    countries: CatalogCountry[];
    num_id_to_iso3: Record<string, string>;
  }>({
    queryKey: ["opp-map-catalog", activeOrg?.id],
    queryFn: () => apiFetch("/opportunity-map/catalog"),
    enabled: Boolean(activeOrg),
  });

  // Overview + scored markets + trade arcs fetch
  const {
    data: overview,
    isLoading: overviewLoading,
    refetch: refetchOverview,
  } = useQuery<OverviewPayload>({
    queryKey: ["opp-map-overview", activeOrg?.id, selectedProduct, selectedOrigin, timeframe, month, filterMode],
    queryFn: () =>
      apiFetch(
        `/opportunity-map/overview?product=${encodeURIComponent(selectedProduct)}&origin=${encodeURIComponent(
          selectedOrigin
        )}&timeframe=${timeframe}&month=${month}&filter_mode=${filterMode}`
      ),
    enabled: Boolean(activeOrg),
  });

  // Full 10-tab country intelligence fetch on click/selection
  const { data: countryDetail, isLoading: detailLoading } = useQuery<CountryDetailPayload>({
    queryKey: ["opp-map-country", activeOrg?.id, selectedIso3, selectedProduct, selectedOrigin, timeframe, month],
    queryFn: () =>
      apiFetch(
        `/opportunity-map/country/${encodeURIComponent(selectedIso3 || "DEU")}?product=${encodeURIComponent(
          selectedProduct
        )}&origin=${encodeURIComponent(selectedOrigin)}&timeframe=${timeframe}&month=${month}&mode=full`
      ),
    enabled: Boolean(activeOrg && selectedIso3),
  });

  const { data: scenariosRes, refetch: refetchScenarios } = useQuery<{ scenarios: any[] }>({
    queryKey: ["opp-map-scenarios", activeOrg?.id],
    queryFn: () => apiFetch("/opportunity-map/scenarios"),
    enabled: Boolean(activeOrg && scenariosOpen),
  });

  const { data: alertsRes, refetch: refetchAlerts } = useQuery<{ alerts: any[] }>({
    queryKey: ["opp-map-alerts", activeOrg?.id],
    queryFn: () => apiFetch("/opportunity-map/alerts"),
    enabled: Boolean(activeOrg),
  });

  const isFollowingAlert = Boolean(
    alertsRes?.alerts?.some((a) => a.country_iso3 === selectedIso3 && a.product === selectedProduct && a.active)
  );

  // Instant <150ms hover peek resolved from loaded overview cache first, then API for unindexed countries
  const handleHoverCountry = useCallback(
    (iso3OrNull: string | null, nameHint: string | null, coords: { x: number; y: number } | null) => {
      if (!iso3OrNull || !coords) {
        setHoveredIso3(null);
        setHoverPos(null);
        setHoverPeek(null);
        return;
      }
      setHoveredIso3(iso3OrNull);
      setHoverPos({ ...coords, isTouch: window.innerWidth < 768 });

      const cached = overview?.all_countries?.find((c) => c.iso3 === iso3OrNull);
      if (cached) {
        setHoverPeek({
          iso3: cached.iso3,
          name: cached.name,
          flag: cached.flag,
          region: cached.region,
          limited_data: cached.limited_data,
          score: cached.score,
          confidence: cached.confidence,
          data_vintage: cached.data_vintage,
          annual_demand_usd_m: cached.demand_usd_m,
          demand_growth_pct: cached.demand_growth_pct,
          supply_gap_class: cached.supply_gap_class,
          mfn_duty_pct: cached.mfn_duty_pct,
          fta_duty_pct: cached.fta_duty_pct,
          freight_range_usd: cached.freight_range_usd,
          freight_basis: cached.freight_basis,
          news_counts: cached.news_counts,
          sources: cached.sources,
        });
      } else {
        setHoverPeek({
          iso3: iso3OrNull,
          name: nameHint || iso3OrNull,
          flag: "🌐",
          limited_data: true,
          score: null,
          confidence: 28,
        });
      }
    },
    [overview?.all_countries]
  );

  const handleSelectCountry = useCallback((iso3OrId: string) => {
    setHoveredIso3(null);
    setHoverPos(null);
    setHoverPeek(null);
    setSelectedIso3(iso3OrId);
    setActiveTab("overview");
  }, []);

  const handleToggleCompare = (iso3: string) => {
    setCompareList((prev) =>
      prev.includes(iso3) ? prev.filter((x) => x !== iso3) : prev.length >= 4 ? [...prev.slice(1), iso3] : [...prev, iso3]
    );
  };

  const openCompareModal = async () => {
    if (compareList.length === 0) return;
    setCompareModalOpen(true);
    setCompareLoading(true);
    try {
      const res = await apiFetch<{ items: any[] }>("/opportunity-map/compare", {
        method: "POST",
        body: JSON.stringify({
          product: selectedProduct,
          origin: selectedOrigin,
          countries: compareList,
          timeframe,
        }),
      });
      setCompareData(res.items || []);
    } finally {
      setCompareLoading(false);
    }
  };

  const openDecisionReport = async () => {
    if (!selectedIso3) return;
    setReportModalOpen(true);
    setReportLoading(true);
    setReportData(null);
    try {
      const res = await apiFetch("/opportunity-map/decision-report", {
        method: "POST",
        body: JSON.stringify({
          product: selectedProduct,
          origin: selectedOrigin,
          destination_iso3: selectedIso3,
          timeframe,
          format: "json",
        }),
      });
      setReportData(res);
    } finally {
      setReportLoading(false);
    }
  };

  const downloadReportPdf = async () => {
    if (!selectedIso3) return;
    const token = localStorage.getItem("tc_access_token");
    const orgId = localStorage.getItem("tc_org_id");
    const res = await fetch(`${API_BASE}/opportunity-map/decision-report`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(orgId ? { "X-Organisation-Id": orgId } : {}),
      },
      body: JSON.stringify({
        product: selectedProduct,
        origin: selectedOrigin,
        destination_iso3: selectedIso3,
        timeframe,
        format: "pdf",
      }),
    });
    if (res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `TradeCheck_Decision_Report_${selectedIso3}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handleAskMusafir = async (preset?: string) => {
    const q = (preset ?? musafirInput).trim();
    if (!q) return;
    if (preset) setMusafirInput(preset);
    setMusafirLoading(true);
    try {
      const res = await apiFetch<{ answer: string; cited_sources: string[]; provider: string }>("/opportunity-map/musafir-ask", {
        method: "POST",
        body: JSON.stringify({
          question: q,
          product: selectedProduct,
          origin: selectedOrigin,
          destination_iso3: selectedIso3,
          timeframe,
        }),
      });
      setMusafirAnswer(res);
    } finally {
      setMusafirLoading(false);
    }
  };

  const handleSaveScenario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scenarioName.trim()) return;
    await apiFetch("/opportunity-map/scenarios", {
      method: "POST",
      body: JSON.stringify({
        name: scenarioName.trim(),
        product: selectedProduct,
        origin: selectedOrigin,
        timeframe,
      }),
    });
    setScenarioName("");
    void refetchScenarios();
  };

  const handleToggleAlert = async (active: boolean) => {
    if (!selectedIso3 || !countryDetail) return;
    await apiFetch("/opportunity-map/alerts", {
      method: "POST",
      body: JSON.stringify({
        product: selectedProduct,
        country_iso3: selectedIso3,
        country_name: countryDetail.name,
        active,
      }),
    });
    void refetchAlerts();
  };

  // Keyboard shortcuts for accessibility (Escape clears hover/modals, Cmd/Ctrl+Space focuses search)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.code === "Space") {
        e.preventDefault();
        topSearchRef.current?.focus();
      }
      if (e.key === "Escape") {
        setConfigOpen(false);
        setWhyScoreOpen(false);
        setCompareModalOpen(false);
        setReportModalOpen(false);
        setScenariosOpen(false);
        setGeminiModalOpen(false);
        setTopSearchFocused(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const searchMatches = useMemo(() => {
    const q = topSearch.trim().toLowerCase();
    if (!q) return { countries: [] as any[], products: [] as CatalogProduct[] };
    const matchedCountries = (overview?.all_countries || [])
      .filter((c) => c.name.toLowerCase().includes(q) || c.iso3.toLowerCase().includes(q))
      .slice(0, 5);
    const matchedProducts = (catalog?.products || [])
      .filter((p: any) =>
        p.name.toLowerCase().includes(q) ||
        p.hs_code.toLowerCase().includes(q) ||
        String(p.sector_name || "").toLowerCase().includes(q) ||
        String(p.category || "").toLowerCase().includes(q)
      )
      .slice(0, 6);
    return { countries: matchedCountries, products: matchedProducts };
  }, [topSearch, overview?.all_countries, catalog?.products]);

  const isDark = theme === "dark";
  const topBarCls = isDark
    ? "bg-[#0F1D33]/90 border-white/15 text-white shadow-[0_14px_34px_rgba(0,0,0,0.45)]"
    : "bg-white/85 border-slate-900/10 text-[#0F1D33] shadow-[0_12px_36px_-10px_rgba(15,29,51,0.10),0_2px_8px_rgba(15,29,51,0.04)]";

  const originObj: CatalogCountry = overview?.origin || {
    iso3: "IND",
    iso2: "IN",
    num_id: "356",
    name: "India",
    flag: "🇮🇳",
    region: "South Asia",
    lat: 20.5937,
    lng: 78.9629,
    port: "Nhava Sheva (INNSA)",
  };

  const activeMarker = overview?.all_countries?.find((c) => c.iso3 === selectedIso3) || null;
  const useFallbackMap = webglUnavailable || viewMode === "map";
  const effectiveLeftOpen = !expandedStage && leftDrawerOpen;
  const effectiveRightOpen = !expandedStage && rightDrawerOpen;
  const globeLeftInsetPx = isDesktop && effectiveLeftOpen ? 300 : 0;
  const globeRightInsetPx = isDesktop && effectiveRightOpen ? 322 : 0;

  return (
    <div
      data-tc-app
      className={`relative h-[100dvh] w-full overflow-hidden transition-colors duration-300 ${
        isDark ? "bg-[#040812] text-white" : "bg-[#EEF2F6] text-[#0F1D33]"
      }`}
    >
      {/* FULL-VIEWPORT 3D EARTH OR 2D SATELLITE MAP BACKGROUND LAYER (inset: 0; z-index: 0) */}
      <div className="fixed inset-0 z-0">
        <div className={useFallbackMap ? "invisible pointer-events-none h-full w-full" : "h-full w-full"}>
          <PhotorealGlobe
            theme={theme}
            viewMode={viewMode}
            config={config}
            month={month}
            origin={originObj}
            countries={overview?.countries || []}
            tradeArcs={overview?.trade_arcs || []}
            selectedIso3={selectedIso3}
            hoveredIso3={hoveredIso3}
            numIdToIso3={catalog?.num_id_to_iso3 || {}}
            expandedStage={expandedStage}
            onToggleExpandStage={() => setExpandedStage((v) => !v)}
            leftInsetPx={globeLeftInsetPx}
            rightInsetPx={globeRightInsetPx}
            onHoverCountry={handleHoverCountry}
            onSelectCountry={(iso) => {
              handleSelectCountry(iso);
              setRightDrawerOpen(true);
            }}
            onWebglUnavailable={() => setWebglUnavailable(true)}
          />
        </div>

        {useFallbackMap && (
          <div className="absolute inset-0 z-10">
            <SatelliteFallbackMap
              theme={theme}
              origin={originObj}
              countries={overview?.countries || []}
              tradeArcs={overview?.trade_arcs || []}
              selectedIso3={selectedIso3}
              numIdToIso3={catalog?.num_id_to_iso3 || {}}
              onHoverCountry={handleHoverCountry}
              onSelectCountry={(iso) => {
                handleSelectCountry(iso);
                setRightDrawerOpen(true);
              }}
            />
          </div>
        )}
      </div>

      {/* DETACHED TOP FLOATING ISLANDS (pointer-events: none on wrapper so open sky/globe stays draggable) */}
      <header className="pointer-events-none fixed inset-x-3 top-3 z-30 flex flex-wrap items-start justify-between gap-3">
        {/* TOP-LEFT ISLAND: Brand Badge, Non-Truncated Product & Origin Dropdowns, Configuration / New Scenario / Compare */}
        <div
          style={{ backdropFilter: "blur(20px)" }}
          className={`pointer-events-auto max-w-[min(100%,740px)] rounded-[18px] border px-3 py-1.5 flex flex-col gap-1.5 ${topBarCls}`}
        >
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <Link
              href="/app/intelligence"
              aria-label="Back to Trade & HS Intel"
              title="Back to Trade & HS Intel"
              className={`tc-btn inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
                isDark ? "border-white/15 hover:border-[#14B8A6]" : "border-slate-900/10 bg-[#F8FAFC] hover:border-[#0D9488]"
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <Link href="/app" className="hidden sm:block shrink-0" title="TradeCheck AI">
              <TradeCheckLogo />
            </Link>
            <div className="min-w-0 pr-1">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-[#0D9488] leading-none whitespace-nowrap">
                Global Opportunity Map
              </p>
              <p className="mt-0.5 truncate text-[11px] font-semibold leading-tight whitespace-nowrap">
                {activeOrg?.name || "VA LOGISTICS"} · {webglUnavailable ? "2D Satellite" : "3D Trade Intel"}
              </p>
            </div>

            <div className="flex items-center gap-1.5 ml-auto shrink-0">
              <button
                type="button"
                onClick={() => setConfigOpen(true)}
                className={`tc-btn inline-flex h-7 items-center gap-1 border px-2.5 text-[10px] font-semibold transition-colors ${
                  isDark ? "border-white/15 hover:border-[#14B8A6]" : "border-slate-900/10 bg-[#F8FAFC] hover:border-[#0D9488]"
                }`}
              >
                <SlidersHorizontal className="h-3 w-3 text-[#0D9488]" />
                <span>Configuration</span>
              </button>
              <button
                type="button"
                onClick={() => setScenariosOpen(true)}
                className={`tc-btn inline-flex h-7 items-center gap-1 border px-2.5 text-[10px] font-semibold transition-colors ${
                  isDark ? "border-white/15 hover:border-[#14B8A6]" : "border-slate-900/10 bg-[#F8FAFC] hover:border-[#0D9488]"
                }`}
              >
                <BookmarkPlus className="h-3 w-3 text-[#0D9488]" />
                <span>New Scenario</span>
              </button>
              <button
                type="button"
                onClick={() => void openCompareModal()}
                className={`tc-btn inline-flex h-7 items-center gap-1 border px-2.5 text-[10px] font-semibold transition-colors ${
                  isDark ? "border-white/15 hover:border-[#14B8A6]" : "border-slate-900/10 bg-[#F8FAFC] hover:border-[#0D9488]"
                }`}
              >
                <GitCompareArrows className="h-3 w-3 text-[#4F46E5]" />
                <span>Compare ({compareList.length}/4)</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select Product or Material"
              title={(catalog?.products || []).find((p) => p.id === selectedProduct)?.name || "Select Product or Material"}
              value={selectedProduct}
              onChange={(e) => setSelectedProduct(e.target.value)}
              className={`h-8 min-w-[220px] xl:min-w-[260px] max-w-[330px] text-ellipsis rounded-xl border px-2.5 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                isDark
                  ? "border-white/15 bg-[#0F1D33] text-white"
                  : "border-slate-900/10 bg-[#F8FAFC] text-[#0F1D33]"
              }`}
            >
              {Object.entries(
                (catalog?.products || []).reduce<Record<string, CatalogProduct[]>>((acc, item: any) => {
                  const sec = item.sector_name || item.category || "Traded Goods";
                  acc[sec] = acc[sec] || [];
                  acc[sec].push(item);
                  return acc;
                }, {})
              ).map(([secLabel, items]) => (
                <optgroup key={secLabel} label={secLabel} className="text-slate-900 font-semibold">
                  {items.map((p) => (
                    <option key={p.id} value={p.id} className="text-slate-900 font-normal">
                      {p.name} ({p.hs_code})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            <select
              aria-label="Select Origin Country"
              title={`Origin: ${originObj.name} (${originObj.port})`}
              value={selectedOrigin}
              onChange={(e) => setSelectedOrigin(e.target.value)}
              className={`h-8 min-w-[155px] max-w-[215px] text-ellipsis rounded-xl border px-2.5 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
                isDark
                  ? "border-white/15 bg-[#0F1D33] text-white"
                  : "border-slate-900/10 bg-[#F8FAFC] text-[#0F1D33]"
              }`}
            >
              {(catalog?.countries || []).map((c) => (
                <option key={c.iso3} value={c.iso3} className="text-slate-900">
                  Origin: {c.flag} {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* TOP-RIGHT ISLAND: Search Pill (⌘+Space), Theme Toggle, Gemini Key, Export Report, New Analysis */}
        <div
          style={{ backdropFilter: "blur(20px)" }}
          className={`pointer-events-auto rounded-[20px] border px-3 py-2 flex flex-wrap items-center gap-2 ${topBarCls}`}
        >
          <div className="relative min-w-[180px] w-[196px] xl:w-[250px]">
            <div
              className={`flex h-8 items-center gap-2 rounded-full border px-3 transition-colors ${
                isDark
                  ? "border-white/15 bg-white/5 focus-within:border-[#14B8A6]"
                  : "border-slate-900/10 bg-[#F8FAFC] focus-within:border-[#0D9488] focus-within:bg-white"
              }`}
            >
              <Search className="h-3.5 w-3.5 shrink-0 text-[#475569]" />
              <input
                ref={topSearchRef}
                value={topSearch}
                onFocus={() => setTopSearchFocused(true)}
                onBlur={() => setTimeout(() => setTopSearchFocused(false), 160)}
                onChange={(e) => setTopSearch(e.target.value)}
                placeholder="Search markets, HS codes, or reports..."
                aria-label="Search markets, HS codes, or reports"
                className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none placeholder:text-current/50"
              />
              <kbd
                className={`hidden sm:inline-flex items-center rounded border px-1 py-0.5 font-mono text-[9px] ${
                  isDark ? "border-white/15 text-white/65" : "border-slate-900/10 bg-white text-[#64748B]"
                }`}
              >
                ⌘+Space
              </kbd>
            </div>

            {topSearchFocused &&
              topSearch.trim() &&
              (searchMatches.countries.length > 0 || searchMatches.products.length > 0) && (
                <div
                  style={{ backdropFilter: "blur(20px)" }}
                  className={`absolute left-0 right-0 top-10 z-50 rounded-[16px] border p-2 shadow-xl text-xs space-y-1 ${topBarCls}`}
                >
                  {searchMatches.countries.map((c: any) => (
                    <button
                      key={c.iso3}
                      type="button"
                      onMouseDown={() => {
                        handleSelectCountry(c.iso3);
                        setRightDrawerOpen(true);
                        setTopSearch("");
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left hover:bg-[#0D9488]/10"
                    >
                      <span className="font-semibold">
                        {c.flag} {c.name} ({c.iso3})
                      </span>
                      <span className="font-mono text-[10px] text-[#0D9488]">{c.score ?? "Limited"}</span>
                    </button>
                  ))}
                  {searchMatches.products.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={() => {
                        setSelectedProduct(p.id);
                        setTopSearch("");
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left hover:bg-[#4F46E5]/10"
                    >
                      <span className="truncate font-semibold">{p.name}</span>
                      <span className="font-mono text-[10px] text-[#4F46E5]">HS {p.hs_code}</span>
                    </button>
                  ))}
                </div>
              )}
          </div>

          <button
            type="button"
            onClick={() => setGeminiModalOpen(true)}
            title="Configure Gemini Deep Insight API & model"
            aria-label="Configure Optional Gemini API Key"
            className={`tc-btn inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
              isDark ? "border-white/15 hover:border-[#14B8A6]" : "border-slate-900/10 bg-[#F8FAFC] hover:border-[#0D9488]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[#0D9488]" />
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            aria-label="Toggle Light Mist or Dark Space Theme"
            title={isDark ? "Switch to Cool Mist Light Mode" : "Switch to Dark Space Mode"}
            className={`tc-btn inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
              isDark ? "border-white/15 hover:border-[#14B8A6]" : "border-slate-900/10 bg-[#F8FAFC] hover:border-[#0D9488]"
            }`}
          >
            {isDark ? <Sun className="h-3.5 w-3.5 text-cyan-300" /> : <Moon className="h-3.5 w-3.5 text-[#0F1D33]" />}
          </button>

          <button
            type="button"
            onClick={() => void openDecisionReport()}
            disabled={!selectedIso3}
            title="Generate & export Trade Decision Report PDF"
            className="tc-btn inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0F1D33] px-3 text-[11px] font-semibold text-white hover:bg-[#1E293B]"
          >
            <Download className="h-3.5 w-3.5 text-[#14B8A6]" />
            <span className="hidden sm:inline">Export Report</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFilterMode("all");
              setSelectedIso3(null);
              setExpandedStage(false);
              void refetchOverview();
            }}
            title="Reset filters and run fresh corridor scan"
            className="tc-btn inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0D9488] px-3 text-[11px] font-semibold text-white hover:bg-[#0B7D73]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New Analysis</span>
          </button>
        </div>
      </header>

      {/* FLOATING LEFT MARKET PULSE DRAWER (~288px) */}
      <LeftAnalyticsPanel
        open={effectiveLeftOpen}
        onToggleOpen={() => {
          if (expandedStage) {
            setExpandedStage(false);
            setLeftDrawerOpen(true);
          } else {
            setLeftDrawerOpen((v) => !v);
          }
        }}
        theme={theme}
        overview={overview || null}
        loading={overviewLoading}
        filterMode={filterMode}
        onChangeFilter={setFilterMode}
        selectedIso3={selectedIso3}
        compareList={compareList}
        onSelectCountry={(iso) => {
          handleSelectCountry(iso);
          setRightDrawerOpen(true);
        }}
        onToggleCompare={handleToggleCompare}
      />

      {/* COMPACT FROSTED COUNTRY CALLOUT */}
      <HoverPeekCard
        peek={hoverPeek}
        position={hoverPos}
        theme={theme}
        leftInsetPx={globeLeftInsetPx}
        rightInsetPx={globeRightInsetPx}
        onSelect={() => {
          if (hoverPeek) {
            handleSelectCountry(hoverPeek.iso3);
            setRightDrawerOpen(true);
          }
        }}
        onClose={() => {
          setHoveredIso3(null);
          setHoverPos(null);
          setHoverPeek(null);
        }}
      />

      {/* FLOATING RIGHT DESTINATION INTELLIGENCE DRAWER (~310px, collapsible) */}
      <RightIntelligencePanel
        open={effectiveRightOpen}
        onToggleOpen={() => {
          if (expandedStage) {
            setExpandedStage(false);
            setRightDrawerOpen(true);
          } else {
            setRightDrawerOpen((v) => !v);
          }
        }}
        theme={theme}
        detail={countryDetail || null}
        loading={detailLoading}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        compareList={compareList}
        onToggleCompare={handleToggleCompare}
        onOpenReport={() => void openDecisionReport()}
        onOpenWhyScore={() => setWhyScoreOpen(true)}
        onAskMusafir={(p) => void handleAskMusafir(p)}
        onCloseMobileSelection={() => setSelectedIso3(null)}
        isFollowingAlert={isFollowingAlert}
        onToggleAlert={(act) => void handleToggleAlert(act)}
      />

      {/* DETACHED FLOATING BOTTOM HUD GROUPS */}
      <BottomHUD
        theme={theme}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        timeframe={timeframe}
        onChangeTimeframe={setTimeframe}
        month={month}
        onChangeMonth={setMonth}
        compareList={compareList}
        allCountries={overview?.all_countries || []}
        onRemoveCompare={handleToggleCompare}
        onOpenCompareModal={() => void openCompareModal()}
        origin={originObj}
        selectedCountry={activeMarker}
        filterMode={filterMode}
        onChangeFilter={setFilterMode}
        musafirInput={musafirInput}
        onChangeMusafirInput={setMusafirInput}
        onAskMusafir={(q) => void handleAskMusafir(q)}
        musafirAnswer={musafirAnswer}
        musafirLoading={musafirLoading}
        onDismissMusafir={() => setMusafirAnswer(null)}
        cachePolicy={overview?.cache_policy || "Stats 48h · Tariffs 72h · News 3h"}
        userName={user?.full_name || "AKSHIT"}
        orgName={activeOrg?.name || "VA LOGISTICS"}
        onLogout={logout}
      />

      {/* MODALS */}
        <ConfigurationModal open={configOpen} onClose={() => setConfigOpen(false)} theme={theme} config={config} onChangeConfig={setConfig} />
        <GeminiSettingsModal open={geminiModalOpen} onClose={() => setGeminiModalOpen(false)} dark={isDark} />
        <WhyScoreModal open={whyScoreOpen} onClose={() => setWhyScoreOpen(false)} theme={theme} detail={countryDetail || null} />
        <CompareCountriesModal open={compareModalOpen} onClose={() => setCompareModalOpen(false)} theme={theme} items={compareData} loading={compareLoading} />
        <DecisionReportModal
          open={reportModalOpen}
          onClose={() => setReportModalOpen(false)}
          theme={theme}
          reportData={reportData}
          loading={reportLoading}
          onDownloadPdf={() => void downloadReportPdf()}
        />

        {/* Scenarios Manager Modal */}
        {scenariosOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Saved Corridor Scenarios"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1D33]/50 backdrop-blur-sm p-4"
            onClick={() => setScenariosOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-md rounded-[20px] border p-6 space-y-4 text-xs ${
                isDark ? "bg-[#0F1D33] border-white/15 text-white" : "bg-white border-[#E6E3DC] text-[#0F1D33]"
              }`}
            >
              <div className="flex items-center justify-between border-b border-current/10 pb-3">
                <h3 className="font-serif text-base font-medium">Saved Corridor Scenarios</h3>
                <button type="button" onClick={() => setScenariosOpen(false)} className="rounded-full p-1 hover:bg-current/10">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={handleSaveScenario} className="flex gap-2">
                <input
                  value={scenarioName}
                  onChange={(e) => setScenarioName(e.target.value)}
                  placeholder="Scenario name (e.g. Steel Flanges -> EU)"
                  className="flex-1 rounded-xl border border-current/20 bg-transparent px-3 py-2 text-xs"
                />
                <button type="submit" className="tc-btn bg-[#0D9488] px-3 py-2 text-xs font-semibold text-white">
                  <Plus className="h-3.5 w-3.5 inline mr-1" /> Save
                </button>
              </form>
              <div className="tc-scroll-contain max-h-56 space-y-2 overflow-y-auto">
                {(scenariosRes?.scenarios || []).length === 0 ? (
                  <p className="py-4 text-center opacity-60">No saved scenarios yet.</p>
                ) : (
                  scenariosRes?.scenarios.map((s: any) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedProduct(s.product);
                        setSelectedOrigin(s.origin);
                        setTimeframe(s.timeframe || "12m");
                        setScenariosOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl border border-current/15 px-3 py-2 text-left hover:border-[#0D9488]"
                    >
                      <span className="font-semibold">{s.name}</span>
                      <span className="font-mono text-[10px] opacity-70">{s.origin} · {s.timeframe}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
