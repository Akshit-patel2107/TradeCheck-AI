"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Globe2, PackageSearch, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { InfoPanel } from "@/components/app/InfoPanel";
import {
  accentBtnCls,
  BannerAlert,
  EmptyState,
  inputCls,
  ListPageHeader,
  primaryBtnCls,
  selectCls,
  SurfaceCard,
} from "@/components/app/ui";

export default function TradeIntelligencePage() {
  const { activeOrg, user } = useAuth();
  const canWrite = activeOrg?.role !== "viewer";
  const router = useRouter();
  const qc = useQueryClient();

  const [tab, setTab] = useState<"research" | "hs" | "opportunities">("research");
  const [error, setError] = useState<string | null>(null);
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);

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
    <div className="flex -mx-4 -mt-4 -mb-28 md:-mb-24 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8 min-h-[calc(100dvh-6rem)] items-stretch">
      <div className="flex-1 min-w-0 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-24 space-y-5">
        <ListPageHeader
          breadcrumb="Trade & HS Intel"
          title="Trade & HS Intel"
          description="Source-backed destination readiness, non-binding HS classification research, and trade opportunities."
          onOpenMobileInfo={() => setMobileInfoOpen(true)}
          primaryAction={
            <Link href="/app/opportunity-map" className={primaryBtnCls}>
              <Globe2 className="w-3.5 h-3.5 text-[var(--tc-teal-bright)]" />
              3D Global Opportunity Map
            </Link>
          }
        />

        {error && <BannerAlert tone="error">{error}</BannerAlert>}

        <div className="flex flex-wrap gap-2">
          {[
            { k: "research", label: `Market Research (${research.length})` },
            { k: "hs", label: `HS Code Assistant & Catalog (${products.length})` },
            { k: "opportunities", label: `Trade Opportunities (${opportunities.length})` },
          ].map((t) => (
            <button
              key={t.k}
              type="button"
              onClick={() => setTab(t.k as any)}
              className={`tc-chip px-4 py-1.5 text-xs font-medium border transition-colors ${
                tab === t.k
                  ? "bg-[var(--tc-navy)] text-white border-[var(--tc-navy)]"
                  : "bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] border-[var(--tc-border)] hover:text-[var(--tc-ink)]"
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
                  <input required value={mrProduct} onChange={(e) => setMrProduct(e.target.value)} placeholder="Product (e.g. Ceramic tiles, SS Flanges)" className={inputCls} />
                  <input required value={mrTarget} onChange={(e) => setMrTarget(e.target.value)} placeholder="Target Country (e.g. United States)" className={inputCls} />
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
                        <h2 className="text-sm font-semibold text-[var(--tc-ink)]">
                          {r.product_name} · {r.origin_country} → {r.target_country} ({r.trade_direction.toUpperCase()})
                        </h2>
                        <span className="tc-chip px-2.5 py-0.5 bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 text-[#9C6812] font-mono text-[10px] font-semibold">
                          HS CANDIDATE: {r.hs_code || "UNCLASSIFIED"} · REQUIRES VERIFICATION
                        </span>
                      </div>
                      <div className="grid md:grid-cols-2 gap-3">
                        {(r.requirements_checklist || []).map((c: any) => (
                          <div key={c.requirement} className="p-3.5 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)]">
                            <p className="font-semibold text-[var(--tc-ink)]">{c.requirement}</p>
                            <p className="text-[var(--tc-ink-muted)] mt-1 leading-relaxed">{c.why_applies}</p>
                            <p className="text-[11px] font-mono text-[var(--tc-teal)] mt-1.5">
                              Source: {c.source} · {c.last_updated}
                            </p>
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] text-[#8A5B0C] bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 p-3 rounded-xl">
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
                  <PackageSearch className="w-4 h-4 text-[var(--tc-teal)]" />
                  HS Classification Research Assistant (Indicative Only)
                </span>
              }
            >
              <form onSubmit={handleHsLookup} className="grid sm:grid-cols-4 gap-3 text-xs">
                <input required value={hsName} onChange={(e) => setHsName(e.target.value)} placeholder="Product Name *" className={inputCls} />
                <input value={hsMaterial} onChange={(e) => setHsMaterial(e.target.value)} placeholder="Material (e.g. SS 316L, Ceramic)" className={inputCls} />
                <input value={hsUsage} onChange={(e) => setHsUsage(e.target.value)} placeholder="End Use (e.g. Piping, Flooring)" className={inputCls} />
                <button type="submit" className={primaryBtnCls}>
                  <Sparkles className="w-3.5 h-3.5 text-[var(--tc-teal-bright)]" /> Lookup Candidates
                </button>
              </form>
            </SurfaceCard>

            {hsResult && (
              <SurfaceCard title="Candidate HS Classifications">
                <div className="space-y-3 text-xs">
                  <p className="text-[11px] font-medium text-[#8A5B0C] bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 p-3 rounded-xl">
                    {hsResult.disclaimer}
                  </p>
                  {(hsResult.candidates || []).map((c: any) => (
                    <div
                      key={c.candidate_code}
                      className="p-4 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <p className="font-mono font-semibold text-sm text-[var(--tc-teal)]">
                          {c.candidate_code} — {c.description}
                        </p>
                        <p className="text-[var(--tc-ink-body)] mt-1">{c.reasoning}</p>
                        <p className="text-[11px] text-[var(--tc-ink-muted)] mt-1">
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
                <p className="p-6 text-xs text-[var(--tc-ink-muted)]">No products saved yet.</p>
              ) : (
                <div className="divide-y divide-[var(--tc-border)]">
                  {products.map((p) => (
                    <div key={p.id} className="px-5 py-3.5 flex items-center justify-between text-xs hover:bg-[var(--tc-surface-subtle)]/70">
                      <div>
                        <p className="font-semibold text-[var(--tc-ink)]">{p.name}</p>
                        <p className="text-[var(--tc-ink-muted)] mt-0.5">
                          {p.material || "—"} · {p.usage || "—"}
                        </p>
                      </div>
                      <span className="tc-chip font-mono font-semibold text-[var(--tc-teal)] bg-[var(--tc-teal-soft)] border border-[var(--tc-teal)]/25 px-2.5 py-0.5">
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
                  <input required value={oppTitle} onChange={(e) => setOppTitle(e.target.value)} placeholder="Opportunity Title *" className={inputCls} />
                  <input required value={oppCountry} onChange={(e) => setOppCountry(e.target.value)} placeholder="Target Market" className={inputCls} />
                  <input type="number" step="0.01" value={oppValue} onChange={(e) => setOppValue(e.target.value)} placeholder="Est. Value (USD)" className={`${inputCls} font-mono`} />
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
                  <SurfaceCard key={o.id} className="tc-card-lift">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="text-sm font-semibold text-[var(--tc-ink)]">{o.title}</p>
                        <p className="text-[var(--tc-ink-muted)] mt-1">
                          {o.origin_country} → {o.target_country} · Stage:{" "}
                          <strong className="uppercase text-[var(--tc-ink)]">{o.stage}</strong> ·{" "}
                          <span className="tabular-nums font-medium">
                            {o.estimated_value ? `${o.currency} ${o.estimated_value.toLocaleString()}` : "Value unset"}
                          </span>
                        </p>
                      </div>
                      {canWrite && (
                        <button type="button" onClick={() => void handleConvertOpp(o.id)} className={primaryBtnCls}>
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

      <InfoPanel
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
        usageCards={[
          {
            label: "Saved Market Reports",
            value: `${research.length}`,
            progressPct: Math.min(100, research.length * 20),
            tone: "teal",
          },
          {
            label: "Catalogued Products",
            value: `${products.length}`,
            progressPct: Math.min(100, products.length * 20),
            tone: "blue",
          },
        ]}
        properties={[
          { label: "Opportunities", value: `${opportunities.length}` },
          { label: "Owner", value: user?.full_name || activeOrg?.name || "Org Owner" },
        ]}
        tags={[
          { label: "HS Lookup", tone: "blue" },
          { label: "India EXIM", tone: "teal" },
        ]}
        links={[
          { label: "Compliance Registry", href: "/app/compliance", icon: "pin" },
          { label: "Buyers & Suppliers", href: "/app/counterparties", icon: "activity" },
        ]}
      />
    </div>
  );
}
