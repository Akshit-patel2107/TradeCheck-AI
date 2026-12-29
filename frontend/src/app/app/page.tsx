"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Coins,
  FileText,
  FolderPlus,
  Loader2,
  MoreHorizontal,
  Search,
  ShieldAlert,
  Ship,
  Sparkles,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, severityBadgeClass, statusBadgeClass } from "@/lib/utils";
import {
  accentBtnCls,
  BannerAlert,
  CountUpNumber,
  EmptyState,
  inputCls,
  secondaryBtnCls,
  selectCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

interface TransactionItem {
  id: string;
  reference_code: string;
  title: string;
  buyer_name: string;
  seller_name: string;
  origin_country: string;
  destination_country: string;
  document_count: number;
  verification_status: string;
  risk_level: string;
  is_demo: boolean;
  updated_at: string;
}

interface AnalyticsOverview {
  kpis: {
    total_transactions: number;
    documents_processed: number;
    verification_completed: number;
    documents_requiring_review: number;
    critical_discrepancies: number;
    open_correction_tasks: number;
    average_processing_ms: number | null;
    verification_accuracy_note: string;
  };
  monthly_trends: { month: string; transactions: number; documents: number; findings: number }[];
  recent_activity: { id: string; action: string; resource_type: string; created_at: string }[];
}

function SemicircleComplianceGauge({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const r = 54;
  const cx = 72;
  const cy = 66;
  const circumference = Math.PI * r;
  const dashOffset = circumference - (clamped / 100) * circumference;
  const angle = Math.PI * (1 - clamped / 100);
  const dotX = cx + r * Math.cos(angle);
  const dotY = cy - r * Math.sin(angle);

  return (
    <div className="relative flex shrink-0 flex-col items-center">
      <svg viewBox="0 0 144 82" className="w-32 sm:w-36 h-[86px] overflow-visible" aria-hidden="true">
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="#E4DFD3"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="var(--tc-amber)"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: "stroke-dashoffset 650ms cubic-bezier(0.16, 1, 0.3, 1)" }}
        />
        <circle
          cx={dotX}
          cy={dotY}
          r="6"
          fill="#FCFBF7"
          stroke="var(--tc-amber)"
          strokeWidth="3"
          style={{ transition: "all 650ms cubic-bezier(0.16, 1, 0.3, 1)" }}
        />
      </svg>
    </div>
  );
}

export default function DashboardOverviewPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { activeOrg } = useAuth();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const canWrite = activeOrg?.role !== "viewer";

  const {
    data: analytics,
    isLoading: loadingAnalytics,
    isError: analyticsError,
    error: analyticsErrObj,
  } = useQuery<AnalyticsOverview>({
    queryKey: ["analytics-overview", activeOrg?.id],
    queryFn: () => apiFetch<AnalyticsOverview>("/analytics/overview"),
    enabled: Boolean(activeOrg),
  });

  const { data: commandCenter } = useQuery<any>({
    queryKey: ["command-center", activeOrg?.id],
    queryFn: () => apiFetch("/operations/command-center"),
    enabled: Boolean(activeOrg),
  });

  const { data: intelFeed } = useQuery<any>({
    queryKey: ["intel-feed", activeOrg?.id],
    queryFn: () => apiFetch("/analytics/intelligence-feed"),
    enabled: Boolean(activeOrg),
  });

  const {
    data: transactions = [],
    isLoading: loadingTx,
    isError: txError,
  } = useQuery<TransactionItem[]>({
    queryKey: ["transactions", activeOrg?.id, search, statusFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (statusFilter) qs.set("status_filter", statusFilter);
      return apiFetch<TransactionItem[]>(`/transactions?${qs.toString()}`);
    },
    enabled: Boolean(activeOrg),
  });

  const handleLoadDemo = async () => {
    setSeedingDemo(true);
    setActionError(null);
    try {
      const res = await apiFetch<{ transaction_id: string }>("/demo/seed", { method: "POST" });
      await qc.invalidateQueries();
      router.push(`/app/transactions/${res.transaction_id}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not load synthetic demo workspace.");
    } finally {
      setSeedingDemo(false);
    }
  };

  const kpis = analytics?.kpis;
  const totalTx = kpis?.total_transactions ?? 0;
  const docsProcessed = kpis?.documents_processed ?? 0;
  const verificationsDone = kpis?.verification_completed ?? 0;
  const docsReview = kpis?.documents_requiring_review ?? 0;
  const criticalCount = kpis?.critical_discrepancies ?? 0;
  const openCorrections = kpis?.open_correction_tasks ?? 0;
  const isEmpty = !loadingAnalytics && totalTx === 0;

  const readinessScore =
    totalTx > 0 ? Math.min(100, Math.round((verificationsDone / totalTx) * 100)) : 0;

  const shipTotal = commandCenter?.shipments?.total_shipments ?? 0;
  const shipTransit = commandCenter?.shipments?.in_transit ?? 0;
  const shipDelivered = commandCenter?.shipments?.delivered ?? 0;
  const shipDelayed = commandCenter?.shipments?.delayed ?? 0;
  const shipDenom = Math.max(1, shipTotal);

  const outstandingStr =
    Object.keys(commandCenter?.finance?.outstanding_by_currency || {}).length > 0
      ? Object.entries(commandCenter.finance.outstanding_by_currency)
          .map(([c, v]) => `${c} ${Number(v).toLocaleString()}`)
          .join(" · ")
      : "USD 0";

  const monthlyTrends = analytics?.monthly_trends || [];
  const hasCalibratedTrends = monthlyTrends.length >= 2;
  const latestTrend = monthlyTrends[monthlyTrends.length - 1];

  return (
    <div className="min-w-0 space-y-6">
      {/* Screen 1 Header */}
      <div className="flex min-w-0 flex-col gap-4 pb-1 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--tc-teal)]">
            COMMAND CENTRE
          </p>
          <h1 className="mt-1 text-2xl font-light leading-tight tracking-[-0.025em] text-[var(--tc-ink)] sm:text-[30px]">
            Trade Verification &amp; Risk Overview
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--tc-ink-muted)] truncate" title={activeOrg?.name || ""}>
            Live database metrics for <strong className="font-semibold text-[var(--tc-ink)]">{activeOrg?.name}</strong>.
          </p>
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleLoadDemo}
              disabled={seedingDemo}
              className={secondaryBtnCls}
            >
              {seedingDemo ? (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--tc-teal)]" />
              ) : (
                <Sparkles className="w-4 h-4 text-[var(--tc-teal)]" />
              )}
              Load Synthetic Demo Workspace
            </button>
            <Link href="/app/transactions?new=1" className={accentBtnCls}>
              <FolderPlus className="w-4 h-4" />
              New Transaction
            </Link>
          </div>
        )}
      </div>

      {(actionError || analyticsError || txError) && (
        <BannerAlert tone="error">
          {actionError ||
            (analyticsErrObj instanceof Error ? analyticsErrObj.message : "Failed to load dashboard data from backend.")}
        </BannerAlert>
      )}

      {/* Top Summary Area (8-col Hero Overview + 4-col Verification Readiness & Alert Summary) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Hero Overview Card (8 cols) */}
        <div
          className="lg:col-span-8 min-w-0 flex flex-col justify-between gap-5 rounded-[20px] p-6 text-white shadow-[0_14px_34px_-10px_rgba(15,29,51,0.34)]"
          style={{
            background: "linear-gradient(125deg, #0F1D33 0%, #14233C 58%, #0D9488 100%)",
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-white/80">Total Transactions</p>
              <div className="mt-1.5 text-[42px] sm:text-[52px] font-semibold leading-none tracking-[-0.03em] tabular-nums">
                <CountUpNumber value={totalTx} />
              </div>
            </div>

            <Link
              href="/app/transactions"
              className="tc-btn inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white/12 hover:bg-white/20 px-4 py-2 text-xs font-semibold text-white border border-white/18 backdrop-blur-sm transition-colors"
            >
              <span>View all transactions</span>
              <ArrowRight className="h-3.5 w-3.5 text-[var(--tc-teal-bright)]" />
            </Link>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap gap-3 min-w-0">
              <div className="flex items-center gap-3 rounded-[14px] bg-white/12 backdrop-blur-sm border border-white/15 px-4 py-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 text-[var(--tc-teal-bright)]">
                  <FileText className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] text-white/80 whitespace-nowrap">Docs Processed</p>
                  <p className="text-base font-semibold tabular-nums">
                    <CountUpNumber value={docsProcessed} />
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-[14px] bg-white/12 backdrop-blur-sm border border-white/15 px-4 py-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 text-[var(--tc-teal-bright)]">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] text-white/80 whitespace-nowrap">Verifications Done</p>
                  <p className="text-base font-semibold tabular-nums">
                    <CountUpNumber value={verificationsDone} />
                  </p>
                </div>
              </div>
            </div>

            {/* Decorative Trade-Route Vector (Hidden below xl to prevent crowding) */}
            <div className="hidden xl:flex shrink-0 items-center justify-center" aria-hidden="true">
              <svg width="170" height="92" viewBox="0 0 210 130" fill="none" className="opacity-85">
                <path
                  d="M24 98 C65 38, 128 104, 182 32"
                  stroke="rgba(255,255,255,0.45)"
                  strokeWidth="2"
                  strokeDasharray="5 5"
                />
                <path
                  d="M42 36 C96 20, 134 78, 186 78"
                  stroke="rgba(20,184,166,0.75)"
                  strokeWidth="2"
                />
                <circle cx="24" cy="98" r="6" fill="#14B8A6" />
                <circle cx="24" cy="98" r="12" stroke="rgba(20,184,166,0.4)" />
                <circle cx="104" cy="64" r="5" fill="#FFFFFF" />
                <circle cx="182" cy="32" r="7" fill="#FFFFFF" />
                <circle cx="186" cy="78" r="5" fill="#39A9C9" />
              </svg>
            </div>
          </div>
        </div>

        {/* Side Highlight Card with Semicircular Gauge & Critical Discrepancy Summary (4 cols) */}
        <div
          className="lg:col-span-4 min-w-0 rounded-[20px] border border-[var(--tc-cream-strong)] p-6 flex h-full flex-col justify-between gap-4 shadow-[0_8px_24px_rgba(15,29,51,0.05)]"
          style={{
            background: "linear-gradient(155deg, #FCFBF7 0%, #FBF3DF 60%, #F5E7C4 100%)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--tc-ink-muted)]">Verification Score</p>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                <span className="text-[36px] sm:text-[40px] font-semibold leading-none tracking-tight text-[var(--tc-ink)] tabular-nums">
                  <CountUpNumber value={readinessScore} suffix="%" />
                </span>
                <span className="tc-chip bg-[#FCFBF7]/90 border border-[var(--tc-amber)]/35 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#78500D] tabular-nums">
                  {verificationsDone}/{totalTx}
                </span>
              </div>
            </div>
            <SemicircleComplianceGauge score={readinessScore} />
          </div>

          <p className="text-xs leading-relaxed text-[var(--tc-ink-body)]">
            {totalTx === 0
              ? "Create your first trade transaction to compute real verification readiness."
              : criticalCount > 0
                ? `${criticalCount} critical discrepancy findings require documentation correction.`
                : docsReview > 0
                  ? `${docsReview} uploaded document(s) await field review before terminal clearance.`
                  : "Active workspace verification rules are tracking cleanly across transactions."}
          </p>

          <Link
            href="/app/verification"
            className="flex min-h-[42px] items-center justify-between gap-3 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface)] px-4 py-2 shadow-sm hover:border-[var(--tc-teal)] transition-colors"
          >
            <span className="min-w-0 text-xs font-semibold text-[var(--tc-ink)]">
              Review flagged findings
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--tc-amber)] text-white shrink-0">
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        </div>
      </div>

      {/* Onboarding Empty State (when org has 0 transactions) */}
      {isEmpty && (
        <SurfaceCard>
          <div className="max-w-2xl">
            <span className="tc-chip inline-block px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider bg-[var(--tc-teal-soft)] text-[var(--tc-teal)]">
              Workspace Ready
            </span>
            <h2 className="mt-3 text-lg font-semibold text-[var(--tc-ink)]">
              Start your first international trade verification
            </h2>
            <p className="mt-1.5 text-sm text-[var(--tc-ink-muted)] leading-relaxed">
              Your organisation has 0 recorded transactions. Create a trade transaction and upload your Commercial Invoice, Packing List, Bill of Lading, or Letter of Credit—or launch our clearly labelled Synthetic India→Germany Demo.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link
                href="/app/transactions?new=1"
                className="tc-btn inline-flex items-center gap-2 px-4 py-2.5 bg-[var(--tc-navy)] text-white text-xs font-semibold hover:bg-[var(--tc-navy-700)]"
              >
                Create First Transaction
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <button type="button" onClick={handleLoadDemo} disabled={seedingDemo} className={accentBtnCls}>
                {seedingDemo ? "Generating Sample PDFs..." : "Explore Synthetic India→Germany Demo"}
              </button>
            </div>
          </div>
        </SurfaceCard>
      )}

      {/* Primary KPI Strip: 4 Aligned Tiles */}
      <div className="tc-card overflow-hidden grid grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--tc-border)]">
        {[
          { label: "Total Transactions", value: totalTx, icon: Activity, href: "/app/transactions" },
          { label: "Docs Processed", value: docsProcessed, icon: FileText, href: "/app/documents" },
          { label: "Verifications Done", value: verificationsDone, icon: CheckCircle2, href: "/app/verification" },
          { label: "Needs Review", value: docsReview, icon: AlertTriangle, href: "/app/documents" },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <Link
              key={stat.label}
              href={stat.href}
              className="group min-w-0 flex flex-col justify-between bg-[var(--tc-surface)] p-5 hover:bg-[var(--tc-surface-subtle)] transition-colors"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--tc-ink-muted)] min-w-0">
                <Icon className="h-4 w-4 shrink-0 text-[var(--tc-teal)]" />
                <span className="leading-snug">{stat.label}</span>
              </div>
              <div className="mt-3 text-[32px] sm:text-[38px] font-semibold leading-none tracking-tight text-[var(--tc-ink)] tabular-nums">
                <CountUpNumber value={stat.value} />
              </div>
            </Link>
          );
        })}
      </div>

      {/* Balanced 12-Column Workspace Grid: 8-Col Operational Modules & Trends + 4-Col Audit Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Main Workspace (8 cols) */}
        <div className="lg:col-span-8 min-w-0 flex flex-col gap-5">
          {/* Operational Cards Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
            {/* Finance & Recovery */}
            <Link
              href="/app/finance"
              className="tc-card tc-card-lift min-w-0 p-5 flex h-full flex-col justify-between gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="inline-flex min-w-0 items-center gap-2.5 text-sm font-semibold text-[var(--tc-ink)]">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--tc-teal-soft)] text-[var(--tc-teal)]">
                    <Coins className="h-4 w-4" />
                  </span>
                  <span className="leading-snug">Finance &amp; Recovery</span>
                </span>
                <span className="tc-chip shrink-0 bg-[var(--tc-red-soft)] border border-[var(--tc-red)]/25 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--tc-red)] tabular-nums">
                  {commandCenter?.finance?.overdue_invoices ?? 0} overdue
                </span>
              </div>
              <div className="min-w-0">
                <p
                  title={outstandingStr}
                  className="truncate text-xl font-semibold tracking-tight text-[var(--tc-ink)] tabular-nums"
                >
                  {outstandingStr}
                </p>
                <p className="mt-1 text-xs text-[var(--tc-ink-muted)] tabular-nums">
                  {commandCenter?.finance?.total_receivables ?? 0} receivable invoice(s) tracked
                </p>
              </div>
            </Link>

            {/* Shipments */}
            <Link
              href="/app/shipments"
              className="tc-card tc-card-lift min-w-0 p-5 flex h-full flex-col justify-between gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="inline-flex min-w-0 items-center gap-2.5 text-sm font-semibold text-[var(--tc-ink)]">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--tc-blue-soft)] text-[var(--tc-blue)]">
                    <Ship className="h-4 w-4" />
                  </span>
                  <span className="leading-snug">Shipments</span>
                </span>
                <span className="tc-chip shrink-0 bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/30 px-2.5 py-0.5 text-[11px] font-semibold text-[#78500D] tabular-nums">
                  {shipDelayed} delayed
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-snug text-[var(--tc-ink)] tabular-nums">
                  {shipTotal} total · {shipTransit} transit · {shipDelivered} delivered
                </p>
                <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-[var(--tc-surface-subtle)]">
                  <div
                    className="bg-[var(--tc-green)] transition-all duration-300"
                    style={{ width: `${(shipDelivered / shipDenom) * 100}%` }}
                  />
                  <div
                    className="bg-[var(--tc-blue)] transition-all duration-300"
                    style={{ width: `${(shipTransit / shipDenom) * 100}%` }}
                  />
                  <div
                    className="bg-[var(--tc-red)] transition-all duration-300"
                    style={{ width: `${(shipDelayed / shipDenom) * 100}%` }}
                  />
                </div>
              </div>
            </Link>

            {/* Risk & Approvals */}
            <Link
              href="/app/operations"
              className="tc-card tc-card-lift min-w-0 p-5 flex h-full flex-col justify-between gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <span className="inline-flex min-w-0 items-center gap-2.5 text-sm font-semibold text-[var(--tc-ink)]">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--tc-red-soft)] text-[var(--tc-red)]">
                    <ShieldAlert className="h-4 w-4" />
                  </span>
                  <span className="leading-snug">Risk &amp; Approvals</span>
                </span>
                <span className="tc-chip shrink-0 bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/30 px-2.5 py-0.5 text-[11px] font-semibold text-[#78500D] tabular-nums">
                  {commandCenter?.risk_and_actions?.pending_approvals ?? 0} pending
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-xl font-semibold tracking-tight text-[var(--tc-ink)] tabular-nums">
                  {commandCenter?.risk_and_actions?.open_risk_alerts ?? 0} alerts
                </p>
                <p className="mt-1 text-xs text-[var(--tc-ink-muted)] tabular-nums">
                  {commandCenter?.risk_and_actions?.open_operational_tasks ?? 0} operational task(s) open
                </p>
              </div>
            </Link>
          </div>

          {/* Monthly Processing Trends: Compact Calibration Banner OR Height-Constrained Calibrated Chart */}
          <SurfaceCard
            title="Monthly Processing Trends"
            subtitle={
              hasCalibratedTrends
                ? "Verified documents and flagged discrepancies over time"
                : "Monthly baseline activity & verification calibration"
            }
            action={
              <div className="flex items-center gap-2">
                {kpis?.average_processing_ms !== null &&
                  kpis?.average_processing_ms !== undefined && (
                    <span className="tc-chip border border-[var(--tc-teal)]/30 bg-[var(--tc-teal-soft)] px-2.5 py-1 font-mono text-[10px] font-semibold text-[var(--tc-teal)] tabular-nums">
                      Avg Extraction: {kpis.average_processing_ms} ms
                    </span>
                  )}
                <Link
                  href="/app/analytics"
                  className="tc-chip border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-teal)]"
                >
                  Full Analytics
                </Link>
              </div>
            }
          >
            {hasCalibratedTrends ? (
              <div className="h-[240px] min-h-[220px] max-h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthlyTrends} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                    <defs>
                      <linearGradient id="tcDocsFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0D9488" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#0D9488" stopOpacity={0.0} />
                      </linearGradient>
                      <linearGradient id="tcFindingsFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#B91C1C" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#B91C1C" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#D6D1C4" strokeOpacity={0.5} vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#6C6961" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: "#6C6961" }} allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: 14,
                        background: "#FCFBF7",
                        border: "1px solid rgba(15,29,51,0.1)",
                        boxShadow: "0 8px 24px rgba(15,29,51,0.08)",
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                    <Area
                      type="monotone"
                      dataKey="documents"
                      name="Documents Processed"
                      stroke="#0D9488"
                      strokeWidth={2.2}
                      fillOpacity={1}
                      fill="url(#tcDocsFill)"
                    />
                    <Area
                      type="monotone"
                      dataKey="findings"
                      name="Findings Flagged"
                      stroke="#B91C1C"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#tcFindingsFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-5">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--tc-ink)]">
                    <BarChart3 className="h-4 w-4 shrink-0 text-[var(--tc-teal)]" />
                    <span>
                      {latestTrend
                        ? `Current Period (${latestTrend.month}): ${latestTrend.documents} docs · ${latestTrend.findings} findings`
                        : "Collecting baseline processing history"}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--tc-ink-muted)]">
                    {kpis?.verification_accuracy_note ||
                      "Trend curves calibrate once document history spans multiple monthly cycles."}
                  </p>
                </div>
                <Link
                  href="/app/verification"
                  className={`${secondaryBtnCls} shrink-0`}
                >
                  Run Verification
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--tc-teal)]" />
                </Link>
              </div>
            )}
          </SurfaceCard>
        </div>

        {/* Right Rail: Recent Audit Activity (4 cols, no duplicate Ask MUSAFIR card) */}
        <div className="lg:col-span-4 min-w-0 flex flex-col">
          <SurfaceCard title="Recent Audit Activity" className="flex-1 h-full">
            <div className="tc-scroll-contain space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
              {(analytics?.recent_activity || []).length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--tc-ink-muted)]">No recorded events yet.</p>
              ) : (
                analytics?.recent_activity.map((act) => (
                  <div
                    key={act.id}
                    className="flex items-start justify-between gap-3 pb-2.5 border-b border-[var(--tc-border)] last:border-0 text-xs min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        title={act.action}
                        className="font-mono text-[11px] font-semibold text-[var(--tc-ink)] break-all leading-snug"
                      >
                        {act.action}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--tc-ink-muted)] capitalize">
                        {act.resource_type}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] text-[var(--tc-ink-muted)] tabular-nums shrink-0 pt-0.5">
                      {formatDate(act.created_at)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </SurfaceCard>
        </div>
      </div>

      {/* Bottom Row (3 Columns): Critical Findings | Open Corrections | Needs Review */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
        <Link
          href="/app/verification"
          className="tc-card tc-card-lift min-w-0 h-full p-5 flex flex-col justify-between gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--tc-red-soft)] text-[var(--tc-red)]">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <span className="text-xs font-semibold leading-snug text-[var(--tc-ink-muted)]">
                Critical Findings
              </span>
            </div>
            <span className="tc-chip shrink-0 bg-[var(--tc-red-soft)] border border-[var(--tc-red)]/25 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--tc-red)]">
              {criticalCount > 0 ? "Action Needed" : "Clear"}
            </span>
          </div>
          <p className="text-3xl font-semibold leading-none tracking-tight text-[var(--tc-ink)] tabular-nums">
            <CountUpNumber value={criticalCount} />
          </p>
        </Link>

        <Link
          href="/app/verification"
          className="tc-card tc-card-lift min-w-0 h-full p-5 flex flex-col justify-between gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--tc-blue-soft)] text-[var(--tc-blue)]">
                <FolderPlus className="h-4 w-4" />
              </span>
              <span className="text-xs font-semibold leading-snug text-[var(--tc-ink-muted)]">
                Open Corrections
              </span>
            </div>
            <span className="tc-chip shrink-0 bg-[var(--tc-blue-soft)] border border-[var(--tc-blue)]/25 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--tc-blue)]">
              In Queue
            </span>
          </div>
          <p className="text-3xl font-semibold leading-none tracking-tight text-[var(--tc-ink)] tabular-nums">
            <CountUpNumber value={openCorrections} />
          </p>
        </Link>

        <Link
          href="/app/documents"
          className="tc-card tc-card-lift min-w-0 h-full p-5 flex flex-col justify-between gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--tc-amber-soft)] text-[#78500D]">
                <AlertTriangle className="h-4 w-4" />
              </span>
              <span className="text-xs font-semibold leading-snug text-[var(--tc-ink-muted)]">
                Needs Review
              </span>
            </div>
            <span className="tc-chip shrink-0 bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 px-2.5 py-0.5 text-[11px] font-semibold text-[#78500D]">
              {docsReview > 0 ? "Review" : "Clear"}
            </span>
          </div>
          <p className="text-3xl font-semibold leading-none tracking-tight text-[var(--tc-ink)] tabular-nums">
            <CountUpNumber value={docsReview} />
          </p>
        </Link>
      </div>

      {/* Upgrade 10: Attention Required + Active Trade Intelligence Summary */}
      {intelFeed && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-7 min-w-0">
            <SurfaceCard
              title="Attention Required"
              subtitle="Prioritized actionable discrepancies, approaching LC cutoffs, and date calculations needing confirmation"
            >
              {(intelFeed.attention_required || []).length === 0 ? (
                <div className="py-5 text-center text-xs text-[var(--tc-ink-muted)]">
                  No urgent pre-shipment blockers flagged right now.
                </div>
              ) : (
                <div className="space-y-2 max-h-[230px] overflow-y-auto pr-1">
                  {intelFeed.attention_required.map((item: any, idx: number) => (
                    <Link
                      key={idx}
                      href={item.href}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)]/70 p-3 text-xs hover:border-[var(--tc-teal)] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase ${severityBadgeClass(item.priority)}`}>
                            {item.priority}
                          </span>
                          <span className="font-semibold text-[var(--tc-ink)] truncate">{item.title}</span>
                        </div>
                        <p className="text-[11px] text-[var(--tc-ink-muted)] mt-0.5 truncate">{item.subtitle}</p>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--tc-teal)] shrink-0" />
                    </Link>
                  ))}
                </div>
              )}
            </SurfaceCard>
          </div>
          <div className="lg:col-span-5 min-w-0">
            <SurfaceCard
              title="Trade Intelligence Snapshot"
              subtitle="Live LC reviews, pending amendments & transaction risk distribution"
            >
              <div className="grid grid-cols-3 gap-2.5 text-xs mb-3.5">
                <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)]/70 p-3">
                  <span className="text-[11px] text-[var(--tc-ink-muted)]">LCs Tracked</span>
                  <p className="mt-1 text-lg font-semibold text-[var(--tc-ink)] tabular-nums">
                    {intelFeed.counts?.lcs_under_review ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)]/70 p-3">
                  <span className="text-[11px] text-[var(--tc-ink-muted)]">Pending Amendments</span>
                  <p className="mt-1 text-lg font-semibold text-[var(--tc-ink)] tabular-nums">
                    {intelFeed.counts?.pending_amendments ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)]/70 p-3">
                  <span className="text-[11px] text-[var(--tc-ink-muted)]">Active Deadlines</span>
                  <p className="mt-1 text-lg font-semibold text-[var(--tc-ink)] tabular-nums">
                    {intelFeed.counts?.upcoming_deadlines ?? 0}
                  </p>
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[var(--tc-ink-muted)]">Risk Distribution</p>
                <div className="flex flex-wrap gap-2">
                  {(intelFeed.risk_distribution || []).map((r: any) => (
                    <span
                      key={r.level}
                      className={`px-2.5 py-1 rounded-lg border text-[10px] font-semibold tabular-nums ${severityBadgeClass(r.level)}`}
                    >
                      {r.level}: {r.count}
                    </span>
                  ))}
                </div>
              </div>
            </SurfaceCard>
          </div>
        </div>
      )}

      {/* Recent Transactions Table (Ref 1 Homies Lab Style) */}
      <SurfaceCard
        title="Recent Transactions"
        noPadding
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--tc-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter buyer, seller, ref..."
                className={`${inputCls} pl-8 w-48 sm:w-56 text-xs`}
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={`${selectCls} text-xs`}
            >
              <option value="">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="review_required">Review Required</option>
              <option value="action_required">Action Required</option>
              <option value="verified_ready">Verified Ready</option>
            </select>
          </div>
        }
      >
        {loadingTx ? (
          <SkeletonRows rows={4} />
        ) : transactions.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No matching transactions"
            description="Adjust your filter or click New Transaction above to create one."
          />
        ) : (
          <div className="tc-table-wrap">
            <table className="tc-table w-full min-w-[780px] text-left text-xs">
              <thead className="text-[var(--tc-ink-muted)] font-medium">
                <tr>
                  <th className="px-6 py-3.5">Transaction / ID</th>
                  <th className="px-4 py-3.5">Buyer &amp; Seller</th>
                  <th className="px-4 py-3.5">Corridor</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Risk</th>
                  <th className="px-4 py-3.5 text-right">Date</th>
                  <th className="px-6 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--tc-border)]">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[var(--tc-surface-subtle)]/65 transition-colors">
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--tc-teal-soft)] text-[var(--tc-teal)] font-mono text-[11px] font-semibold shrink-0">
                          {tx.seller_name?.[0]?.toUpperCase() || "T"}
                        </span>
                        <div className="min-w-0">
                          <Link
                            href={`/app/transactions/${tx.id}`}
                            title={tx.reference_code}
                            className="block truncate font-mono text-[11px] font-semibold text-[var(--tc-ink)] hover:text-[var(--tc-teal)]"
                          >
                            {tx.reference_code}
                          </Link>
                          <p title={tx.title} className="text-[11px] text-[var(--tc-ink-muted)] truncate max-w-[200px]">
                            {tx.title}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 max-w-[240px]">
                      <p title={tx.buyer_name} className="font-semibold text-[var(--tc-ink)] truncate">
                        {tx.buyer_name}
                      </p>
                      <p title={tx.seller_name} className="text-[11px] text-[var(--tc-ink-muted)] truncate">
                        from {tx.seller_name}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-[var(--tc-ink-body)] whitespace-nowrap">
                      {tx.origin_country} → {tx.destination_country}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`tc-chip inline-flex px-2.5 py-0.5 border text-[11px] font-medium capitalize ${statusBadgeClass(
                          tx.verification_status
                        )}`}
                      >
                        {tx.verification_status.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`tc-chip inline-flex px-2.5 py-0.5 border text-[10px] font-semibold uppercase ${severityBadgeClass(
                          tx.risk_level
                        )}`}
                      >
                        {tx.risk_level}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-[var(--tc-ink-muted)] whitespace-nowrap">
                      {formatDate(tx.updated_at)}
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      <Link
                        href={`/app/transactions/${tx.id}`}
                        aria-label={`Open ${tx.reference_code}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:border-[var(--tc-teal)] hover:text-[var(--tc-ink)] transition-colors"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
