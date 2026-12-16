"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, ShieldAlert } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { severityBadgeClass, statusBadgeClass } from "@/lib/utils";
import {
  AppPageHeader,
  BannerAlert,
  EmptyState,
  primaryBtnCls,
  selectCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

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
      <AppPageHeader
        eyebrow="Discrepancy Engine"
        title="Cross-Document Verification & Corrections"
        description="Explainable discrepancies across all organisation transactions with a 7-state human-review workflow."
        actions={
          <select value={sevFilter} onChange={(e) => setSevFilter(e.target.value)} className={selectCls}>
            <option value="">All Severities</option>
            <option value="CRITICAL">CRITICAL</option>
            <option value="HIGH">HIGH</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="UNVERIFIED">UNVERIFIED</option>
          </select>
        }
      />

      {(isError || actionError) && (
        <BannerAlert tone="error">
          {actionError || (error instanceof Error ? error.message : "Failed to load verification findings.")}
        </BannerAlert>
      )}

      <div className="space-y-3">
        {isLoading ? (
          <SurfaceCard noPadding>
            <SkeletonRows rows={4} />
          </SurfaceCard>
        ) : filtered.length === 0 ? (
          <SurfaceCard>
            <EmptyState
              icon={CheckCircle2}
              title="No discrepancy findings"
              description='No findings match the current filter. Open a transaction and click "Run Verification" to evaluate documents.'
            />
          </SurfaceCard>
        ) : (
          filtered.map((item) => (
            <SurfaceCard key={item.id}>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${severityBadgeClass(item.severity)}`}>
                      {item.severity}
                    </span>
                    <span className="font-mono text-xs font-semibold text-teal-700">{item.reference_code}</span>
                    {item.is_demo && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                        DEMO
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{item.title}</span>
                  </p>
                  <p className="text-xs text-slate-600">
                    {item.doc_a_name || "Doc A"}:{" "}
                    <strong className="font-mono text-slate-900">{item.doc_a_value || "—"}</strong> vs{" "}
                    {item.doc_b_name || "Doc B"}:{" "}
                    <strong className="font-mono text-red-700">{item.doc_b_value || "—"}</strong>
                  </p>
                  <p className="text-xs text-teal-800 font-medium">{item.recommended_action}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {item.task_id && (
                    <select
                      value={item.task_status}
                      disabled={!canWrite}
                      onChange={(e) => void updateStatus(item.task_id, e.target.value)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold disabled:opacity-60 ${statusBadgeClass(
                        item.task_status
                      )}`}
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replace(/_/g, " ").toUpperCase()}
                        </option>
                      ))}
                    </select>
                  )}
                  <Link href={`/app/transactions/${item.transaction_id}`} className={primaryBtnCls}>
                    Inspect <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </SurfaceCard>
          ))
        )}
      </div>
    </div>
  );
}
