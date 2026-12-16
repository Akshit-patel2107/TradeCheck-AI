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
  Search,
  ShieldAlert,
  Ship,
  Sparkles,
} from "lucide-react";
import {
  Bar,
  BarChart,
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
  AppPageHeader,
  BannerAlert,
  EmptyState,
  inputCls,
  MetricTile,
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
  const isEmpty = !loadingAnalytics && (kpis?.total_transactions ?? 0) === 0;

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Command Centre"
        title="Trade Verification & Risk Overview"
        description={
          <>
            Live workspace metrics for <strong className="font-semibold text-slate-900">{activeOrg?.name}</strong>. All figures reflect verified backend records.
          </>
        }
        actions={
          canWrite && (
            <>
              <button
                type="button"
                onClick={handleLoadDemo}
                disabled={seedingDemo}
                className={secondaryBtnCls}
              >
                {seedingDemo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-teal-600" />
                )}
                Load Synthetic Demo Workspace
              </button>
              <Link href="/app/transactions?new=1" className={accentBtnCls}>
                <FolderPlus className="w-3.5 h-3.5" />
                New Transaction
              </Link>
            </>
          )
        }
      />

      {(actionError || analyticsError || txError) && (
        <BannerAlert tone="error">
          {actionError ||
            (analyticsErrObj instanceof Error ? analyticsErrObj.message : "Failed to load dashboard data from backend.")}
        </BannerAlert>
      )}

      {/* Executive Workspace Pulse Strip */}
      {commandCenter && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Link
            href="/app/finance"
            className="group rounded-xl border border-slate-200/85 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-[1px] hover:border-slate-300 hover:shadow-md"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Coins className="w-3.5 h-3.5" />
                </span>
                Finance &amp; Recovery
              </span>
              <span className="font-mono text-[11px] font-semibold text-red-600 tabular-nums">
                {commandCenter.finance.overdue_invoices} overdue
              </span>
            </div>
            <p className="mt-3 text-xs text-slate-600 font-mono tabular-nums truncate">
              {commandCenter.finance.total_receivables} receivables ·{" "}
              {Object.keys(commandCenter.finance.outstanding_by_currency || {}).length > 0
                ? Object.entries(commandCenter.finance.outstanding_by_currency)
                    .map(([c, v]) => `${c} ${Number(v).toLocaleString()}`)
                    .join(" · ")
                : "0 open"}
            </p>
          </Link>

          <Link
            href="/app/shipments"
            className="group rounded-xl border border-slate-200/85 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-[1px] hover:border-slate-300 hover:shadow-md"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                  <Ship className="w-3.5 h-3.5" />
                </span>
                Shipments
              </span>
              <span className="font-mono text-[11px] font-semibold text-amber-700 tabular-nums">
                {commandCenter.shipments.delayed} delayed
              </span>
            </div>
            <p className="mt-3 text-xs text-slate-600 font-mono tabular-nums">
              {commandCenter.shipments.total_shipments} total · {commandCenter.shipments.in_transit} transit ·{" "}
              {commandCenter.shipments.delivered} delivered
            </p>
          </Link>

          <Link
            href="/app/operations"
            className="group rounded-xl border border-slate-200/85 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-[1px] hover:border-slate-300 hover:shadow-md"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-red-50 text-red-600">
                  <ShieldAlert className="w-3.5 h-3.5" />
                </span>
                Risk &amp; Approvals
              </span>
              <span className="font-mono text-[11px] font-semibold text-slate-900 tabular-nums">
                {commandCenter.risk_and_actions.pending_approvals} pending
              </span>
            </div>
            <p className="mt-3 text-xs text-slate-600 font-mono tabular-nums">
              {commandCenter.risk_and_actions.open_risk_alerts} alerts ·{" "}
              {commandCenter.risk_and_actions.open_operational_tasks} ops tasks
            </p>
          </Link>

          <Link
            href="/app/musafir"
            className="group rounded-xl bg-[#0A1A3A] hover:bg-[#102652] text-white p-4 shadow-sm transition-all hover:-translate-y-[1px] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-teal-500/20 border border-teal-400/30 text-teal-300 flex items-center justify-center shrink-0">
                <Mic className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold flex items-center gap-1.5">Ask MUSAFIR AI</p>
                <p className="text-[11px] text-slate-300 mt-0.5 truncate">
                  Shipments, invoices &amp; EXIM in EN/HI/GU
                </p>
              </div>
            </div>
            <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-white shrink-0 transition-colors" />
          </Link>
        </div>
      )}

      {/* Onboarding Empty State vs Live KPIs & Analytics */}
      {isEmpty ? (
        <SurfaceCard className="p-2">
          <div className="max-w-2xl p-4 sm:p-6">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-teal-800">
              Workspace Ready
            </span>
            <h2 className="mt-3 text-xl font-semibold tracking-tight text-slate-900">
              Start your first international trade verification
            </h2>
            <p className="mt-2 text-[13px] text-slate-600 leading-relaxed">
              Your organisation currently has 0 recorded transactions. Create a trade transaction and upload your Commercial Invoice, Packing List, Bill of Lading, or Letter of Credit—or launch the labelled Synthetic India to Germany Demo to inspect PDF extraction and discrepancy detection.
            </p>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Link href="/app/transactions?new=1" className="inline-flex items-center gap-2 rounded-lg bg-[#0A1A3A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#132B59]">
                Create First Transaction
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={handleLoadDemo}
                disabled={seedingDemo}
                className={accentBtnCls}
              >
                {seedingDemo ? "Generating Sample PDFs..." : "Explore Synthetic India → Germany Demo"}
              </button>
            </div>
          </div>
        </SurfaceCard>
      ) : (
        <>
          {/* Precision Tabular KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
            <MetricTile
              label="Total Transactions"
              value={kpis?.total_transactions ?? 0}
              icon={Activity}
              href="/app/transactions"
            />
            <MetricTile
              label="Docs Processed"
              value={kpis?.documents_processed ?? 0}
              icon={FileText}
              tone="teal"
              href="/app/documents"
            />
            <MetricTile
              label="Verifications Done"
              value={kpis?.verification_completed ?? 0}
              icon={CheckCircle2}
              tone="emerald"
              href="/app/verification"
            />
            <MetricTile
              label="Needs Review"
              value={kpis?.documents_requiring_review ?? 0}
              icon={AlertTriangle}
              tone="amber"
              href="/app/documents"
            />
            <MetricTile
              label="Critical Findings"
              value={kpis?.critical_discrepancies ?? 0}
              icon={ShieldAlert}
              tone="crimson"
              href="/app/verification"
            />
            <MetricTile
              label="Open Corrections"
              value={kpis?.open_correction_tasks ?? 0}
              icon={FolderPlus}
              href="/app/verification"
            />
          </div>

          {/* Trends & Audit Stream */}
          <div className="grid lg:grid-cols-12 gap-5">
            <SurfaceCard
              className="lg:col-span-8"
              title="Monthly Processing & Findings"
              subtitle={kpis?.verification_accuracy_note}
              action={
                kpis?.average_processing_ms !== null &&
                kpis?.average_processing_ms !== undefined && (
                  <span className="rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 font-mono text-[11px] font-medium text-teal-800">
                    Avg Extraction: {kpis.average_processing_ms} ms
                  </span>
                )
              }
            >
              <div className="h-60">
                {analytics?.monthly_trends && analytics.monthly_trends.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.monthly_trends} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748B" }} allowDecimals={false} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 10,
                          border: "1px solid #E2E8F0",
                          boxShadow: "0 8px 20px -4px rgba(15,23,42,0.08)",
                          fontSize: 12,
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                      <Bar dataKey="documents" name="Documents Processed" fill="#0D9488" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="findings" name="Discrepancies Flagged" fill="#DC2626" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    No monthly trend records recorded yet.
                  </div>
                )}
              </div>
            </SurfaceCard>

            <SurfaceCard title="Recent Audit Activity" subtitle="Immutable workspace trail" className="lg:col-span-4">
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {(analytics?.recent_activity || []).length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-500">No recorded events yet.</p>
                ) : (
                  analytics?.recent_activity.map((act) => (
                    <div
                      key={act.id}
                      className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100 last:border-0 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-[11px] font-semibold text-slate-900 truncate">{act.action}</p>
                        <p className="text-[11px] text-slate-500 capitalize mt-0.5">{act.resource_type}</p>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {formatDate(act.created_at)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </SurfaceCard>
          </div>
        </>
      )}

      {/* Recent Transactions Ledger */}
      <SurfaceCard
        title="Recent Trade Transactions"
        subtitle="Click any reference to inspect extracted fields, LC rules, and audit reports"
        noPadding
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter buyer, seller, ref..."
                className={`${inputCls} pl-8 py-1.5 w-48 sm:w-56`}
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={`${selectCls} py-1.5 text-xs`}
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
            description="Adjust your search filter or create a new trade workspace to begin verification."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/90 text-slate-500 font-medium border-b border-slate-200/80">
                <tr>
                  <th className="px-5 py-3">Reference</th>
                  <th className="px-4 py-3">Seller → Buyer</th>
                  <th className="px-4 py-3">Corridor</th>
                  <th className="px-4 py-3 text-right">Docs</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Risk</th>
                  <th className="px-5 py-3 text-right">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      <Link href={`/app/transactions/${tx.id}`} className="hover:text-teal-700 hover:underline">
                        {tx.reference_code}
                      </Link>
                      {tx.is_demo && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-sans font-semibold">
                          DEMO
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-900">{tx.seller_name}</p>
                      <p className="text-[11px] text-slate-500">→ {tx.buyer_name}</p>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                      {tx.origin_country} → {tx.destination_country}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                      {tx.document_count}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-medium capitalize ${statusBadgeClass(
                          tx.verification_status
                        )}`}
                      >
                        {tx.verification_status.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${severityBadgeClass(
                          tx.risk_level
                        )}`}
                      >
                        {tx.risk_level}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {formatDate(tx.updated_at)}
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
