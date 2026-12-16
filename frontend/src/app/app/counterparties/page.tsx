"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MailCheck, ShieldCheck, UserPlus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { severityBadgeClass } from "@/lib/utils";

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
      setName(""); setCountry(""); setIndustry(""); setWebsite(""); setEmail(""); setRegNo("");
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
      setOutreachNotice(`Outreach queued for approval (ID: ${res.approval_request_id.slice(0, 8)} -> ${res.recipient}). Review in Risk, Claims & Tasks.`);
      await qc.invalidateQueries({ queryKey: ["counterparties", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not draft outreach.");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">Buyer, Supplier &amp; Counterparty Intelligence</h1>
        <p className="text-xs text-[#738091] mt-1">
          Verify identity consistency, record quotations, inspect evidence-backed Risk Reports (never auto-declaring fraud), and stage approval-gated outreach.
        </p>
      </div>

      {error && <div className="p-3 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">{error}</div>}
      {outreachNotice && <div className="p-3 rounded-xl bg-[#E8F4F0] border border-[#168C85]/30 text-xs text-[#14283D]">{outreachNotice}</div>}

      {canWrite && (
        <form onSubmit={handleCreate} className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-3 text-xs">
          <h2 className="text-sm font-bold text-[#14283D] flex items-center gap-2"><UserPlus className="w-4 h-4 text-[#168C85]" /> Add Buyer, Supplier or Prospect</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <select value={partyType} onChange={(e) => setPartyType(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E2E8ED] bg-white">
              <option value="buyer">Buyer</option>
              <option value="supplier">Supplier</option>
              <option value="prospect">Prospect</option>
            </select>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Company Name *" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
            <input required value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Country *" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
            <input value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="Industry / Products" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
            <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="Website (e.g. company.de)" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Contact Email" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
            <input value={regNo} onChange={(e) => setRegNo(e.target.value)} placeholder="Registration / VAT / GST ID" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#168C85] text-white font-bold sm:col-span-2">Save Counterparty</button>
          </div>
        </form>
      )}

      {verifyReport && (
        <div className="bg-white border border-[#168C85]/40 rounded-xl p-5 shadow-card space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#14283D]">Structured Risk Report ({verifyReport.verification_status.replace(/_/g, " ").toUpperCase()})</h3>
            <button type="button" onClick={() => setVerifyReport(null)} className="text-[#738091]">Close</button>
          </div>
          <p className="text-[#738091]">{verifyReport.methodology}</p>
          <div className="space-y-2">
            {(verifyReport.signals || []).map((s: any, idx: number) => (
              <div key={idx} className="p-2.5 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED]">
                <p className="font-bold text-[#14283D]">{s.signal} <span className="font-mono text-[10px] text-[#168C85]">[{s.classification}]</span></p>
                <p className="text-[#738091] mt-0.5">{s.evidence} (Source: {s.source})</p>
              </div>
            ))}
          </div>
          {verifyReport.missing_information?.length > 0 && (
            <p className="text-[#8A5B0C]">Missing evidence: {verifyReport.missing_information.join(", ")}</p>
          )}
        </div>
      )}

      <div className="space-y-3">
        {isLoading ? (
          <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">Loading counterparties...</div>
        ) : counterparties.length === 0 ? (
          <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">No buyers, suppliers, or prospects recorded yet.</div>
        ) : (
          counterparties.map((cp) => (
            <div key={cp.id} className={`bg-white border rounded-xl p-5 shadow-card flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs ${selectedId === cp.id ? "border-[#168C85]" : "border-[#E2E8ED]"}`}>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#14283D] text-white font-mono text-[10px] uppercase">{cp.party_type}</span>
                  <span className="text-sm font-bold text-[#14283D]">{cp.name}</span>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${severityBadgeClass(cp.risk_level)}`}>{cp.verification_status.replace(/_/g, " ").toUpperCase()}</span>
                </div>
                <p className="text-[#738091]">{cp.country} · {cp.industry || "General Trade"} · Email: {cp.contact_email || "—"} · Reg: {cp.registration_number || "Not set"}</p>
              </div>
              {canWrite && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void handleVerify(cp.id)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8ED] hover:border-[#168C85] font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#168C85]" /> Run Risk Report
                  </button>
                  <button type="button" onClick={() => void handleDraftOutreach(cp)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#14283D] text-white font-semibold">
                    <MailCheck className="w-3.5 h-3.5" /> Draft Outreach (Approval)
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
