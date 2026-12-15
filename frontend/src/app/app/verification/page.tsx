"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ShieldAlert } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { severityBadgeClass, statusBadgeClass } from "@/lib/utils";

const STATUSES = [
  "open",
  "under_review",
  "correction_suggested",
  "awaiting_confirmation",
  "resolved",
  "rejected",
  "escalated",
];

export default function VerificationQueuePage() {
  const { activeOrg } = useAuth();
  const qc = useQueryClient();
  const canWrite = activeOrg?.role !== "viewer";
  const [sevFilter, setSevFilter] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: items = [], isLoading, isError, error } = useQuery<any[]>({
    queryKey: ["org-discrepancies", activeOrg?.id],
    queryFn: () => apiFetch("/discrepancies"),
    enabled: Boolean(activeOrg),
  });

  const filtered = sevFilter ? items.filter((i) => i.severity === sevFilter) : items;

  const updateStatus = async (taskId: string, status: string) => {
    setActionError(null);
    try {
      await apiFetch(`/corrections/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await qc.invalidateQueries({ queryKey: ["org-discrepancies", activeOrg?.id] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not update correction status.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#14283D]">Cross-Document Verification &amp; Corrections</h1>
          <p className="text-xs text-[#738091] mt-1">
            Explainable discrepancies across all organisation transactions with 7-state human-review workflow.
          </p>
        </div>
        <select
          value={sevFilter}
          onChange={(e) => setSevFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#E2E8ED] text-xs bg-white"
        >
          <option value="">All Severities</option>
          <option value="CRITICAL">CRITICAL</option>
          <option value="HIGH">HIGH</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="UNVERIFIED">UNVERIFIED</option>
        </select>
      </div>

      {(isError || actionError) && (
        <div className="p-3.5 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          {actionError || (error instanceof Error ? error.message : "Failed to load verification findings.")}
        </div>
      )}

      <div className="space-y-3">
        {isLoading ? (
          <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">Loading findings...</div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">
            No discrepancy findings recorded yet. Open a transaction and click &quot;Run Verification&quot;.
          </div>
        ) : (
          filtered.map((item) => (
            <div key={item.id} className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${severityBadgeClass(item.severity)}`}>
                    {item.severity}
                  </span>
                  <span className="font-mono text-xs font-bold text-[#168C85]">{item.reference_code}</span>
                  {item.is_demo && (
                    <span className="px-1.5 py-0.5 rounded bg-[#D69B36]/15 text-[#9C6812] text-[10px] font-bold">DEMO</span>
                  )}
                </div>
                <p className="text-sm font-bold text-[#14283D] flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-[#C84F55] shrink-0" />
                  {item.title}
                </p>
                <p className="text-xs text-[#738091]">
                  {item.doc_a_name || "Doc A"}: <strong className="text-[#14283D]">{item.doc_a_value || "—"}</strong> vs {item.doc_b_name || "Doc B"}: <strong className="text-[#C84F55]">{item.doc_b_value || "—"}</strong>
                </p>
                <p className="text-xs text-[#233244]">{item.recommended_action}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {item.task_id && (
                  <select
                    value={item.task_status}
                    disabled={!canWrite}
                    onChange={(e) => void updateStatus(item.task_id, e.target.value)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold disabled:opacity-60 ${statusBadgeClass(item.task_status)}`}
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>{s.replace(/_/g, " ").toUpperCase()}</option>
                    ))}
                  </select>
                )}
                <Link
                  href={`/app/transactions/${item.transaction_id}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#14283D] text-white text-xs font-semibold"
                >
                  Inspect <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
