"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Plus, Search, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCurrency, formatDate, severityBadgeClass, statusBadgeClass } from "@/lib/utils";

interface TransactionRow {
  id: string;
  reference_code: string;
  title: string;
  trade_direction: string;
  buyer_name: string;
  seller_name: string;
  origin_country: string;
  destination_country: string;
  currency: string;
  declared_value?: number | null;
  incoterms?: string | null;
  document_count: number;
  open_discrepancies: number;
  verification_status: string;
  risk_level: string;
  is_demo: boolean;
  updated_at: string;
}

function TransactionsPageContent() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const { activeOrg } = useAuth();

  const canWrite = activeOrg?.role !== "viewer";
  const [search, setSearch] = useState(params.get("search") || "");
  const [dateFrom, setDateFrom] = useState("");
  const [sortBy, setSortBy] = useState("updated_at");
  const [modalOpen, setModalOpen] = useState(params.get("new") === "1");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = params.get("search");
    if (q !== null) setSearch(q);
    if (params.get("new") === "1" && canWrite) setModalOpen(true);
  }, [params, canWrite]);

  const [form, setForm] = useState({
    title: "",
    trade_direction: "export",
    seller_name: activeOrg?.name || "",
    buyer_name: "",
    origin_country: "India",
    destination_country: "Germany",
    currency: "USD",
    declared_value: "",
    incoterms: "CIF",
    port_of_loading: "Nhava Sheva, Mumbai",
    port_of_discharge: "",
    shipment_mode: "sea",
  });

  useEffect(() => {
    if (activeOrg?.name && !form.seller_name) {
      setForm((f) => ({ ...f, seller_name: activeOrg.name }));
    }
  }, [activeOrg?.name, form.seller_name]);

  const { data: rows = [], isLoading, isError, error: loadError } = useQuery<TransactionRow[]>({
    queryKey: ["transactions-list", activeOrg?.id, search, dateFrom, sortBy],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (dateFrom) qs.set("date_from", dateFrom);
      qs.set("sort_by", sortBy);
      return apiFetch<TransactionRow[]>(`/transactions?${qs.toString()}`);
    },
    enabled: Boolean(activeOrg),
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const created = await apiFetch<TransactionRow>("/transactions", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          declared_value: form.declared_value ? Number(form.declared_value) : null,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["transactions-list"] });
      setModalOpen(false);
      router.push(`/app/transactions/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create transaction.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#14283D]">Trade Transactions</h1>
          <p className="text-xs text-[#738091] mt-1">Manage shipments, linked documents, cross-document verification, and reports.</p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#168C85] hover:bg-[#106F69] text-white text-xs font-bold"
          >
            <Plus className="w-4 h-4" />
            New Transaction
          </button>
        )}
      </div>

      {isError && (
        <div className="p-3.5 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          {loadError instanceof Error ? loadError.message : "Failed to load transactions."}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-[#E2E8ED] rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#738091] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference, buyer, seller, country..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#E2E8ED] text-xs"
          />
        </div>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#E2E8ED] text-xs"
          aria-label="Filter from date"
        />
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#E2E8ED] text-xs bg-white"
        >
          <option value="updated_at">Sort: Last Updated</option>
          <option value="created_at">Sort: Created Date</option>
          <option value="reference_code">Sort: Reference</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F7F8] text-[#738091] font-semibold border-b border-[#E2E8ED]">
              <tr>
                <th className="px-4 py-3">Ref &amp; Title</th>
                <th className="px-4 py-3">Parties</th>
                <th className="px-4 py-3">Corridor &amp; Terms</th>
                <th className="px-4 py-3">Value</th>
                <th className="px-4 py-3">Docs / Findings</th>
                <th className="px-4 py-3">Status &amp; Risk</th>
                <th className="px-4 py-3 text-right">Workspace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8ED]">
              {isLoading ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-[#738091]">Loading transactions...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-[#738091]">No transactions yet. Click &quot;New Transaction&quot; to begin.</td></tr>
              ) : (
                rows.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#F5F7F8]/70">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#14283D]">{tx.reference_code}</span>
                        {tx.is_demo && (
                          <span className="px-1.5 py-0.5 rounded bg-[#D69B36]/15 text-[#9C6812] text-[10px] font-bold">
                            SYNTHETIC DEMO
                          </span>
                        )}
                      </div>
                      <p className="text-[#233244] font-medium mt-0.5">{tx.title}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-[#14283D]">{tx.seller_name}</p>
                      <p className="text-[#738091]">→ {tx.buyer_name}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p>{tx.origin_country} → {tx.destination_country}</p>
                      <p className="text-[#738091]">{tx.incoterms || "—"} · {tx.trade_direction.toUpperCase()}</p>
                    </td>
                    <td className="px-4 py-3.5 font-mono">{formatCurrency(tx.declared_value, tx.currency)}</td>
                    <td className="px-4 py-3.5 font-mono">
                      {tx.document_count} docs · {tx.open_discrepancies} findings
                    </td>
                    <td className="px-4 py-3.5 space-y-1">
                      <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-semibold ${statusBadgeClass(tx.verification_status)}`}>
                        {tx.verification_status.replace(/_/g, " ")}
                      </span>
                      <span className={`inline-block ml-1 px-2 py-0.5 rounded border text-[10px] font-bold ${severityBadgeClass(tx.risk_level)}`}>
                        {tx.risk_level}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Link
                        href={`/app/transactions/${tx.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#14283D] text-white text-[11px] font-semibold hover:bg-[#203B56]"
                      >
                        Open
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Transaction Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#14283D]/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full border border-[#E2E8ED] shadow-2xl overflow-hidden">
            <div className="bg-[#14283D] text-white px-6 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold">Create New Trade Transaction</h3>
              <button type="button" onClick={() => setModalOpen(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4 text-xs">
              {error && <div className="p-3 rounded bg-[#C84F55]/10 text-[#C84F55]">{error}</div>}
              <div>
                <label className="block font-semibold mb-1">Shipment / Transaction Title *</label>
                <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED]" placeholder="Stainless Steel Flanges — Pune to Hamburg" />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Exporter / Seller *</label>
                  <input required value={form.seller_name} onChange={(e) => setForm({ ...form, seller_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED]" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Importer / Buyer *</label>
                  <input required value={form.buyer_name} onChange={(e) => setForm({ ...form, buyer_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED]" placeholder="RheinMetallik GmbH" />
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Direction</label>
                  <select value={form.trade_direction} onChange={(e) => setForm({ ...form, trade_direction: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED] bg-white">
                    <option value="export">Export</option>
                    <option value="import">Import</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Origin Country *</label>
                  <input required value={form.origin_country} onChange={(e) => setForm({ ...form, origin_country: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED]" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Destination Country *</label>
                  <input required value={form.destination_country} onChange={(e) => setForm({ ...form, destination_country: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED]" />
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Currency</label>
                  <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED] bg-white">
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="INR">INR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Declared Value</label>
                  <input type="number" step="0.01" value={form.declared_value} onChange={(e) => setForm({ ...form, declared_value: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED]" placeholder="48500" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Incoterms</label>
                  <select value={form.incoterms} onChange={(e) => setForm({ ...form, incoterms: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED] bg-white">
                    <option>FOB</option><option>CIF</option><option>EXW</option><option>FCA</option><option>CFR</option><option>DAP</option><option>DDP</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg border border-[#E2E8ED] font-semibold">Cancel</button>
                <button type="submit" disabled={creating} className="px-5 py-2 rounded-lg bg-[#168C85] text-white font-bold">
                  {creating ? "Creating..." : "Create Workspace"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-xs text-[#738091]">Loading transactions...</div>}>
      <TransactionsPageContent />
    </Suspense>
  );
}
