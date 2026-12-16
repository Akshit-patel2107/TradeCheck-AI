"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Globe2, PackageSearch, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  accentBtnCls,
  AppPageHeader,
  BannerAlert,
  EmptyState,
  inputCls,
  primaryBtnCls,
  selectCls,
  SurfaceCard,
} from "@/components/app/ui";

export default function TradeIntelligencePage() {
  const { activeOrg } = useAuth();
  const canWrite = activeOrg?.role !== "viewer";
  const router = useRouter();
  const qc = useQueryClient();

  const [tab, setTab] = useState<"research" | "hs" | "opportunities">("research");
  const [error, setError] = useState<string | null>(null);

  const [mrProduct, setMrProduct] = useState("");
  const [mrTarget, setMrTarget] = useState("United States");
  const [mrDirection, setMrDirection] = useState<"export" | "import">("export");

  const [hsName, setHsName] = useState("");
  const [hsMaterial, setHsMaterial] = useState("");
  const [hsUsage, setHsUsage] = useState("");
  const [hsResult, setHsResult] = useState<any>(null);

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
      const res = await apiFetch<{ transaction_id: string }>(`/opportunities/${oppId}/convert-to-transaction`, {
        method: "POST",
      });
      await qc.invalidateQueries();
      router.push(`/app/transactions/${res.transaction_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Conversion failed.");
    }
  };

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Market & HS Engine"
        title="Global Trade, Market & HS Intelligence"
        description="Source-backed destination readiness, non-binding HS classification research, and trade opportunities. Live bilateral tariff feeds are not connected; uncertain entries are flagged explicitly."
      />

      {error && <BannerAlert tone="error">{error}</BannerAlert>}

      {/* Segmented Tabs */}
      <div className="inline-flex flex-wrap gap-1.5 rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
        {[
          { k: "research", label: `Market Research (${research.length})` },
          { k: "hs", label: `HS Code Assistant & Catalog (${products.length})` },
          { k: "opportunities", label: `Trade Opportunities (${opportunities.length})` },
        ].map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k as any)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
              tab === t.k
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "research" && (
        <div className="space-y-5">
          {canWrite && (
            <SurfaceCard title="Create Corridor Readiness Assessment">
              <form onSubmit={handleResearch} className="grid sm:grid-cols-4 gap-3 text-xs">
                <input
                  required
                  value={mrProduct}
                  onChange={(e) => setMrProduct(e.target.value)}
                  placeholder="Product (e.g. Ceramic tiles, SS Flanges)"
                  className={inputCls}
                />
                <input
                  required
                  value={mrTarget}
                  onChange={(e) => setMrTarget(e.target.value)}
                  placeholder="Target Country (e.g. United States)"
                  className={inputCls}
                />
                <select value={mrDirection} onChange={(e) => setMrDirection(e.target.value as any)} className={selectCls}>
                  <option value="export">Export from India</option>
                  <option value="import">Import to India</option>
                </select>
                <button type="submit" className={accentBtnCls}>
                  <Globe2 className="w-3.5 h-3.5" /> Save Market Research
                </button>
              </form>
            </SurfaceCard>
          )}

          <div className="space-y-4">
            {research.length === 0 ? (
              <SurfaceCard>
                <EmptyState
                  icon={Globe2}
                  title="No market research assessments saved"
                  description="Enter a product and destination country above to generate an evidence-backed readiness checklist."
                />
              </SurfaceCard>
            ) : (
              research.map((r) => (
                <SurfaceCard key={r.id}>
                  <div className="space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-slate-900">
                        {r.product_name} · {r.origin_country} → {r.target_country} ({r.trade_direction.toUpperCase()})
                      </h2>
                      <span className="px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 font-mono text-[10px] font-semibold">
                        HS CANDIDATE: {r.hs_code || "UNCLASSIFIED"} · REQUIRES VERIFICATION
                      </span>
                    </div>
                    <div className="grid md:grid-cols-2 gap-3">
                      {(r.requirements_checklist || []).map((c: any) => (
                        <div key={c.requirement} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                          <p className="font-semibold text-slate-900">{c.requirement}</p>
                          <p className="text-slate-600 mt-1 leading-relaxed">{c.why_applies}</p>
                          <p className="text-[11px] font-mono text-teal-700 mt-1.5">
                            Source: {c.source} · {c.last_updated}
                          </p>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200/80 p-3 rounded-lg">
                      <strong>Data Limitations:</strong> {r.data_limitations}
                    </p>
                  </div>
                </SurfaceCard>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "hs" && (
        <div className="space-y-5">
          <SurfaceCard
            title={
              <span className="inline-flex items-center gap-2">
                <PackageSearch className="w-4 h-4 text-teal-600" />
                HS Classification Research Assistant (Indicative Only)
              </span>
            }
          >
            <form onSubmit={handleHsLookup} className="grid sm:grid-cols-4 gap-3 text-xs">
              <input
                required
                value={hsName}
                onChange={(e) => setHsName(e.target.value)}
                placeholder="Product Name *"
                className={inputCls}
              />
              <input
                value={hsMaterial}
                onChange={(e) => setHsMaterial(e.target.value)}
                placeholder="Material (e.g. SS 316L, Ceramic)"
                className={inputCls}
              />
              <input
                value={hsUsage}
                onChange={(e) => setHsUsage(e.target.value)}
                placeholder="End Use (e.g. Piping, Flooring)"
                className={inputCls}
              />
              <button type="submit" className={primaryBtnCls}>
                <Sparkles className="w-3.5 h-3.5 text-teal-400" /> Lookup Candidates
              </button>
            </form>
          </SurfaceCard>

          {hsResult && (
            <SurfaceCard title="Candidate HS Classifications">
              <div className="space-y-3 text-xs">
                <p className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200/80 p-3 rounded-lg">
                  {hsResult.disclaimer}
                </p>
                {(hsResult.candidates || []).map((c: any) => (
                  <div
                    key={c.candidate_code}
                    className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-mono font-semibold text-sm text-teal-700">
                        {c.candidate_code} — {c.description}
                      </p>
                      <p className="text-slate-700 mt-1">{c.reasoning}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Required before CHA filing: {(c.information_required || []).join("; ")}
                      </p>
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => void handleSaveProductFromHS(c.candidate_code, c.reasoning)}
                        className={`${accentBtnCls} shrink-0`}
                      >
                        Save to Product Catalog
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </SurfaceCard>
          )}

          <SurfaceCard title={`Saved Product Catalog (${products.length})`} noPadding>
            {products.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">No products saved yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {products.map((p) => (
                  <div key={p.id} className="px-5 py-3.5 flex items-center justify-between text-xs hover:bg-slate-50/70">
                    <div>
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="text-slate-500 mt-0.5">
                        {p.material || "—"} · {p.usage || "—"}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-md">
                      {p.hs_code_candidate || "UNCLASSIFIED"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {tab === "opportunities" && (
        <div className="space-y-5">
          {canWrite && (
            <SurfaceCard title="Log New Trade Opportunity">
              <form onSubmit={handleCreateOpp} className="grid sm:grid-cols-4 gap-3 text-xs">
                <input
                  required
                  value={oppTitle}
                  onChange={(e) => setOppTitle(e.target.value)}
                  placeholder="Opportunity Title *"
                  className={inputCls}
                />
                <input
                  required
                  value={oppCountry}
                  onChange={(e) => setOppCountry(e.target.value)}
                  placeholder="Target Market"
                  className={inputCls}
                />
                <input
                  type="number"
                  step="0.01"
                  value={oppValue}
                  onChange={(e) => setOppValue(e.target.value)}
                  placeholder="Est. Value (USD)"
                  className={`${inputCls} font-mono`}
                />
                <button type="submit" className={accentBtnCls}>
                  Add Opportunity
                </button>
              </form>
            </SurfaceCard>
          )}

          <div className="space-y-3">
            {opportunities.length === 0 ? (
              <SurfaceCard>
                <EmptyState
                  icon={Globe2}
                  title="No opportunities logged"
                  description="Capture target export corridors above and convert qualified leads directly into trade transactions."
                />
              </SurfaceCard>
            ) : (
              opportunities.map((o) => (
                <SurfaceCard key={o.id}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{o.title}</p>
                      <p className="text-slate-500 mt-1">
                        {o.origin_country} → {o.target_country} · Stage:{" "}
                        <strong className="uppercase text-slate-800">{o.stage}</strong> ·{" "}
                        <span className="font-mono">
                          {o.estimated_value ? `${o.currency} ${o.estimated_value.toLocaleString()}` : "Value unset"}
                        </span>
                      </p>
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => void handleConvertOpp(o.id)}
                        className={primaryBtnCls}
                      >
                        {o.linked_transaction_id ? "Open Linked Transaction" : "Convert to Trade Transaction"}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </SurfaceCard>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
