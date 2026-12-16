"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MailCheck, ShieldCheck, UserCheck, UserPlus, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { severityBadgeClass } from "@/lib/utils";
import {
  accentBtnCls,
  AppPageHeader,
  BannerAlert,
  EmptyState,
  inputCls,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

export default function CounterpartiesPage() {
  const { activeOrg } = useAuth();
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

  const { data: counterparties = [], isLoading } = useQuery<any[]>({
    queryKey: ["counterparties", activeOrg?.id],
    queryFn: () => apiFetch("/counterparties"),
    enabled: Boolean(activeOrg),
  });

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
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Counterparty Due Diligence"
        title="Buyer, Supplier & Counterparty Intelligence"
        description="Verify identity consistency, inspect evidence-backed Risk Reports (never auto-declaring fraud), and stage approval-gated outreach."
      />

      {error && <BannerAlert tone="error">{error}</BannerAlert>}
      {outreachNotice && <BannerAlert tone="success">{outreachNotice}</BannerAlert>}

      {canWrite && (
        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-teal-600" />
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

      {verifyReport && (
        <SurfaceCard
          className="border-teal-600/40"
          title={`Structured Risk Report (${verifyReport.verification_status.replace(/_/g, " ").toUpperCase()})`}
          action={
            <button
              type="button"
              onClick={() => setVerifyReport(null)}
              className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          }
        >
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">{verifyReport.methodology}</p>
            <div className="space-y-2">
              {(verifyReport.signals || []).map((s: any, idx: number) => (
                <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <p className="font-semibold text-slate-900">
                    {s.signal} <span className="font-mono text-[10px] text-teal-700">[{s.classification}]</span>
                  </p>
                  <p className="text-slate-600 mt-1">
                    {s.evidence} (Source: {s.source})
                  </p>
                </div>
              ))}
            </div>
            {verifyReport.missing_information?.length > 0 && (
              <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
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
        ) : counterparties.length === 0 ? (
          <SurfaceCard>
            <EmptyState
              icon={UserCheck}
              title="No counterparties recorded"
              description="Add a buyer, supplier, or prospect above to run verification checks and stage outreach."
            />
          </SurfaceCard>
        ) : (
          counterparties.map((cp) => (
            <SurfaceCard
              key={cp.id}
              className={selectedId === cp.id ? "border-teal-600 ring-2 ring-teal-600/10" : undefined}
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono text-[10px] uppercase">
                      {cp.party_type}
                    </span>
                    <span className="text-sm font-semibold text-slate-900">{cp.name}</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${severityBadgeClass(cp.risk_level)}`}>
                      {cp.verification_status.replace(/_/g, " ")}
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {cp.country} · {cp.industry || "General Trade"} · Email: {cp.contact_email || "—"} · Reg:{" "}
                    <span className="font-mono">{cp.registration_number || "Not set"}</span>
                  </p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button type="button" onClick={() => void handleVerify(cp.id)} className={secondaryBtnCls}>
                      <ShieldCheck className="w-3.5 h-3.5 text-teal-600" /> Run Risk Report
                    </button>
                    <button type="button" onClick={() => void handleDraftOutreach(cp)} className={primaryBtnCls}>
                      <MailCheck className="w-3.5 h-3.5" /> Draft Outreach (Approval)
                    </button>
                  </div>
                )}
              </div>
            </SurfaceCard>
          ))
        )}
      </div>
    </div>
  );
}
