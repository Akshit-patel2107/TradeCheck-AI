"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";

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
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">India EXIM Compliance &amp; Regulatory Knowledge</h1>
        <p className="text-xs text-[#738091] mt-1">
          Version-controlled rules across DGFT, CBIC / Indian Customs, ICEGATE, and RBI with explicit verification dates and source references.
        </p>
      </div>

      {(rulesError || checksError) && (
        <div className="p-3.5 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          Failed to load compliance rules or evaluations from backend.
        </div>
      )}

      <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
        <div className="px-5 py-4 border-b border-[#E2E8ED] flex items-center gap-2">
          <Scale className="w-4 h-4 text-[#168C85]" />
          <h2 className="text-sm font-bold text-[#14283D]">Active Regulatory Rule Registry ({rules.length})</h2>
        </div>
        <div className="divide-y divide-[#E2E8ED]">
          {rules.map((r) => (
            <div key={r.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-[#168C85]">{r.rule_code}</span>
                  <span className="font-bold text-[#14283D]">{r.name}</span>
                  <span className="px-2 py-0.5 rounded bg-[#F5F7F8] border border-[#E2E8ED] text-[10px] font-semibold">
                    {r.authority} · {r.jurisdiction}
                  </span>
                </div>
                <p className="text-[#738091] mt-1">{r.description}</p>
                {r.latest_version && (
                  <p className="text-[11px] text-[#738091] mt-1">
                    Version {r.latest_version.version_number} · Effective: {r.latest_version.effective_date} · Last Verified: {r.latest_version.last_verified_date} · Source: {r.latest_version.source_reference}
                  </p>
                )}
              </div>
              {r.latest_version && (
                <span className={`px-2.5 py-1 rounded border text-[10px] font-bold uppercase shrink-0 ${statusBadgeClass(r.latest_version.verification_status === "verified_reference" ? "pass" : "warning")}`}>
                  {r.latest_version.verification_status.replace(/_/g, " ")}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {(rulesError || checksError) && (
        <div className="p-3.5 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          Failed to load compliance rules or evaluations from backend.
        </div>
      )}

      <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
        <div className="px-5 py-4 border-b border-[#E2E8ED]">
          <h2 className="text-sm font-bold text-[#14283D]">Recent Transaction Compliance Evaluations ({checks.length})</h2>
        </div>
        <div className="divide-y divide-[#E2E8ED]">
          {checks.length === 0 ? (
            <p className="p-6 text-xs text-[#738091]">No transaction compliance checks evaluated yet.</p>
          ) : (
            checks.map((c) => (
              <div key={c.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                <div>
                  <p className="font-bold text-[#14283D]">{c.reference_code} · {c.rule_code} ({c.authority})</p>
                  <p className="text-[#738091] mt-0.5">{c.explanation}</p>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${statusBadgeClass(c.status)}`}>
                  {c.status}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
