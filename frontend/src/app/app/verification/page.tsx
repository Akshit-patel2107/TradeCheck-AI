"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Search, ShieldAlert } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { severityBadgeClass, statusBadgeClass } from "@/lib/utils";
import { InfoPanel } from "@/components/app/InfoPanel";
import {
  BannerAlert,
  EmptyState,
  inputCls,
  ListPageHeader,
  primaryBtnCls,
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
  const { activeOrg, user } = useAuth();
  const qc = useQueryClient();
  const canWrite = activeOrg?.role !== "viewer";
  const [sevFilter, setSevFilter] = useState("");
  const [search, setSearch] = useState("");
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: items = [], isLoading, isError, error } = useQuery<any[]>({
    queryKey: ["org-discrepancies", activeOrg?.id],
    queryFn: () => apiFetch("/discrepancies"),
    enabled: Boolean(activeOrg),
  });

  const filtered = items.filter((i) => {
    if (sevFilter && i.severity !== sevFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        (i.title || "").toLowerCase().includes(q) ||
        (i.reference_code || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const criticalCount = items.filter((i) => i.severity === "CRITICAL").length;
  const resolvedCount = items.filter((i) => i.task_status === "resolved").length;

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
    <div className="flex -mx-4 -mt-4 -mb-28 md:-mb-24 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8 min-h-[calc(100dvh-6rem)] items-stretch">
      <div className="flex-1 min-w-0 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-24 space-y-5">
        <ListPageHeader
          breadcrumb="Verification"
          title="Verification"
          description="Explainable discrepancies across all organisation transactions with a 7-state human-review workflow."
          onOpenMobileInfo={() => setMobileInfoOpen(true)}
        />

        {(isError || actionError) && (
          <BannerAlert tone="error">
            {actionError || (error instanceof Error ? error.message : "Failed to load verification findings.")}
          </BannerAlert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[210px] max-w-md">
            <Search className="w-4 h-4 text-[var(--tc-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search discrepancy title or reference..."
              className={`${inputCls} pl-10 text-xs`}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { key: "", label: `All (${items.length})` },
              { key: "CRITICAL", label: "Critical" },
              { key: "HIGH", label: "High" },
              { key: "MEDIUM", label: "Medium" },
              { key: "UNVERIFIED", label: "Unverified" },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setSevFilter(p.key)}
                className={`tc-chip px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                  sevFilter === p.key
                    ? "bg-[var(--tc-navy)] text-white border-[var(--tc-navy)]"
                    : "bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] border-[var(--tc-border)] hover:text-[var(--tc-ink)]"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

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
              <SurfaceCard key={item.id} className="tc-card-lift">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`tc-chip px-2.5 py-0.5 border text-[10px] font-semibold uppercase ${severityBadgeClass(item.severity)}`}>
                        {item.severity}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[var(--tc-teal)]">{item.reference_code}</span>
                      {item.is_demo && (
                        <span className="tc-chip px-2 py-0.5 bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 text-[#9C6812] text-[10px] font-semibold">
                          DEMO
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-[var(--tc-ink)] flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-[var(--tc-red)] shrink-0" />
                      <span>{item.title}</span>
                    </p>
                    <p className="text-xs text-[var(--tc-ink-muted)]">
                      {item.doc_a_name || "Doc A"}:{" "}
                      <strong className="font-mono text-[var(--tc-ink)]">{item.doc_a_value || "—"}</strong> vs{" "}
                      {item.doc_b_name || "Doc B"}:{" "}
                      <strong className="font-mono text-[var(--tc-red)]">{item.doc_b_value || "—"}</strong>
                    </p>
                    <p className="text-xs text-[var(--tc-teal)] font-medium">{item.recommended_action}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {item.task_id && (
                      <select
                        value={item.task_status}
                        disabled={!canWrite}
                        onChange={(e) => void updateStatus(item.task_id, e.target.value)}
                        className={`rounded-[12px] px-3 py-1.5 border text-xs font-semibold disabled:opacity-60 ${statusBadgeClass(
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

      <InfoPanel
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
        usageCards={[
          {
            label: "Resolved Corrections",
            value: `${resolvedCount} / ${items.length}`,
            progressPct: items.length > 0 ? Math.round((resolvedCount / items.length) * 100) : 0,
            tone: "green",
          },
          {
            label: "Critical Discrepancies",
            value: `${criticalCount}`,
            progressPct: items.length > 0 ? Math.round((criticalCount / items.length) * 100) : 0,
            tone: "red",
          },
        ]}
        properties={[
          { label: "Total Findings", value: `${items.length}` },
          { label: "Reviewer", value: user?.full_name || activeOrg?.name || "Org Owner" },
        ]}
        tags={[
          { label: "Cross-Document", tone: "blue" },
          { label: criticalCount > 0 ? "Critical Pending" : "All Clear", tone: criticalCount > 0 ? "red" : "green" },
        ]}
        links={[
          { label: "LC Intelligence", href: "/app/lc", icon: "pin" },
          { label: "Verification Reports", href: "/app/reports", icon: "activity" },
        ]}
      />
    </div>
  );
}
