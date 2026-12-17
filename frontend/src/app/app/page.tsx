"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Coins,
  FileText,
  FolderPlus,
  Loader2,
  Mic,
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

  return (
    <div className="space-y-6">
      {/* Screen 1 Header */}
      <div className="flex flex-col gap-4 pb-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--tc-teal)]">
            COMMAND CENTRE
          </p>
          <h1 className="mt-1 text-2xl font-light leading-tight tracking-[-0.025em] text-[var(--tc-ink)] sm:text-[32px]">
            Trade Verification &amp; Risk Overview
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--tc-ink-muted)] truncate" title={activeOrg?.name || ""}>
            Live database metrics for <strong className="font-semibold text-[var(--tc-ink)]">{activeOrg?.name}</strong>.
          </p>
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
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

      {/* Hero Row: Ref 2 Gradient Hero Card + Side Highlight Gauge Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Hero Card (8 cols) */}
        <div
          className="lg:col-span-8 relative flex flex-col justify-between overflow-hidden rounded-[20px] p-6 pb-16 sm:p-7 sm:pb-14 text-white shadow-[0_14px_34px_-10px_rgba(15,29,51,0.34)]"
          style={{
            background: "linear-gradient(125deg, #0F1D33 0%, #14233C 56%, #0D9488 100%)",
          }}
        >
          <div className="relative z-10 flex flex-col justify-between h-full gap-6 sm:flex-row sm:items-center">
            <div className="min-w-0 space-y-5">
              <div>
                <p className="text-xs font-medium text-white/85">Total Transactions</p>
                <div className="mt-1 text-[44px] sm:text-[56px] font-semibold leading-none tracking-[-0.03em] tabular-nums">
                  <CountUpNumber value={totalTx} />
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <div className="flex items-center gap-3 rounded-[14px] bg-white/12 backdrop-blur-sm border border-white/15 px-4 py-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 text-[var(--tc-teal-bright)]">
                    <FileText className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] text-white/80 whitespace-nowrap">Docs Processed</p>
                    <p className="text-sm font-semibold tabular-nums">
                      <CountUpNumber value={docsProcessed} />
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-[14px] bg-white/12 backdrop-blur-sm border border-white/15 px-4 py-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 text-[var(--tc-teal-bright)]">
                    <CheckCircle2 className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] text-white/80 whitespace-nowrap">Verifications Done</p>
                    <p className="text-sm font-semibold tabular-nums">
                      <CountUpNumber value={verificationsDone} />
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Abstract Trade-Route Vector Graphic */}
            <div className="hidden sm:flex shrink-0 items-center justify-center pr-2 pb-4" aria-hidden="true">
              <svg width="200" height="122" viewBox="0 0 210 130" fill="none" className="opacity-90">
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

          {/* Notched Corner CTA Button */}
          <Link
            href="/app/transactions"
            className="tc-btn absolute bottom-0 right-0 z-20 inline-flex min-h-[42px] items-center gap-2 rounded-none rounded-tl-[18px] rounded-br-[20px] bg-[var(--tc-navy-deep)]/90 hover:bg-[var(--tc-navy-deep)] px-5 py-2.5 text-xs font-semibold text-white border-t border-l border-white/15 transition-colors"
          >
            View all transactions
            <ArrowRight className="h-4 w-4 text-[var(--tc-teal-bright)]" />
          </Link>
        </div>

        {/* Side Highlight Card with Semicircular Gauge (4 cols) */}
        <div
          className="lg:col-span-4 rounded-[20px] border border-[var(--tc-cream-strong)] p-6 flex h-full flex-col justify-between gap-4 shadow-[0_8px_24px_rgba(15,29,51,0.05)]"
          style={{
            background: "linear-gradient(155deg, #FCFBF7 0%, #FBF3DF 60%, #F5E7C4 100%)",
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--tc-ink-muted)]">Verification Score</p>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                <span className="text-[38px] sm:text-[40px] font-semibold leading-none tracking-tight text-[var(--tc-ink)] tabular-nums">
                  <CountUpNumber value={readinessScore} suffix="%" />
                </span>
                <span className="tc-chip bg-[#FCFBF7]/85 border border-[var(--tc-amber)]/35 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#78500D] tabular-nums">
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
            href="/app/musafir"
            className="flex min-h-[44px] items-center justify-between gap-3 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface)] px-4 py-2.5 shadow-sm hover:border-[var(--tc-teal)] transition-colors"
          >
            <span className="min-w-0 truncate text-xs font-medium text-[var(--tc-ink-body)]">
              Explain findings with <strong className="text-[var(--tc-ink)]">MUSAFIR AI</strong>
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

      {/* Ref 1 KPI Row: 4 Inline Stats with crisp hairline dividers */}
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
              className="group flex flex-col justify-between bg-[var(--tc-surface)] p-5 hover:bg-[var(--tc-surface-subtle)] transition-colors"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--tc-ink-muted)] min-w-0">
                <Icon className="h-4 w-4 shrink-0 text-[var(--tc-teal)]" />
                <span className="truncate" title={stat.label}>{stat.label}</span>
              </div>
              <div className="mt-3 text-[34px] sm:text-[40px] font-semibold leading-none tracking-tight text-[var(--tc-ink)] tabular-nums">
                <CountUpNumber value={stat.value} />
              </div>
            </Link>
          );
        })}
      </div>

      {/* Bento Grid: 3-Column Desktop Layout (Finance, Shipments, Risk & Approvals + Trends & MUSAFIR) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
        {/* Finance & Recovery */}
        <Link href="/app/finance" className="tc-card tc-card-lift p-6 flex h-full flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="inline-flex min-w-0 items-center gap-2.5 text-sm font-semibold text-[var(--tc-ink)]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--tc-teal-soft)] text-[var(--tc-teal)]">
                <Coins className="h-4 w-4" />
              </span>
              <span className="truncate">Finance &amp; Recovery</span>
            </span>
            <span className="tc-chip bg-[var(--tc-red-soft)] border border-[var(--tc-red)]/25 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--tc-red)] tabular-nums">
              {commandCenter?.finance?.overdue_invoices ?? 0} overdue
            </span>
          </div>
          <div className="min-w-0">
            <p
              title={outstandingStr}
              className="truncate text-xl sm:text-2xl font-semibold tracking-tight text-[var(--tc-ink)] tabular-nums"
            >
              {outstandingStr}
            </p>
            <p className="mt-1 truncate text-xs text-[var(--tc-ink-muted)] tabular-nums">
              {commandCenter?.finance?.total_receivables ?? 0} receivable invoice(s) tracked
            </p>
          </div>
        </Link>

        {/* Shipments */}
        <Link href="/app/shipments" className="tc-card tc-card-lift p-6 flex h-full flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="inline-flex min-w-0 items-center gap-2.5 text-sm font-semibold text-[var(--tc-ink)]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--tc-blue-soft)] text-[var(--tc-blue)]">
                <Ship className="h-4 w-4" />
              </span>
              <span className="truncate">Shipments</span>
            </span>
            <span className="tc-chip bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/30 px-2.5 py-0.5 text-[11px] font-semibold text-[#78500D] tabular-nums">
              {shipDelayed} delayed
            </span>
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[var(--tc-ink)] tabular-nums">
              {shipTotal} total · {shipTransit} in transit · {shipDelivered} delivered
            </p>
            {/* Mini Status Progress Bar */}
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
          className="tc-card tc-card-lift md:col-span-2 lg:col-span-1 p-6 flex h-full flex-col justify-between gap-4"
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="inline-flex min-w-0 items-center gap-2.5 text-sm font-semibold text-[var(--tc-ink)]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--tc-red-soft)] text-[var(--tc-red)]">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <span className="truncate">Risk &amp; Approvals</span>
            </span>
            <span className="tc-chip bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/30 px-2.5 py-0.5 text-[11px] font-semibold text-[#78500D] tabular-nums">
              {commandCenter?.risk_and_actions?.pending_approvals ?? 0} pending
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-2xl font-semibold tracking-tight text-[var(--tc-ink)] tabular-nums">
              {commandCenter?.risk_and_actions?.open_risk_alerts ?? 0} alerts
            </p>
            <p className="mt-1 truncate text-xs text-[var(--tc-ink-muted)] tabular-nums">
              {commandCenter?.risk_and_actions?.open_operational_tasks ?? 0} operational task(s) open
            </p>
          </div>
        </Link>

        {/* Trends Chart (2 cols) */}
        <SurfaceCard
          className="md:col-span-2"
          title="Monthly Processing Trends"
          subtitle={kpis?.verification_accuracy_note}
          action={
            kpis?.average_processing_ms !== null &&
            kpis?.average_processing_ms !== undefined && (
              <span className="tc-chip border border-[var(--tc-teal)]/30 bg-[var(--tc-teal-soft)] px-2.5 py-1 font-mono text-[10px] font-semibold text-[var(--tc-teal)]">
                Avg Extraction: {kpis.average_processing_ms} ms
              </span>
            )
          }
        >
          <div className="h-56">
            {analytics?.monthly_trends && analytics.monthly_trends.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analytics.monthly_trends} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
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
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-[var(--tc-ink-muted)]">
                No monthly trend records yet.
              </div>
            )}
          </div>
        </SurfaceCard>

        {/* Right Column: Ask MUSAFIR AI Dark Card + Recent Audit Activity */}
        <div className="md:col-span-2 lg:col-span-1 flex flex-col gap-5">
          <Link
            href="/app/musafir"
            className="tc-card tc-card-lift p-6 text-white flex items-center justify-between gap-4 border border-white/10"
            style={{ background: "linear-gradient(135deg, #0F1D33 0%, #14233C 100%)" }}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--tc-teal)] text-white shrink-0">
                <Mic className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">Ask MUSAFIR AI</p>
                <p className="truncate text-xs text-white/80 mt-0.5">
                  Voice &amp; trade intelligence in EN / HI / GU
                </p>
              </div>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white shrink-0">
              <ArrowUpRight className="h-4 w-4" />
            </span>
          </Link>

          <SurfaceCard title="Recent Audit Activity" className="flex-1">
            <div className="tc-scroll-contain space-y-2.5 max-h-40 overflow-y-auto pr-1">
              {(analytics?.recent_activity || []).length === 0 ? (
                <p className="py-4 text-center text-xs text-[var(--tc-ink-muted)]">No recorded events yet.</p>
              ) : (
                analytics?.recent_activity.map((act) => (
                  <div
                    key={act.id}
                    className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--tc-border)] last:border-0 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p title={act.action} className="font-mono text-[11px] font-semibold text-[var(--tc-ink)] truncate">
                        {act.action}
                      </p>
                      <p className="text-[11px] text-[var(--tc-ink-muted)] capitalize truncate">{act.resource_type}</p>
                    </div>
                    <span className="font-mono text-[10px] text-[var(--tc-ink-muted)] tabular-nums shrink-0">
                      {formatDate(act.created_at)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </SurfaceCard>
        </div>
      </div>

      {/* Bottom Row (Ref 2, 3 Columns): Critical Findings | Open Corrections | Needs Review */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
        <Link href="/app/verification" className="tc-card tc-card-lift h-full p-5 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--tc-red-soft)] text-[var(--tc-red)]">
              <ShieldAlert className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-[var(--tc-ink-muted)]" title="Critical Findings">
                Critical Findings
              </p>
              <p className="mt-0.5 text-2xl font-semibold text-[var(--tc-ink)] tabular-nums">
                <CountUpNumber value={criticalCount} />
              </p>
            </div>
          </div>
          <span className="tc-chip bg-[var(--tc-red-soft)] border border-[var(--tc-red)]/25 px-2.5 py-1 text-[11px] font-semibold text-[var(--tc-red)]">
            {criticalCount > 0 ? "Action Needed" : "Clear"}
          </span>
        </Link>

        <Link href="/app/verification" className="tc-card tc-card-lift h-full p-5 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--tc-blue-soft)] text-[var(--tc-blue)]">
              <FolderPlus className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-[var(--tc-ink-muted)]" title="Open Corrections">
                Open Corrections
              </p>
              <p className="mt-0.5 text-2xl font-semibold text-[var(--tc-ink)] tabular-nums">
                <CountUpNumber value={openCorrections} />
              </p>
            </div>
          </div>
          <span className="tc-chip bg-[var(--tc-blue-soft)] border border-[var(--tc-blue)]/25 px-2.5 py-1 text-[11px] font-semibold text-[var(--tc-blue)]">
            In Queue
          </span>
        </Link>

        <Link href="/app/documents" className="tc-card tc-card-lift h-full p-5 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--tc-amber-soft)] text-[#78500D]">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-[var(--tc-ink-muted)]" title="Needs Review">
                Needs Review
              </p>
              <p className="mt-0.5 text-2xl font-semibold text-[var(--tc-ink)] tabular-nums">
                <CountUpNumber value={docsReview} />
              </p>
            </div>
          </div>
          <span className="tc-chip bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 px-2.5 py-1 text-[11px] font-semibold text-[#78500D]">
            {docsReview > 0 ? "Review" : "Clear"}
          </span>
        </Link>
      </div>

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
