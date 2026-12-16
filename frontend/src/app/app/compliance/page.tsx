"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";
import { AppPageHeader, BannerAlert, EmptyState, SurfaceCard } from "@/components/app/ui";

export default function CompliancePage() {
  const { activeOrg } = useAuth();

  const { data: rules = [], isError: rulesError } = useQuery<any[]>({
    queryKey: ["regulatory-rules", activeOrg?.id],
    queryFn: () => apiFetch("/admin/rules"),
    enabled: Boolean(activeOrg),
  });

  const { data: checks = [], isError: checksError } = useQuery<any[]>({
    queryKey: ["org-compliance-checks", activeOrg?.id],
    queryFn: () => apiFetch("/compliance/checks"),
    enabled: Boolean(activeOrg),
  });

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Regulatory Registry"
        title="India EXIM Compliance & Regulatory Knowledge"
        description="Version-controlled rules across DGFT, CBIC / Indian Customs, ICEGATE, and RBI with explicit verification dates and source references."
      />

      {(rulesError || checksError) && (
        <BannerAlert tone="error">Failed to load compliance rules or evaluations from backend.</BannerAlert>
      )}

      <SurfaceCard
        title={
          <span className="inline-flex items-center gap-2">
            <Scale className="w-4 h-4 text-teal-600" />
            Active Regulatory Rule Registry ({rules.length})
          </span>
        }
        noPadding
      >
        {rules.length === 0 ? (
          <EmptyState
            icon={Scale}
            title="No regulatory rules loaded"
            description="Check backend connection or add rules in System Administration."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {rules.map((r) => (
              <div key={r.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs hover:bg-slate-50/50">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-teal-700">{r.rule_code}</span>
                    <span className="font-semibold text-slate-900">{r.name}</span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-medium text-slate-700">
                      {r.authority} · {r.jurisdiction}
                    </span>
                  </div>
                  <p className="text-slate-600 mt-1">{r.description}</p>
                  {r.latest_version && (
                    <p className="text-[11px] font-mono text-slate-500 mt-1">
                      v{r.latest_version.version_number} · Effective {r.latest_version.effective_date} · Verified{" "}
                      {r.latest_version.last_verified_date} · {r.latest_version.source_reference}
                    </p>
                  )}
                </div>
                {r.latest_version && (
                  <span
                    className={`px-2.5 py-1 rounded-md border text-[10px] font-semibold uppercase shrink-0 ${statusBadgeClass(
                      r.latest_version.verification_status === "verified_reference" ? "pass" : "warning"
                    )}`}
                  >
                    {r.latest_version.verification_status.replace(/_/g, " ")}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>

      <SurfaceCard title={`Recent Transaction Compliance Evaluations (${checks.length})`} noPadding>
        {checks.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">No transaction compliance checks evaluated yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {checks.map((c) => (
              <div key={c.id} className="p-4 flex items-center justify-between gap-4 text-xs hover:bg-slate-50/50">
                <div>
                  <p className="font-semibold text-slate-900">
                    <span className="font-mono text-teal-700">{c.reference_code}</span> · {c.rule_code} ({c.authority})
                  </p>
                  <p className="text-slate-600 mt-0.5">{c.explanation}</p>
                </div>
                <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase shrink-0 ${statusBadgeClass(c.status)}`}>
                  {c.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
