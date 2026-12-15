"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Landmark } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";

export default function LCIntelligencePage() {
  const { activeOrg } = useAuth();
  const { data: records = [], isLoading, isError, error } = useQuery<any[]>({
    queryKey: ["lc-records", activeOrg?.id],
    queryFn: () => apiFetch("/lc-records"),
    enabled: Boolean(activeOrg),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">Letter of Credit Intelligence</h1>
        <p className="text-xs text-[#738091] mt-1">
          Structured LC credit terms and documentary consistency checklists mapped to UCP 600 / ISBP 821 check categories (non-certified pre-submission review).
        </p>
      </div>

      {isError ? (
        <div className="p-4 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          {error instanceof Error ? error.message : "Failed to load LC records."}
        </div>
      ) : isLoading ? (
        <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">Loading LC records...</div>
      ) : records.length === 0 ? (
        <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">
          No Letters of Credit extracted yet. Upload an LC document in a transaction and run Verification.
        </div>
      ) : (
        <div className="space-y-4">
          {records.map((rec) => (
            <div key={rec.id} className="bg-white border border-[#E2E8ED] rounded-xl p-6 shadow-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Landmark className="w-5 h-5 text-[#168C85]" />
                  <div>
                    <h2 className="text-sm font-bold text-[#14283D]">
                      {rec.lc_number || "LC Document"} · {rec.issuing_bank || "Issuing Bank"}
                    </h2>
                    <p className="text-[11px] text-[#738091]">
                      Transaction {rec.reference_code} · Ceiling: {rec.currency} {rec.max_amount || "N/A"} · Latest Shipment: {rec.latest_shipment_date || "N/A"}
                    </p>
                  </div>
                </div>
                <Link
                  href={`/app/transactions/${rec.transaction_id}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#14283D] text-white text-xs font-semibold"
                >
                  Open Transaction <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                {(rec.checklist_results || []).map((chk: any) => (
                  <div key={chk.check_id} className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED] flex items-start justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-[#14283D]">{chk.title}</p>
                      <p className="text-[#738091] mt-0.5">{chk.detail}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${statusBadgeClass(chk.status)}`}>
                      {chk.status}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-[#738091] italic">{rec.rule_standard_note}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
