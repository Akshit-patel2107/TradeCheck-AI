"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, CheckCircle2, Clock, Download, FileText, FolderKanban } from "lucide-react";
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
import { API_BASE, apiFetch, refreshAccessToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  AppPageHeader,
  BannerAlert,
  EmptyState,
  MetricTile,
  primaryBtnCls,
  secondaryBtnCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

export default function AnalyticsPage() {
  const { activeOrg } = useAuth();
  const [exportError, setExportError] = useState<string | null>(null);

  const { data, isLoading, isError, error } = useQuery<any>({
    queryKey: ["analytics-bi", activeOrg?.id],
    queryFn: () => apiFetch("/analytics/overview"),
    enabled: Boolean(activeOrg),
  });

  const downloadExport = async (type: "csv" | "pdf") => {
    setExportError(null);
    const requestExport = async (overrideToken?: string | null) => {
      const token = overrideToken ?? localStorage.getItem("tc_access_token");
      const orgId = localStorage.getItem("tc_org_id");
      return fetch(`${API_BASE}/analytics/export.${type}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(orgId ? { "X-Organisation-Id": orgId } : {}),
        },
      });
    };
    let res = await requestExport();
    if (res.status === 401) {
      const next = await refreshAccessToken();
      if (next) res = await requestExport(next);
    }
    if (!res.ok) {
      setExportError(`Export failed (${res.status}).`);
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tradecheck_analytics.${type}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const kpis = data?.kpis;

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Business Intelligence"
        title="Analytics & Verification Telemetry"
        description="All metrics derived exclusively from actual processed transactions and extraction jobs."
        actions={
          <>
            <button type="button" onClick={() => void downloadExport("csv")} className={secondaryBtnCls}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button type="button" onClick={() => void downloadExport("pdf")} className={primaryBtnCls}>
              <Download className="w-3.5 h-3.5" />
              Export PDF
            </button>
          </>
        }
      />

      {(isError || exportError) && (
        <BannerAlert tone="error">
          {exportError || (error instanceof Error ? error.message : "Failed to load analytics.")}
        </BannerAlert>
      )}

      {isLoading ? (
        <SurfaceCard noPadding>
          <SkeletonRows rows={4} />
        </SurfaceCard>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile label="Documents Processed" value={kpis?.documents_processed ?? 0} icon={FileText} tone="teal" />
            <MetricTile
              label="Avg Processing Latency"
              value={kpis?.average_processing_ms ? `${kpis.average_processing_ms} ms` : "—"}
              icon={Clock}
            />
            <MetricTile
              label="Completion Rate"
              value={
                kpis?.transaction_completion_rate_pct !== null && kpis?.transaction_completion_rate_pct !== undefined
                  ? `${kpis.transaction_completion_rate_pct}%`
                  : "—"
              }
              icon={CheckCircle2}
              tone="emerald"
            />
            <MetricTile
              label="Open Correction Tasks"
              value={kpis?.open_correction_tasks ?? 0}
              icon={FolderKanban}
              tone="amber"
            />
          </div>

          <div className="grid lg:grid-cols-2 gap-5">
            <SurfaceCard title="Most Common Discrepancy Categories" subtitle="Grouped across all verification runs">
              <div className="h-64">
                {data?.discrepancy_categories?.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.discrepancy_categories} layout="vertical" margin={{ left: 8, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="category" width={155} tick={{ fontSize: 11, fill: "#334155" }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 10,
                          border: "1px solid #E2E8F0",
                          boxShadow: "0 8px 20px -4px rgba(15,23,42,0.08)",
                          fontSize: 12,
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="count" name="Findings Count" fill="#DC2626" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState
                    icon={BarChart3}
                    title="No discrepancies recorded"
                    description="Run cross-document verification on a transaction to see discrepancy breakdowns."
                  />
                )}
              </div>
            </SurfaceCard>

            <SurfaceCard title="Document Categories Processed" subtitle="Classification mix across uploaded PDFs and scans">
              <div className="h-64">
                {data?.document_categories?.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.document_categories} margin={{ bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="category"
                        tick={{ fontSize: 10, fill: "#475569" }}
                        angle={-20}
                        textAnchor="end"
                        height={58}
                        interval={0}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 10,
                          border: "1px solid #E2E8F0",
                          boxShadow: "0 8px 20px -4px rgba(15,23,42,0.08)",
                          fontSize: 12,
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="count" name="Documents" fill="#0D9488" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState
                    icon={FileText}
                    title="No documents processed"
                    description="Upload documents in any workspace to populate classification metrics."
                  />
                )}
              </div>
            </SurfaceCard>
          </div>

          <SurfaceCard title="Team Workload Distribution" subtitle="Assigned transactions per reviewer">
            {(data?.team_workload || []).length === 0 ? (
              <p className="text-xs text-slate-500">No assigned transactions yet.</p>
            ) : (
              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                {data.team_workload.map((w: any) => (
                  <div
                    key={w.assignee}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between"
                  >
                    <span className="font-semibold text-slate-900">{w.assignee}</span>
                    <span className="font-mono font-semibold text-teal-700 tabular-nums">{w.transactions} tx</span>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </>
      )}
    </div>
  );
}
