"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Download, FileCheck2 } from "lucide-react";
import { apiFetch, resolveBackendUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, statusBadgeClass } from "@/lib/utils";

export default function ReportsPage() {
  const { activeOrg } = useAuth();
  const { data: reports = [], isLoading, isError, error } = useQuery<any[]>({
    queryKey: ["org-reports", activeOrg?.id],
    queryFn: () => apiFetch("/reports"),
    enabled: Boolean(activeOrg),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">Verification Reports</h1>
        <p className="text-xs text-[#738091] mt-1">
          Auditable PDF pre-submission verification reports with evidence references and regulatory disclaimers.
        </p>
      </div>

      {isError && (
        <div className="p-3.5 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          {error instanceof Error ? error.message : "Failed to load verification reports."}
        </div>
      )}

      <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
        <div className="divide-y divide-[#E2E8ED]">
          {isLoading ? (
            <p className="p-8 text-center text-xs text-[#738091]">Loading reports...</p>
          ) : reports.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#738091]">
              No PDF verification reports generated yet. Open any transaction workspace and click &quot;Generate PDF Report&quot;.
            </p>
          ) : (
            reports.map((r) => (
              <div key={r.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                <div className="flex items-start gap-3">
                  <FileCheck2 className="w-5 h-5 text-[#168C85] mt-0.5" />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-[#14283D]">{r.audit_reference}</span>
                      {r.is_demo && (
                        <span className="px-1.5 py-0.5 rounded bg-[#D69B36]/15 text-[#9C6812] text-[10px] font-bold">DEMO</span>
                      )}
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusBadgeClass(r.overall_status)}`}>
                        {r.overall_status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <p className="text-[#738091] mt-1">
                      Transaction: <Link href={`/app/transactions/${r.transaction_id}`} className="font-mono text-[#14283D] hover:underline">{r.reference_code}</Link> · Created {formatDate(r.created_at)}
                    </p>
                  </div>
                </div>
                <a
                  href={resolveBackendUrl(r.download_url)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14283D] hover:bg-[#203B56] text-white font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </a>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
