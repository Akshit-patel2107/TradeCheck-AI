"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Download, FileCheck2 } from "lucide-react";
import { apiFetch, resolveBackendUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, statusBadgeClass } from "@/lib/utils";
import { AppPageHeader, BannerAlert, EmptyState, primaryBtnCls, SkeletonRows, SurfaceCard } from "@/components/app/ui";

export default function ReportsPage() {
  const { activeOrg } = useAuth();
  const { data: reports = [], isLoading, isError, error } = useQuery<any[]>({
    queryKey: ["org-reports", activeOrg?.id],
    queryFn: () => apiFetch("/reports"),
    enabled: Boolean(activeOrg),
  });

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Audit Archive"
        title="Verification Reports"
        description="Auditable PDF pre-submission verification reports with evidence references and regulatory disclaimers."
      />

      {isError && (
        <BannerAlert tone="error">
          {error instanceof Error ? error.message : "Failed to load verification reports."}
        </BannerAlert>
      )}

      <SurfaceCard noPadding>
        {isLoading ? (
          <SkeletonRows rows={4} />
        ) : reports.length === 0 ? (
          <EmptyState
            icon={FileCheck2}
            title="No PDF verification reports generated yet"
            description='Open any transaction workspace and click "Generate PDF Report" to archive an auditable compliance pack.'
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {reports.map((r) => (
              <div
                key={r.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs hover:bg-slate-50/60 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700 shrink-0">
                    <FileCheck2 className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-sm text-slate-900">{r.audit_reference}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-semibold">
                        {(r.summary_payload?.report_title || r.report_type || "verification_report").replace(/_/g, " ")}
                      </span>
                      {r.is_demo && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                          DEMO
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold capitalize ${statusBadgeClass(
                          r.overall_status
                        )}`}
                      >
                        {r.overall_status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <p className="text-slate-500 mt-1">
                      Transaction:{" "}
                      <Link href={`/app/transactions/${r.transaction_id}`} className="font-mono font-semibold text-slate-800 hover:text-teal-700 hover:underline">
                        {r.reference_code}
                      </Link>{" "}
                      · Created <span className="font-mono">{formatDate(r.created_at)}</span>
                    </p>
                  </div>
                </div>
                <a
                  href={resolveBackendUrl(r.download_url)}
                  target="_blank"
                  rel="noreferrer"
                  className={primaryBtnCls}
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </a>
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
