"use client";

import React, { useCallback, useEffect, useState } from "react";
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
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { TradeCheckLogo } from "@/components/marketing/Navbar";
import { API_BASE, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PhotorealGlobe } from "@/components/opportunity-map/PhotorealGlobe";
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

  // Keyboard shortcuts for accessibility (Escape clears hover/modals)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setConfigOpen(false);
        setWhyScoreOpen(false);
        setCompareModalOpen(false);
        setReportModalOpen(false);
        setScenariosOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isDark = theme === "dark";
  const topBarCls = isDark
    ? "bg-[#0B1526]/82 border-white/12 text-white shadow-[0_14px_34px_rgba(0,0,0,0.45)]"
    : "bg-white/84 border-white/85 text-[var(--tc-ink)] shadow-[0_14px_34px_-10px_rgba(10,26,58,0.14)]";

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

  return (
    <div
      className={`relative h-[100dvh] w-full overflow-hidden flex flex-col transition-colors duration-300 ${
        isDark
          ? "bg-[radial-gradient(circle_at_50%_42%,#0F1F3A_0%,#060B16_75%,#03060C_100%)] text-white"
          : "bg-[radial-gradient(circle_at_50%_42%,#F6FAFD_0%,#E7F0F7_68%,#DCE8F2_100%)] text-[var(--tc-ink)]"
      }`}
    >
      {/* CENTRAL PHOTOREALISTIC 3D GLOBE OR 2D SATELLITE FALLBACK LAYER */}
      <div className="absolute inset-0 z-0">
        {useFallbackMap ? (
          <SatelliteFallbackMap
            theme={theme}
            origin={originObj}
            countries={overview?.countries || []}
            tradeArcs={overview?.trade_arcs || []}
            selectedIso3={selectedIso3}
            numIdToIso3={catalog?.num_id_to_iso3 || {}}
            onHoverCountry={handleHoverCountry}
            onSelectCountry={handleSelectCountry}
          />
        ) : (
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
            onHoverCountry={handleHoverCountry}
            onSelectCountry={handleSelectCountry}
            onWebglUnavailable={() => setWebglUnavailable(true)}
          />
        )}
      </div>

      {/* FLOATING TOP COMMAND BAR */}
      <header className="pointer-events-none relative z-30 px-3 pt-3">
        <div className={`pointer-events-auto flex flex-wrap items-center justify-between gap-2.5 rounded-[20px] border px-4 py-2.5 backdrop-blur-xl ${topBarCls}`}>
          {/* Brand + Back */}
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/app/intelligence"
              aria-label="Back to Trade & HS Intel"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-current/15 hover:border-[#14B8A6] transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <Link href="/app" className="hidden sm:block shrink-0">
              <TradeCheckLogo />
            </Link>
            <div className="min-w-0">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-[#14B8A6]">
                Global Opportunity Map
              </p>
              <p className="truncate text-xs font-semibold">
                {webglUnavailable ? "2D Satellite Fallback Active" : "NASA 3D Trade Intelligence"}
              </p>
            </div>
          </div>

          {/* Product / Material + Origin Country Selectors */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select Product or Material"
              value={selectedProduct}
              onChange={(e) => setSelectedProduct(e.target.value)}
              className={`h-9 max-w-[230px] rounded-xl border px-3 text-xs font-semibold focus:outline-none ${
                isDark
                  ? "border-white/15 bg-[#0F1D32] text-white"
                  : "border-[var(--tc-border)] bg-white text-[var(--tc-ink)]"
              }`}
            >
              {(catalog?.products || []).map((p) => (
                <option key={p.id} value={p.id} className="text-slate-900">
                  {p.name} ({p.hs_code})
                </option>
              ))}
            </select>

            <select
              aria-label="Select Origin Country"
              value={selectedOrigin}
              onChange={(e) => setSelectedOrigin(e.target.value)}
              className={`h-9 max-w-[165px] rounded-xl border px-3 text-xs font-semibold focus:outline-none ${
                isDark
                  ? "border-white/15 bg-[#0F1D32] text-white"
                  : "border-[var(--tc-border)] bg-white text-[var(--tc-ink)]"
              }`}
            >
              {(catalog?.countries || []).map((c) => (
                <option key={c.iso3} value={c.iso3} className="text-slate-900">
                  Origin: {c.flag} {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Action Toolbar: Configuration, New Scenarios, Comparison Mode, Theme Toggle, Export Report, New Analysis */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfigOpen(true)}
              className="tc-btn inline-flex h-9 items-center gap-1.5 border border-current/15 px-3 text-[11px] font-semibold hover:border-[#14B8A6]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#14B8A6]" />
              <span className="hidden xl:inline">Configuration</span>
            </button>
            <button
              type="button"
              onClick={() => setScenariosOpen(true)}
              className="tc-btn inline-flex h-9 items-center gap-1.5 border border-current/15 px-3 text-[11px] font-semibold hover:border-[#14B8A6]"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-[#14B8A6]" />
              <span className="hidden xl:inline">New Scenarios</span>
            </button>
            <button
              type="button"
              onClick={() => void openCompareModal()}
              className="tc-btn inline-flex h-9 items-center gap-1.5 border border-current/15 px-3 text-[11px] font-semibold hover:border-[#14B8A6]"
            >
              <GitCompareArrows className="h-3.5 w-3.5 text-[#14B8A6]" />
              <span className="hidden xl:inline">Compare ({compareList.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              aria-label="Toggle Light Glass or Dark Command-Center Theme"
              title={isDark ? "Switch to Light Glass Mode" : "Switch to Dark Command-Center Mode"}
              className="tc-btn inline-flex h-9 w-9 items-center justify-center border border-current/15 hover:border-[#14B8A6]"
            >
              {isDark ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4 text-[var(--tc-navy)]" />}
            </button>
            <button
              type="button"
              onClick={() => void openDecisionReport()}
              disabled={!selectedIso3}
              className="tc-btn inline-flex h-9 items-center gap-1.5 bg-[var(--tc-navy)] px-3 text-[11px] font-semibold text-white hover:bg-[var(--tc-navy-700)]"
            >
              <Download className="h-3.5 w-3.5 text-[#14B8A6]" />
              <span className="hidden sm:inline">Export Report</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterMode("all");
                setSelectedIso3(null);
                void refetchOverview();
              }}
              className="tc-btn inline-flex h-9 items-center gap-1.5 bg-[#14B8A6] px-3 text-[11px] font-semibold text-white hover:bg-[#11736D]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New Analysis</span>
            </button>
          </div>
        </div>
      </header>

      {/* MIDDLE FLOATING HUD LAYER: LEFT ANALYTICS + CENTRAL INTERACTION + RIGHT 10-TAB INTELLIGENCE */}
      <div className="pointer-events-none relative z-20 flex min-h-0 flex-1 justify-between overflow-hidden pb-14">
        <LeftAnalyticsPanel
          theme={theme}
          overview={overview || null}
          loading={overviewLoading}
          filterMode={filterMode}
          onChangeFilter={setFilterMode}
          selectedIso3={selectedIso3}
          compareList={compareList}
          onSelectCountry={handleSelectCountry}
          onToggleCompare={handleToggleCompare}
          user={user}
          orgName={activeOrg?.name || "TradeCheck Workspace"}
          onLogout={logout}
        />

        <div className="flex-1" />

        <RightIntelligencePanel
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
      </div>

      {/* HOVER PEEK CARD (<150ms cursor tooltip / touch mini-sheet) */}
      <HoverPeekCard
        peek={hoverPeek}
        position={hoverPos}
        theme={theme}
        onSelect={() => hoverPeek && handleSelectCountry(hoverPeek.iso3)}
        onClose={() => {
          setHoveredIso3(null);
          setHoverPos(null);
          setHoverPeek(null);
        }}
      />

      {/* BOTTOM BAR: COMPARE TRAY, MUSAFIR COMMAND BAR, PILL SWITCHER, TIMELINE & MINI-MAP */}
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
      />

      {/* MODALS */}
      <ConfigurationModal open={configOpen} onClose={() => setConfigOpen(false)} theme={theme} config={config} onChangeConfig={setConfig} />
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setScenariosOpen(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-[24px] border p-6 space-y-4 text-xs ${
              isDark ? "bg-[#0B1526] border-white/15 text-white" : "bg-white border-[var(--tc-border)] text-[var(--tc-ink)]"
            }`}
          >
            <div className="flex items-center justify-between border-b border-current/10 pb-3">
              <h3 className="text-sm font-semibold">Saved Corridor Scenarios</h3>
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
              <button type="submit" className="tc-btn bg-[#14B8A6] px-3 py-2 text-xs font-semibold text-white">
                <Plus className="h-3.5 w-3.5 inline mr-1" /> Save
              </button>
            </form>
            <div className="max-h-56 space-y-2 overflow-y-auto">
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
                    className="flex w-full items-center justify-between rounded-xl border border-current/12 px-3 py-2 text-left hover:border-[#14B8A6]"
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
