"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Landmark, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";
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

export default function LCIntelligencePage() {
  const { activeOrg, user } = useAuth();
  const [search, setSearch] = useState("");
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);

  const { data: records = [], isLoading, isError, error } = useQuery<any[]>({
    queryKey: ["lc-records", activeOrg?.id],
    queryFn: () => apiFetch("/lc-records"),
    enabled: Boolean(activeOrg),
  });

  const filtered = search.trim()
    ? records.filter(
        (r) =>
          (r.lc_number || "").toLowerCase().includes(search.toLowerCase()) ||
          (r.issuing_bank || "").toLowerCase().includes(search.toLowerCase()) ||
          (r.reference_code || "").toLowerCase().includes(search.toLowerCase())
      )
    : records;

  return (
    <div className="flex -mx-4 -mt-4 -mb-28 md:-mb-24 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8 min-h-[calc(100dvh-6rem)] items-stretch">
      <div className="flex-1 min-w-0 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-24 space-y-5">
        <ListPageHeader
          breadcrumb="LC Intelligence"
          title="LC Intelligence"
          description="Structured Letter of Credit terms and documentary consistency checklists mapped to UCP 600 / ISBP 821 check categories."
          onOpenMobileInfo={() => setMobileInfoOpen(true)}
        />

        <div className="relative max-w-md w-full">
          <Search className="w-4 h-4 text-[var(--tc-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search LC number, issuing bank, or transaction ref..."
            className={`${inputCls} pl-10 text-xs`}
          />
        </div>

        {isError ? (
          <BannerAlert tone="error">{error instanceof Error ? error.message : "Failed to load LC records."}</BannerAlert>
        ) : isLoading ? (
          <SurfaceCard noPadding>
            <SkeletonRows rows={4} />
          </SurfaceCard>
        ) : filtered.length === 0 ? (
          <SurfaceCard>
            <EmptyState
              icon={Landmark}
              title="No Letters of Credit extracted yet"
              description="Upload an LC document inside any trade transaction workspace and click Run Verification."
            />
          </SurfaceCard>
        ) : (
          <div className="space-y-4">
            {filtered.map((rec) => (
              <SurfaceCard key={rec.id}>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--tc-teal-soft)] text-[var(--tc-teal)] shrink-0">
                        <Landmark className="w-4 h-4" />
                      </span>
                      <div>
                        <h2 className="text-sm font-semibold text-[var(--tc-ink)]">
                          {rec.lc_number || "LC Document"} · {rec.issuing_bank || "Issuing Bank"}
                        </h2>
                        <p className="text-[11px] font-mono text-[var(--tc-ink-muted)] mt-0.5">
                          {rec.reference_code} · Ceiling: {rec.currency} {rec.max_amount || "N/A"} · Latest Shipment:{" "}
                          {rec.latest_shipment_date || "N/A"}
                          {Array.isArray(rec.feasibility_findings) && ` · Feasibility Risks: ${rec.feasibility_findings.length}`}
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
                        className="p-3.5 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)] flex items-start justify-between gap-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[var(--tc-ink)]">{chk.title}</p>
                          <p className="text-[var(--tc-ink-muted)] mt-1 leading-relaxed">{chk.detail}</p>
                        </div>
                        <span
                          className={`tc-chip px-2.5 py-0.5 border text-[10px] font-semibold uppercase shrink-0 ${statusBadgeClass(
                            chk.status
                          )}`}
                        >
                          {chk.status}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-[var(--tc-ink-muted)] italic">{rec.rule_standard_note}</p>
                </div>
              </SurfaceCard>
            ))}
          </div>
        )}
      </div>

      <InfoPanel
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
        usageCards={[
          {
            label: "Extracted LC Records",
            value: `${records.length}`,
            progressPct: Math.min(100, records.length * 25),
            tone: "teal",
          },
        ]}
        properties={[
          { label: "Standard Scope", value: "UCP 600 / ISBP 821" },
          { label: "Owner", value: user?.full_name || activeOrg?.name || "Org Owner" },
        ]}
        tags={[
          { label: "Letter of Credit", tone: "blue" },
          { label: "Pre-Submission Review", tone: "teal" },
        ]}
        links={[
          { label: "India EXIM Compliance", href: "/app/compliance", icon: "pin" },
          { label: "Discrepancy Queue", href: "/app/verification", icon: "activity" },
        ]}
      />
    </div>
  );
}
