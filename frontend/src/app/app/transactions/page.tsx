"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, FolderKanban, Plus, Search, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCurrency, severityBadgeClass, statusBadgeClass } from "@/lib/utils";
import {
  accentBtnCls,
  AppPageHeader,
  BannerAlert,
  EmptyState,
  inputCls,
  secondaryBtnCls,
  selectCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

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
      <AppPageHeader
        eyebrow="Trade Ledger"
        title="Trade Transactions"
        description="Manage shipments, linked documents, cross-document verification runs, LC checklists, and audit reports."
        actions={
          canWrite && (
            <button type="button" onClick={() => setModalOpen(true)} className={accentBtnCls}>
              <Plus className="w-3.5 h-3.5" />
              New Transaction
            </button>
          )
        }
      />

      {isError && (
        <BannerAlert tone="error">
          {loadError instanceof Error ? loadError.message : "Failed to load transactions."}
        </BannerAlert>
      )}

      {/* Filter Bar */}
      <SurfaceCard bodyClassName="p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, buyer, seller, country..."
              className={`${inputCls} pl-8`}
            />
          </div>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className={`${inputCls} w-auto`}
            aria-label="Filter from date"
          />
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className={selectCls}>
            <option value="updated_at">Sort: Last Updated</option>
            <option value="created_at">Sort: Created Date</option>
            <option value="reference_code">Sort: Reference</option>
          </select>
        </div>
      </SurfaceCard>

      {/* Transactions Table */}
      <SurfaceCard noPadding>
        {isLoading ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No trade transactions yet"
            description="Create a new trade transaction workspace to upload shipping documents and verify compliance."
            action={
              canWrite && (
                <button type="button" onClick={() => setModalOpen(true)} className={accentBtnCls}>
                  <Plus className="w-3.5 h-3.5" />
                  New Transaction
                </button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/90 text-slate-500 font-medium border-b border-slate-200/80">
                <tr>
                  <th className="px-5 py-3">Ref &amp; Title</th>
                  <th className="px-4 py-3">Parties</th>
                  <th className="px-4 py-3">Corridor &amp; Terms</th>
                  <th className="px-4 py-3 text-right">Value</th>
                  <th className="px-4 py-3 text-right">Docs / Findings</th>
                  <th className="px-4 py-3">Status &amp; Risk</th>
                  <th className="px-5 py-3 text-right">Workspace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/app/transactions/${tx.id}`}
                          className="font-mono font-semibold text-slate-900 hover:text-teal-700"
                        >
                          {tx.reference_code}
                        </Link>
                        {tx.is_demo && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                            SYNTHETIC DEMO
                          </span>
                        )}
                      </div>
                      <p className="text-slate-700 font-medium mt-0.5">{tx.title}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-900">{tx.seller_name}</p>
                      <p className="text-[11px] text-slate-500">→ {tx.buyer_name}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="text-slate-800">
                        {tx.origin_country} → {tx.destination_country}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {tx.incoterms || "—"} · {tx.trade_direction.toUpperCase()}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {formatCurrency(tx.declared_value, tx.currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {tx.document_count} docs · {tx.open_discrepancies} findings
                    </td>
                    <td className="px-4 py-3.5 space-x-1 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-semibold capitalize ${statusBadgeClass(
                          tx.verification_status
                        )}`}
                      >
                        {tx.verification_status.replace(/_/g, " ")}
                      </span>
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${severityBadgeClass(
                          tx.risk_level
                        )}`}
                      >
                        {tx.risk_level}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link
                        href={`/app/transactions/${tx.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0A1A3A] text-white text-[11px] font-semibold hover:bg-[#132B59] transition-colors"
                      >
                        Open
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SurfaceCard>

      {/* Create Transaction Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="tc-enter bg-white rounded-2xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden">
            <div className="border-b border-slate-100 bg-slate-50/70 px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Create New Trade Transaction</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Configure counterparty corridor, Incoterms, and declared invoice baseline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4 text-xs">
              {error && <BannerAlert tone="error">{error}</BannerAlert>}
              <div>
                <label className="block font-medium text-slate-700 mb-1">Shipment / Transaction Title *</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className={inputCls}
                  placeholder="Stainless Steel Flanges — Pune to Hamburg"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Exporter / Seller *</label>
                  <input
                    required
                    value={form.seller_name}
                    onChange={(e) => setForm({ ...form, seller_name: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Importer / Buyer *</label>
                  <input
                    required
                    value={form.buyer_name}
                    onChange={(e) => setForm({ ...form, buyer_name: e.target.value })}
                    className={inputCls}
                    placeholder="RheinMetallik GmbH"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Direction</label>
                  <select
                    value={form.trade_direction}
                    onChange={(e) => setForm({ ...form, trade_direction: e.target.value })}
                    className={`${selectCls} w-full`}
                  >
                    <option value="export">Export</option>
                    <option value="import">Import</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Origin Country *</label>
                  <input
                    required
                    value={form.origin_country}
                    onChange={(e) => setForm({ ...form, origin_country: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Destination Country *</label>
                  <input
                    required
                    value={form.destination_country}
                    onChange={(e) => setForm({ ...form, destination_country: e.target.value })}
                    className={inputCls}
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Currency</label>
                  <select
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value })}
                    className={`${selectCls} w-full`}
                  >
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="INR">INR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Declared Value</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.declared_value}
                    onChange={(e) => setForm({ ...form, declared_value: e.target.value })}
                    className={`${inputCls} font-mono`}
                    placeholder="48500"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Incoterms</label>
                  <select
                    value={form.incoterms}
                    onChange={(e) => setForm({ ...form, incoterms: e.target.value })}
                    className={`${selectCls} w-full`}
                  >
                    <option>FOB</option>
                    <option>CIF</option>
                    <option>EXW</option>
                    <option>FCA</option>
                    <option>CFR</option>
                    <option>DAP</option>
                    <option>DDP</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setModalOpen(false)} className={secondaryBtnCls}>
                  Cancel
                </button>
                <button type="submit" disabled={creating} className={accentBtnCls}>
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
    <Suspense fallback={<SkeletonRows rows={5} />}>
      <TransactionsPageContent />
    </Suspense>
  );
}
