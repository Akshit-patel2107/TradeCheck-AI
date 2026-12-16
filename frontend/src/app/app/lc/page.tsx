"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Landmark } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";
import { AppPageHeader, BannerAlert, EmptyState, primaryBtnCls, SkeletonRows, SurfaceCard } from "@/components/app/ui";

export default function LCIntelligencePage() {
  const { activeOrg } = useAuth();
  const { data: records = [], isLoading, isError, error } = useQuery<any[]>({
    queryKey: ["lc-records", activeOrg?.id],
    queryFn: () => apiFetch("/lc-records"),
    enabled: Boolean(activeOrg),
  });

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Trade Finance Scrutiny"
        title="Letter of Credit Intelligence"
        description="Structured LC credit terms and documentary consistency checklists mapped to UCP 600 / ISBP 821 check categories (non-certified pre-submission review)."
      />

      {isError ? (
        <BannerAlert tone="error">{error instanceof Error ? error.message : "Failed to load LC records."}</BannerAlert>
      ) : isLoading ? (
        <SurfaceCard noPadding>
          <SkeletonRows rows={4} />
        </SurfaceCard>
      ) : records.length === 0 ? (
        <SurfaceCard>
          <EmptyState
            icon={Landmark}
            title="No Letters of Credit extracted yet"
            description="Upload an LC document inside any trade transaction workspace and click Run Verification."
          />
        </SurfaceCard>
      ) : (
        <div className="space-y-4">
          {records.map((rec) => (
            <SurfaceCard key={rec.id}>
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700 shrink-0">
                      <Landmark className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        {rec.lc_number || "LC Document"} · {rec.issuing_bank || "Issuing Bank"}
                      </h2>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {rec.reference_code} · Ceiling: {rec.currency} {rec.max_amount || "N/A"} · Latest Shipment:{" "}
                        {rec.latest_shipment_date || "N/A"}
                      </p>
                    </div>
                  </div>
                  <Link href={`/app/transactions/${rec.transaction_id}`} className={primaryBtnCls}>
                    Open Transaction <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  {(rec.checklist_results || []).map((chk: any) => (
                    <div
                      key={chk.check_id}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">{chk.title}</p>
                        <p className="text-slate-600 mt-1 leading-relaxed">{chk.detail}</p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase shrink-0 ${statusBadgeClass(
                          chk.status
                        )}`}
                      >
                        {chk.status}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500 italic">{rec.rule_standard_note}</p>
              </div>
            </SurfaceCard>
          ))}
        </div>
      )}
    </div>
  );
}
