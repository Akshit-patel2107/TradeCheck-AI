"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MailCheck, Search, ShieldCheck, UserCheck, UserPlus, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { severityBadgeClass } from "@/lib/utils";
import { InfoPanel } from "@/components/app/InfoPanel";
import {
  accentBtnCls,
  BannerAlert,
  EmptyState,
  inputCls,
  ListPageHeader,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

export default function CounterpartiesPage() {
  const { activeOrg, user } = useAuth();
  const canWrite = activeOrg?.role !== "viewer";
  const qc = useQueryClient();

  const [partyType, setPartyType] = useState("buyer");
  const [name, setName] = useState("");
  const [country, setCountry] = useState("");
  const [industry, setIndustry] = useState("");
  const [website, setWebsite] = useState("");
  const [email, setEmail] = useState("");
  const [regNo, setRegNo] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [verifyReport, setVerifyReport] = useState<any>(null);
  const [outreachNotice, setOutreachNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [typePill, setTypePill] = useState("");
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);

  const { data: counterparties = [], isLoading } = useQuery<any[]>({
    queryKey: ["counterparties", activeOrg?.id],
    queryFn: () => apiFetch("/counterparties"),
    enabled: Boolean(activeOrg),
  });

  const filtered = counterparties.filter((cp) => {
    if (typePill && cp.party_type !== typePill) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (cp.name || "").toLowerCase().includes(q) || (cp.country || "").toLowerCase().includes(q);
    }
    return true;
  });

  const selectedCp = filtered.find((c) => c.id === selectedId) || filtered[0] || null;
  const verifiedCount = counterparties.filter((c) => c.verification_status === "verified").length;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/counterparties", {
        method: "POST",
        body: JSON.stringify({
          party_type: partyType,
          name,
          country,
          industry: industry || null,
          website: website || null,
          contact_email: email || null,
          registration_number: regNo || null,
        }),
      });
      setName("");
      setCountry("");
      setIndustry("");
      setWebsite("");
      setEmail("");
      setRegNo("");
      await qc.invalidateQueries({ queryKey: ["counterparties", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save counterparty.");
    }
  };

  const handleVerify = async (cpId: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ risk_report: any }>(`/counterparties/${cpId}/verify`, { method: "POST" });
      setSelectedId(cpId);
      setVerifyReport(res.risk_report);
      await qc.invalidateQueries({ queryKey: ["counterparties", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    }
  };

  const handleDraftOutreach = async (cp: any) => {
    setError(null);
    setOutreachNotice(null);
    try {
      const res = await apiFetch<{ approval_request_id: string; recipient: string }>(`/counterparties/${cp.id}/draft-outreach`, {
        method: "POST",
        body: JSON.stringify({
          subject: `TradeCheck Inquiry: Commercial Partnership with ${activeOrg?.name}`,
          message_body: `Dear ${cp.name} Team,\n\nWe would like to discuss product specifications and upcoming trade documentation requirements.\n\nRegards,\n${activeOrg?.name}`,
        }),
      });
      setOutreachNotice(
        `Outreach queued for approval (ID: ${res.approval_request_id.slice(0, 8)} -> ${res.recipient}). Review in Risk, Claims & Tasks.`
      );
      await qc.invalidateQueries({ queryKey: ["counterparties", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not draft outreach.");
    }
  };

  return (
    <div className="flex -mx-4 -mt-4 -mb-28 md:-mb-24 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8 min-h-[calc(100dvh-6rem)] items-stretch">
      <div className="flex-1 min-w-0 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-24 space-y-5">
        <ListPageHeader
          breadcrumb="Buyers & Suppliers"
          title="Buyers & Suppliers"
          description="Verify identity consistency, inspect evidence-backed Risk Reports, and stage approval-gated outreach."
          onOpenMobileInfo={() => setMobileInfoOpen(true)}
        />

        {error && <BannerAlert tone="error">{error}</BannerAlert>}
        {outreachNotice && <BannerAlert tone="success">{outreachNotice}</BannerAlert>}

        {canWrite && (
          <SurfaceCard
            title={
              <span className="inline-flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[var(--tc-teal)]" />
                Add Buyer, Supplier or Prospect
              </span>
            }
          >
            <form onSubmit={handleCreate} className="grid sm:grid-cols-3 gap-3 text-xs">
              <select value={partyType} onChange={(e) => setPartyType(e.target.value)} className={selectCls}>
                <option value="buyer">Buyer</option>
                <option value="supplier">Supplier</option>
                <option value="prospect">Prospect</option>
              </select>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Company Name *" className={inputCls} />
              <input required value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Country *" className={inputCls} />
              <input value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="Industry / Products" className={inputCls} />
              <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="Website (e.g. company.de)" className={inputCls} />
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Contact Email" className={inputCls} />
              <input
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                placeholder="Registration / VAT / GST ID"
                className={`${inputCls} font-mono`}
              />
              <button type="submit" className={`${accentBtnCls} sm:col-span-2`}>
                Save Counterparty
              </button>
            </form>
          </SurfaceCard>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[210px] max-w-md">
            <Search className="w-4 h-4 text-[var(--tc-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company or country..."
              className={`${inputCls} pl-10 text-xs`}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { key: "", label: "All" },
              { key: "buyer", label: "Buyers" },
              { key: "supplier", label: "Suppliers" },
              { key: "prospect", label: "Prospects" },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setTypePill(p.key)}
                className={`tc-chip px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                  typePill === p.key
                    ? "bg-[var(--tc-navy)] text-white border-[var(--tc-navy)]"
                    : "bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] border-[var(--tc-border)] hover:text-[var(--tc-ink)]"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {verifyReport && (
          <SurfaceCard
            className="border-[var(--tc-teal)]/45"
            title={`Structured Risk Report (${verifyReport.verification_status.replace(/_/g, " ").toUpperCase()})`}
            action={
              <button
                type="button"
                onClick={() => setVerifyReport(null)}
                className="rounded-full p-1 text-[var(--tc-ink-muted)] hover:bg-[var(--tc-surface-subtle)]"
              >
                <X className="w-4 h-4" />
              </button>
            }
          >
            <div className="space-y-3 text-xs">
              <p className="text-[var(--tc-ink-muted)]">{verifyReport.methodology}</p>
              <div className="space-y-2">
                {(verifyReport.signals || []).map((s: any, idx: number) => (
                  <div key={idx} className="p-3 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)]">
                    <p className="font-semibold text-[var(--tc-ink)]">
                      {s.signal} <span className="font-mono text-[10px] text-[var(--tc-teal)]">[{s.classification}]</span>
                    </p>
                    <p className="text-[var(--tc-ink-muted)] mt-1">
                      {s.evidence} (Source: {s.source})
                    </p>
                  </div>
                ))}
              </div>
              {verifyReport.missing_information?.length > 0 && (
                <p className="text-[#9C6812] bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 rounded-xl px-3 py-2">
                  Missing evidence: {verifyReport.missing_information.join(", ")}
                </p>
              )}
            </div>
          </SurfaceCard>
        )}

        <div className="space-y-3">
          {isLoading ? (
            <SurfaceCard noPadding>
              <SkeletonRows rows={4} />
            </SurfaceCard>
          ) : filtered.length === 0 ? (
            <SurfaceCard>
              <EmptyState
                icon={UserCheck}
                title="No counterparties recorded"
                description="Add a buyer, supplier, or prospect above to run verification checks and stage outreach."
              />
            </SurfaceCard>
          ) : (
            filtered.map((cp) => (
              <div
                key={cp.id}
                onClick={() => setSelectedId(cp.id)}
                className={`tc-card tc-card-lift cursor-pointer p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs ${
                  selectedCp?.id === cp.id ? "border-[var(--tc-teal)]" : ""
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="tc-chip px-2.5 py-0.5 bg-[var(--tc-navy)] text-white font-mono text-[10px] uppercase">
                      {cp.party_type}
                    </span>
                    <span title={cp.name} className="min-w-0 truncate text-sm font-semibold text-[var(--tc-ink)]">
                      {cp.name}
                    </span>
                    <span className={`tc-chip px-2.5 py-0.5 border text-[10px] font-semibold uppercase ${severityBadgeClass(cp.risk_level)}`}>
                      {cp.verification_status.replace(/_/g, " ")}
                    </span>
                  </div>
                  <p className="text-[var(--tc-ink-muted)] break-words">
                    {cp.country} · {cp.industry || "General Trade"} · Email: {cp.contact_email || "—"} · Reg:{" "}
                    <span className="font-mono">{cp.registration_number || "Not set"}</span>
                  </p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleVerify(cp.id);
                      }}
                      className={secondaryBtnCls}
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[var(--tc-teal)]" /> Run Risk Report
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDraftOutreach(cp);
                      }}
                      className={primaryBtnCls}
                    >
                      <MailCheck className="w-3.5 h-3.5" /> Draft Outreach
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <InfoPanel
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
        usageCards={[
          {
            label: "Verified Counterparties",
            value: `${verifiedCount} / ${counterparties.length}`,
            progressPct: counterparties.length > 0 ? Math.round((verifiedCount / counterparties.length) * 100) : 0,
            tone: "green",
          },
        ]}
        properties={
          selectedCp
            ? [
                { label: "Company", value: selectedCp.name },
                { label: "Country", value: selectedCp.country },
                { label: "Type", value: selectedCp.party_type },
                { label: "Owner", value: user?.full_name || activeOrg?.name || "Org Owner" },
              ]
            : [{ label: "Total", value: `${counterparties.length} parties` }]
        }
        tags={
          selectedCp
            ? [
                { label: selectedCp.party_type.toUpperCase(), tone: "blue" },
                { label: selectedCp.verification_status.replace(/_/g, " "), tone: "amber" },
              ]
            : []
        }
        links={[
          { label: "Pending Approvals", href: "/app/operations", icon: "pin" },
          { label: "Trade Transactions", href: "/app/transactions", icon: "activity" },
        ]}
      />
    </div>
  );
}
