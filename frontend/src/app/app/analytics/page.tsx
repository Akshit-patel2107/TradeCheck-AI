"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { API_BASE, apiFetch, refreshAccessToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";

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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#14283D]">Analytics &amp; Business Intelligence</h1>
          <p className="text-xs text-[#738091] mt-1">
            All metrics derived exclusively from actual processed transactions and extraction jobs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void downloadExport("csv")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8ED] bg-white hover:bg-[#F5F7F8] text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void downloadExport("pdf")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#14283D] text-white text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      {(isError || exportError) && (
        <div className="p-3.5 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          {exportError || (error instanceof Error ? error.message : "Failed to load analytics.")}
        </div>
      )}

      {isLoading ? (
        <div className="bg-white border border-[#E2E8ED] rounded-xl p-10 text-center text-xs text-[#738091]">Computing real analytics...</div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: "Documents Processed", val: kpis?.documents_processed ?? 0 },
              { label: "Avg Processing Latency", val: kpis?.average_processing_ms ? `${kpis.average_processing_ms} ms` : "—" },
              { label: "Completion Rate", val: kpis?.transaction_completion_rate_pct !== null && kpis?.transaction_completion_rate_pct !== undefined ? `${kpis.transaction_completion_rate_pct}%` : "—" },
              { label: "Open Correction Tasks", val: kpis?.open_correction_tasks ?? 0 },
            ].map((m) => (
              <div key={m.label} className="bg-white border border-[#E2E8ED] rounded-xl p-4 shadow-card">
                <p className="text-[11px] font-semibold text-[#738091]">{m.label}</p>
                <p className="mt-2 text-2xl font-extrabold font-mono text-[#14283D]">{m.val}</p>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card">
              <h2 className="text-sm font-bold text-[#14283D] mb-4">Most Common Discrepancy Categories</h2>
              <div className="h-64">
                {data?.discrepancy_categories?.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.discrepancy_categories} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8ED" />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                      <YAxis type="category" dataKey="category" width={160} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#C84F55" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-[#738091]">No discrepancies recorded yet.</div>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card">
              <h2 className="text-sm font-bold text-[#14283D] mb-4">Document Categories Processed</h2>
              <div className="h-64">
                {data?.document_categories?.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.document_categories}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8ED" />
                      <XAxis dataKey="category" tick={{ fontSize: 10 }} angle={-20} textAnchor="end" height={58} interval={0} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#168C85" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-[#738091]">No documents processed yet.</div>
                )}
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card">
            <h2 className="text-sm font-bold text-[#14283D] mb-3">Team Workload Distribution</h2>
            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              {(data?.team_workload || []).length === 0 ? (
                <p className="text-[#738091]">No assigned transactions yet.</p>
              ) : (
                data.team_workload.map((w: any) => (
                  <div key={w.assignee} className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED] flex justify-between">
                    <span className="font-semibold text-[#14283D]">{w.assignee}</span>
                    <span className="font-mono font-bold text-[#168C85]">{w.transactions} tx</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
