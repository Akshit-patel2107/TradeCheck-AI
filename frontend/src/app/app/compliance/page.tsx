"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Scale, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";
import { InfoPanel } from "@/components/app/InfoPanel";
import { BannerAlert, EmptyState, inputCls, ListPageHeader, SurfaceCard } from "@/components/app/ui";

export default function CompliancePage() {
  const { activeOrg, user } = useAuth();
  const [search, setSearch] = useState("");
  const [authorityPill, setAuthorityPill] = useState("");
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);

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

  const filteredRules = rules.filter((r) => {
    if (authorityPill && r.authority !== authorityPill) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        (r.rule_code || "").toLowerCase().includes(q) ||
        (r.name || "").toLowerCase().includes(q) ||
        (r.description || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const authorities = Array.from(new Set(rules.map((r) => r.authority).filter(Boolean)));
  const passedChecks = checks.filter((c) => (c.status || "").toLowerCase() === "pass").length;

  return (
    <div className="flex -mx-4 -mt-4 -mb-28 md:-mb-24 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8 min-h-[calc(100dvh-6rem)] items-stretch">
      <div className="flex-1 min-w-0 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-24 space-y-5">
        <ListPageHeader
          breadcrumb="Compliance"
          title="Compliance"
          description="Version-controlled India EXIM rules across DGFT, CBIC / Indian Customs, ICEGATE, and RBI with explicit source citations."
          onOpenMobileInfo={() => setMobileInfoOpen(true)}
        />

        {(rulesError || checksError) && (
          <BannerAlert tone="error">Failed to load compliance rules or evaluations from backend.</BannerAlert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[210px] max-w-md">
            <Search className="w-4 h-4 text-[var(--tc-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search rule code, authority, or keyword..."
              className={`${inputCls} pl-10 text-xs`}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setAuthorityPill("")}
              className={`tc-chip px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                authorityPill === ""
                  ? "bg-[var(--tc-navy)] text-white border-[var(--tc-navy)]"
                  : "bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] border-[var(--tc-border)] hover:text-[var(--tc-ink)]"
              }`}
            >
              All ({rules.length})
            </button>
            {authorities.map((auth) => (
              <button
                key={auth}
                type="button"
                onClick={() => setAuthorityPill(auth)}
                className={`tc-chip px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                  authorityPill === auth
                    ? "bg-[var(--tc-navy)] text-white border-[var(--tc-navy)]"
                    : "bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] border-[var(--tc-border)] hover:text-[var(--tc-ink)]"
                }`}
              >
                {auth}
              </button>
            ))}
          </div>
        </div>

        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <Scale className="w-4 h-4 text-[var(--tc-teal)]" />
              Active Regulatory Rule Registry ({filteredRules.length})
            </span>
          }
          noPadding
        >
          {filteredRules.length === 0 ? (
            <EmptyState
              icon={Scale}
              title="No matching regulatory rules"
              description="Clear the authority filter or search input above."
            />
          ) : (
            <div className="divide-y divide-[var(--tc-border)]">
              {filteredRules.map((r) => (
                <div key={r.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs hover:bg-[var(--tc-surface-subtle)]/50">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[var(--tc-teal)]">{r.rule_code}</span>
                      <span className="font-semibold text-[var(--tc-ink)]">{r.name}</span>
                      <span className="tc-chip px-2.5 py-0.5 bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)] text-[10px] font-medium text-[var(--tc-ink-body)]">
                        {r.authority} · {r.jurisdiction}
                      </span>
                    </div>
                    <p className="text-[var(--tc-ink-muted)] mt-1">{r.description}</p>
                    {r.latest_version && (
                      <p className="text-[11px] font-mono text-[var(--tc-ink-muted)] mt-1">
                        v{r.latest_version.version_number} · Effective {r.latest_version.effective_date} · Verified{" "}
                        {r.latest_version.last_verified_date} · {r.latest_version.source_reference}
                      </p>
                    )}
                  </div>
                  {r.latest_version && (
                    <span
                      className={`tc-chip px-2.5 py-1 border text-[10px] font-semibold uppercase shrink-0 ${statusBadgeClass(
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
            <p className="p-6 text-xs text-[var(--tc-ink-muted)]">No transaction compliance checks evaluated yet.</p>
          ) : (
            <div className="divide-y divide-[var(--tc-border)]">
              {checks.map((c) => (
                <div key={c.id} className="p-4 flex items-center justify-between gap-4 text-xs hover:bg-[var(--tc-surface-subtle)]/50">
                  <div>
                    <p className="font-semibold text-[var(--tc-ink)]">
                      <span className="font-mono text-[var(--tc-teal)]">{c.reference_code}</span> · {c.rule_code} ({c.authority})
                    </p>
                    <p className="text-[var(--tc-ink-muted)] mt-0.5">{c.explanation}</p>
                  </div>
                  <span className={`tc-chip px-2.5 py-0.5 border text-[10px] font-semibold uppercase shrink-0 ${statusBadgeClass(c.status)}`}>
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>

      <InfoPanel
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
        usageCards={[
          {
            label: "Active Rules Loaded",
            value: `${rules.length} rules`,
            progressPct: Math.min(100, rules.length * 10),
            tone: "teal",
          },
          {
            label: "Passed Checks",
            value: `${passedChecks} / ${checks.length}`,
            progressPct: checks.length > 0 ? Math.round((passedChecks / checks.length) * 100) : 0,
            tone: "green",
          },
        ]}
        properties={[
          { label: "Jurisdiction", value: "India EXIM" },
          { label: "Owner", value: user?.full_name || activeOrg?.name || "Org Owner" },
        ]}
        tags={[
          { label: "DGFT", tone: "blue" },
          { label: "CBIC / Customs", tone: "teal" },
          { label: "RBI / ICEGATE", tone: "neutral" },
        ]}
        links={[
          { label: "LC Intelligence", href: "/app/lc", icon: "pin" },
          { label: "Trade & HS Intel", href: "/app/intelligence", icon: "activity" },
        ]}
      />
    </div>
  );
}
