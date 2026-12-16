"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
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
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, severityBadgeClass, statusBadgeClass } from "@/lib/utils";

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
      {/* Contextual Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#14283D]">Trade Verification Overview</h1>
          <p className="text-xs text-[#738091] mt-1">
            Live database metrics for <strong>{activeOrg?.name}</strong>. Zero simulated numbers.
          </p>
        </div>
        {canWrite && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleLoadDemo}
              disabled={seedingDemo}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#DCE4E9] bg-white hover:bg-[#F5F7F8] text-xs font-semibold text-[#14283D] disabled:opacity-60"
            >
              {seedingDemo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#168C85]" />}
              Load Synthetic Demo Workspace
            </button>
            <Link
              href="/app/transactions?new=1"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#168C85] hover:bg-[#106F69] text-white text-xs font-semibold"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              New Transaction
            </Link>
          </div>
        )}
      </div>

      {(actionError || analyticsError || txError) && (
        <div className="p-3.5 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55] font-medium">
          {actionError || (analyticsErrObj instanceof Error ? analyticsErrObj.message : "Failed to load dashboard data from backend.")}
        </div>
      )}

      {/* Connected Operating System Pulse Strip (Derived from Real DB Tables) */}
      {commandCenter && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Link href="/app/finance" className="bg-white border border-[#E2E8ED] hover:border-[#168C85] rounded-xl p-4 shadow-card transition-colors">
            <div className="flex items-center justify-between text-xs font-bold text-[#14283D]">
              <span className="flex items-center gap-1.5"><Coins className="w-4 h-4 text-[#168C85]" /> Finance &amp; Recovery</span>
              <span className="font-mono text-[11px] text-[#C84F55]">{commandCenter.finance.overdue_invoices} overdue</span>
            </div>
            <p className="mt-2 text-xs text-[#738091]">
              {commandCenter.finance.total_receivables} receivable(s) · Outstanding:{" "}
              {Object.keys(commandCenter.finance.outstanding_by_currency || {}).length > 0
                ? Object.entries(commandCenter.finance.outstanding_by_currency).map(([c, v]) => `${c} ${Number(v).toLocaleString()}`).join(", ")
                : "0"}
            </p>
          </Link>

          <Link href="/app/shipments" className="bg-white border border-[#E2E8ED] hover:border-[#168C85] rounded-xl p-4 shadow-card transition-colors">
            <div className="flex items-center justify-between text-xs font-bold text-[#14283D]">
              <span className="flex items-center gap-1.5"><Ship className="w-4 h-4 text-[#168C85]" /> Shipments</span>
              <span className="font-mono text-[11px] text-[#D69B36]">{commandCenter.shipments.delayed} delayed</span>
            </div>
            <p className="mt-2 text-xs text-[#738091]">
              {commandCenter.shipments.total_shipments} total · {commandCenter.shipments.in_transit} in transit · {commandCenter.shipments.delivered} delivered
            </p>
          </Link>

          <Link href="/app/operations" className="bg-white border border-[#E2E8ED] hover:border-[#168C85] rounded-xl p-4 shadow-card transition-colors">
            <div className="flex items-center justify-between text-xs font-bold text-[#14283D]">
              <span className="flex items-center gap-1.5"><ShieldAlert className="w-4 h-4 text-[#C84F55]" /> Risk &amp; Approvals</span>
              <span className="font-mono text-[11px] text-[#14283D]">{commandCenter.risk_and_actions.pending_approvals} approvals</span>
            </div>
            <p className="mt-2 text-xs text-[#738091]">
              {commandCenter.risk_and_actions.open_risk_alerts} open risk alerts · {commandCenter.risk_and_actions.open_operational_tasks} ops tasks
            </p>
          </Link>

          <Link href="/app/musafir" className="bg-[#090909] text-white rounded-xl p-4 shadow-card flex items-center gap-3 hover:bg-[#123B58] transition-colors">
            <div className="w-10 h-10 rounded-full bg-[#1769AA] text-white flex items-center justify-center shrink-0">
              <Mic className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold flex items-center gap-1.5"><Mic className="w-3.5 h-3.5 text-[#3B82F6]" /> Ask MUSAFIR AI</p>
              <p className="text-[11px] text-[#AAB5BE] mt-0.5">Query shipments, invoices, profit &amp; tasks in EN/HI/GU</p>
            </div>
          </Link>
        </div>
      )}

      {/* Empty State Onboarding */}
      {isEmpty ? (
        <div className="bg-white border border-[#DCE4E9] rounded-2xl p-8 sm:p-10 shadow-card">
          <div className="max-w-2xl">
            <span className="inline-block px-2.5 py-1 rounded text-[11px] font-bold uppercase tracking-wider bg-[#E8F4F0] text-[#168C85]">
              Workspace Ready
            </span>
            <h2 className="mt-3 text-xl font-extrabold text-[#14283D]">
              Start your first international trade verification
            </h2>
            <p className="mt-2 text-sm text-[#738091] leading-relaxed">
              Your organisation has 0 recorded transactions. Create a trade transaction and upload your Commercial Invoice, Packing List, Bill of Lading, or Letter of Credit—or launch our clearly labelled Synthetic India→Germany Demo to see real PDF extraction and discrepancy detection in action.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/app/transactions?new=1"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#14283D] text-white text-xs font-bold uppercase"
              >
                Create First Transaction
                <ArrowRight className="w-4 h-4" />
              </Link>
              <button
                type="button"
                onClick={handleLoadDemo}
                disabled={seedingDemo}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#168C85] text-white text-xs font-bold uppercase disabled:opacity-60"
              >
                {seedingDemo ? "Generating Sample PDFs..." : "Explore Synthetic India→Germany Demo"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            {[
              { label: "Total Transactions", value: kpis?.total_transactions ?? 0, icon: Activity, tone: "text-[#14283D]" },
              { label: "Documents Processed", value: kpis?.documents_processed ?? 0, icon: FileText, tone: "text-[#168C85]" },
              { label: "Verifications Done", value: kpis?.verification_completed ?? 0, icon: CheckCircle2, tone: "text-[#31876B]" },
              { label: "Docs Needing Review", value: kpis?.documents_requiring_review ?? 0, icon: AlertTriangle, tone: "text-[#D69B36]" },
              { label: "Critical Findings", value: kpis?.critical_discrepancies ?? 0, icon: ShieldAlert, tone: "text-[#C84F55]" },
              { label: "Open Corrections", value: kpis?.open_correction_tasks ?? 0, icon: FolderPlus, tone: "text-[#203B56]" },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.label} className="bg-white border border-[#E2E8ED] rounded-xl p-4 shadow-card">
                  <div className="flex items-center justify-between text-[#738091]">
                    <span className="text-[11px] font-semibold">{card.label}</span>
                    <Icon className={`w-4 h-4 ${card.tone}`} />
                  </div>
                  <p className={`mt-2 text-2xl font-extrabold font-mono ${card.tone}`}>{card.value}</p>
                </div>
              );
            })}
          </div>

          {/* Trends & Recent Activity */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-bold text-[#14283D]">Monthly Processing Trends</h2>
                  <p className="text-[11px] text-[#738091]">{kpis?.verification_accuracy_note}</p>
                </div>
                {kpis?.average_processing_ms !== null && kpis?.average_processing_ms !== undefined && (
                  <span className="text-xs font-mono text-[#168C85] bg-[#E8F4F0] px-2.5 py-1 rounded">
                    Avg Extraction: {kpis.average_processing_ms} ms
                  </span>
                )}
              </div>
              <div className="h-56">
                {analytics?.monthly_trends && analytics.monthly_trends.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.monthly_trends}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8ED" />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#738091" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#738091" }} allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="documents" name="Documents" fill="#168C85" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="findings" name="Findings" fill="#C84F55" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-[#738091]">
                    No monthly trend records yet.
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card">
              <h2 className="text-sm font-bold text-[#14283D] mb-3">Recent Audit Activity</h2>
              <div className="space-y-2.5 max-h-56 overflow-y-auto">
                {(analytics?.recent_activity || []).length === 0 ? (
                  <p className="text-xs text-[#738091]">No recorded events yet.</p>
                ) : (
                  analytics?.recent_activity.map((act) => (
                    <div key={act.id} className="text-xs pb-2 border-b border-[#E2E8ED] last:border-0">
                      <p className="font-semibold text-[#14283D]">{act.action}</p>
                      <p className="text-[11px] text-[#738091]">
                        {act.resource_type} · {formatDate(act.created_at)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Recent Transactions Table */}
      <div className="bg-white border border-[#E2E8ED] rounded-xl shadow-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#14283D]">Recent Trade Transactions</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#738091] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter buyer, seller, ref..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-[#E2E8ED] text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-[#E2E8ED] text-xs bg-white"
            >
              <option value="">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="review_required">Review Required</option>
              <option value="action_required">Action Required</option>
              <option value="verified_ready">Verified Ready</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F7F8] text-[#738091] font-semibold border-b border-[#E2E8ED]">
              <tr>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Seller → Buyer</th>
                <th className="px-4 py-3">Corridor</th>
                <th className="px-4 py-3">Docs</th>
                <th className="px-4 py-3">Verification</th>
                <th className="px-4 py-3">Risk</th>
                <th className="px-4 py-3">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8ED]">
              {loadingTx ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#738091]">
                    Loading transactions...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#738091]">
                    No matching transactions found.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#F5F7F8]/70">
                    <td className="px-4 py-3 font-mono font-bold text-[#14283D]">
                      <Link href={`/app/transactions/${tx.id}`} className="hover:text-[#168C85]">
                        {tx.reference_code}
                      </Link>
                      {tx.is_demo && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-[#D69B36]/15 text-[#9C6812] text-[10px] font-sans">
                          DEMO
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#233244]">{tx.seller_name}</p>
                      <p className="text-[11px] text-[#738091]">→ {tx.buyer_name}</p>
                    </td>
                    <td className="px-4 py-3 text-[#233244]">
                      {tx.origin_country} → {tx.destination_country}
                    </td>
                    <td className="px-4 py-3 font-mono">{tx.document_count}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${statusBadgeClass(tx.verification_status)}`}>
                        {tx.verification_status.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-bold ${severityBadgeClass(tx.risk_level)}`}>
                        {tx.risk_level}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#738091]">{formatDate(tx.updated_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
