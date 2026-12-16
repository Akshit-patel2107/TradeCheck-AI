"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Globe2, PackageSearch, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function TradeIntelligencePage() {
  const { activeOrg } = useAuth();
  const canWrite = activeOrg?.role !== "viewer";
  const router = useRouter();
  const qc = useQueryClient();

  const [tab, setTab] = useState<"research" | "hs" | "opportunities">("research");
  const [error, setError] = useState<string | null>(null);

  // Market research state
  const [mrProduct, setMrProduct] = useState("");
  const [mrTarget, setMrTarget] = useState("United States");
  const [mrDirection, setMrDirection] = useState<"export" | "import">("export");

  // HS assistant state
  const [hsName, setHsName] = useState("");
  const [hsMaterial, setHsMaterial] = useState("");
  const [hsUsage, setHsUsage] = useState("");
  const [hsResult, setHsResult] = useState<any>(null);

  // Opportunity state
  const [oppTitle, setOppTitle] = useState("");
  const [oppCountry, setOppCountry] = useState("Germany");
  const [oppValue, setOppValue] = useState("");

  const { data: research = [] } = useQuery<any[]>({
    queryKey: ["market-research", activeOrg?.id],
    queryFn: () => apiFetch("/trade-intel/market-research"),
    enabled: Boolean(activeOrg),
  });

  const { data: opportunities = [] } = useQuery<any[]>({
    queryKey: ["trade-opportunities", activeOrg?.id],
    queryFn: () => apiFetch("/opportunities"),
    enabled: Boolean(activeOrg),
  });

  const { data: products = [] } = useQuery<any[]>({
    queryKey: ["products", activeOrg?.id],
    queryFn: () => apiFetch("/products"),
    enabled: Boolean(activeOrg),
  });

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/trade-intel/market-research", {
        method: "POST",
        body: JSON.stringify({
          product_name: mrProduct,
          origin_country: "India",
          target_country: mrTarget,
          trade_direction: mrDirection,
        }),
      });
      setMrProduct("");
      await qc.invalidateQueries({ queryKey: ["market-research", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save market research.");
    }
  };

  const handleHsLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch("/trade-intel/hs-assist", {
        method: "POST",
        body: JSON.stringify({
          product_name: hsName,
          material: hsMaterial || null,
          usage: hsUsage || null,
        }),
      });
      setHsResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "HS lookup failed.");
    }
  };

  const handleSaveProductFromHS = async (code: string, reasoning: string) => {
    setError(null);
    try {
      await apiFetch("/products", {
        method: "POST",
        body: JSON.stringify({
          name: hsName,
          material: hsMaterial || null,
          usage: hsUsage || null,
          hs_code_candidate: code,
          hs_reasoning: reasoning,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["products", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save product.");
    }
  };

  const handleCreateOpp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/opportunities", {
        method: "POST",
        body: JSON.stringify({
          title: oppTitle,
          target_country: oppCountry,
          estimated_value: oppValue ? Number(oppValue) : null,
          currency: "USD",
        }),
      });
      setOppTitle("");
      setOppValue("");
      await qc.invalidateQueries({ queryKey: ["trade-opportunities", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create opportunity.");
    }
  };

  const handleConvertOpp = async (oppId: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ transaction_id: string }>(`/opportunities/${oppId}/convert-to-transaction`, { method: "POST" });
      await qc.invalidateQueries();
      router.push(`/app/transactions/${res.transaction_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Conversion failed.");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">Global Trade, Market &amp; HS Intelligence</h1>
        <p className="text-xs text-[#738091] mt-1">
          Source-backed destination readiness, non-binding HS classification research, and connected trade opportunities. Live UN Comtrade / bilateral duty feeds are not connected; uncertain items are flagged explicitly.
        </p>
      </div>

      {error && <div className="p-3 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">{error}</div>}

      <div className="flex flex-wrap gap-2 border-b border-[#E2E8ED] pb-2">
        {[
          { k: "research", label: `Market Research (${research.length})` },
          { k: "hs", label: `HS Code Assistant & Catalog (${products.length})` },
          { k: "opportunities", label: `Trade Opportunities (${opportunities.length})` },
        ].map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k as any)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold ${tab === t.k ? "bg-[#14283D] text-white" : "bg-white border border-[#E2E8ED] text-[#233244]"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "research" && (
        <div className="space-y-6">
          {canWrite && (
            <form onSubmit={handleResearch} className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card grid sm:grid-cols-4 gap-3 text-xs">
              <input required value={mrProduct} onChange={(e) => setMrProduct(e.target.value)} placeholder="Product (e.g. Ceramic tiles, SS Flanges)" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
              <input required value={mrTarget} onChange={(e) => setMrTarget(e.target.value)} placeholder="Target Country (e.g. United States)" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
              <select value={mrDirection} onChange={(e) => setMrDirection(e.target.value as any)} className="px-3 py-2 rounded-lg border border-[#E2E8ED] bg-white">
                <option value="export">Export from India</option>
                <option value="import">Import to India</option>
              </select>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#168C85] text-white font-bold flex items-center justify-center gap-1.5">
                <Globe2 className="w-4 h-4" /> Save Market Research
              </button>
            </form>
          )}

          <div className="space-y-4">
            {research.length === 0 ? (
              <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">No market research assessments saved yet.</div>
            ) : (
              research.map((r) => (
                <div key={r.id} className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#14283D]">
                      {r.product_name} · {r.origin_country} → {r.target_country} ({r.trade_direction.toUpperCase()})
                    </h2>
                    <span className="px-2 py-0.5 rounded bg-[#D69B36]/15 text-[#9C6812] font-mono text-[10px] font-bold">
                      HS CANDIDATE: {r.hs_code || "UNCLASSIFIED"} · REQUIRES VERIFICATION
                    </span>
                  </div>
                  <div className="grid md:grid-cols-2 gap-3">
                    {(r.requirements_checklist || []).map((c: any) => (
                      <div key={c.requirement} className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED]">
                        <p className="font-bold text-[#14283D]">{c.requirement}</p>
                        <p className="text-[#738091] mt-1">{c.why_applies}</p>
                        <p className="text-[11px] font-mono text-[#168C85] mt-1">Source: {c.source} · {c.last_updated}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-[#8A5B0C] bg-[#D69B36]/10 border border-[#D69B36]/25 p-2.5 rounded-lg">
                    <strong>Data Limitations:</strong> {r.data_limitations}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "hs" && (
        <div className="space-y-6">
          <form onSubmit={handleHsLookup} className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-3 text-xs">
            <h2 className="text-sm font-bold text-[#14283D] flex items-center gap-2">
              <PackageSearch className="w-4 h-4 text-[#168C85]" />
              HS Classification Research Assistant (Indicative Only)
            </h2>
            <div className="grid sm:grid-cols-4 gap-3">
              <input required value={hsName} onChange={(e) => setHsName(e.target.value)} placeholder="Product Name *" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
              <input value={hsMaterial} onChange={(e) => setHsMaterial(e.target.value)} placeholder="Material (e.g. SS 316L, Ceramic)" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
              <input value={hsUsage} onChange={(e) => setHsUsage(e.target.value)} placeholder="End Use (e.g. Piping, Flooring)" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#14283D] text-white font-bold flex items-center justify-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> Lookup Candidates
              </button>
            </div>
          </form>

          {hsResult && (
            <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-3 text-xs">
              <p className="text-[11px] font-semibold text-[#8A5B0C] bg-[#D69B36]/10 p-2.5 rounded-lg">{hsResult.disclaimer}</p>
              {(hsResult.candidates || []).map((c: any) => (
                <div key={c.candidate_code} className="p-4 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-mono font-bold text-sm text-[#168C85]">{c.candidate_code} — {c.description}</p>
                    <p className="text-[#233244] mt-1">{c.reasoning}</p>
                    <p className="text-[11px] text-[#738091] mt-1">
                      Required before CHA filing: {(c.information_required || []).join("; ")}
                    </p>
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => void handleSaveProductFromHS(c.candidate_code, c.reasoning)}
                      className="px-3.5 py-2 rounded-lg bg-[#168C85] text-white font-bold shrink-0"
                    >
                      Save to Product Catalog
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-2 text-xs">
            <h3 className="text-sm font-bold text-[#14283D]">Saved Product Catalog ({products.length})</h3>
            {products.length === 0 ? (
              <p className="text-[#738091]">No products saved yet.</p>
            ) : (
              products.map((p) => (
                <div key={p.id} className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED] flex justify-between">
                  <div>
                    <p className="font-bold text-[#14283D]">{p.name}</p>
                    <p className="text-[#738091]">{p.material || "—"} · {p.usage || "—"}</p>
                  </div>
                  <span className="font-mono font-bold text-[#168C85]">{p.hs_code_candidate || "UNCLASSIFIED"}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "opportunities" && (
        <div className="space-y-6">
          {canWrite && (
            <form onSubmit={handleCreateOpp} className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card grid sm:grid-cols-4 gap-3 text-xs">
              <input required value={oppTitle} onChange={(e) => setOppTitle(e.target.value)} placeholder="Opportunity Title *" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
              <input required value={oppCountry} onChange={(e) => setOppCountry(e.target.value)} placeholder="Target Market" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
              <input type="number" step="0.01" value={oppValue} onChange={(e) => setOppValue(e.target.value)} placeholder="Est. Value (USD)" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#168C85] text-white font-bold">Add Opportunity</button>
            </form>
          )}
          <div className="space-y-3">
            {opportunities.map((o) => (
              <div key={o.id} className="bg-white border border-[#E2E8ED] rounded-xl p-4 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <p className="text-sm font-bold text-[#14283D]">{o.title}</p>
                  <p className="text-[#738091] mt-0.5">{o.origin_country} → {o.target_country} · Stage: <strong className="uppercase">{o.stage}</strong> · {o.estimated_value ? `${o.currency} ${o.estimated_value.toLocaleString()}` : "Value unset"}</p>
                </div>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => void handleConvertOpp(o.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14283D] text-white font-semibold"
                  >
                    {o.linked_transaction_id ? "Open Linked Transaction" : "Convert to Trade Transaction"}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
