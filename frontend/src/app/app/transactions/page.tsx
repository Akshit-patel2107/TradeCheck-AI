"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Filter, FolderKanban, LayoutGrid, List, Plus, Search, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCurrency, formatDate, severityBadgeClass, statusBadgeClass } from "@/lib/utils";
import { InfoPanel } from "@/components/app/InfoPanel";
import {
  accentBtnCls,
  BannerAlert,
  EmptyState,
  FolderGridCard,
  inputCls,
  ListPageHeader,
  primaryBtnCls,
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

const STATUS_PILLS = [
  { key: "", label: "All" },
  { key: "verified_ready", label: "Verified" },
  { key: "action_required", label: "Discrepancies" },
  { key: "review_required", label: "Needs Review" },
  { key: "pending", label: "Pending" },
];

function TransactionsPageContent() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const { activeOrg, user } = useAuth();

  const canWrite = activeOrg?.role !== "viewer";
  const [search, setSearch] = useState(params.get("search") || "");
  const [statusPill, setStatusPill] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);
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

  const filteredRows = statusPill ? rows.filter((r) => r.verification_status === statusPill) : rows;
  const selectedTx = filteredRows.find((r) => r.id === selectedId) || filteredRows[0] || null;

  const verifiedCount = rows.filter((r) => r.verification_status === "verified_ready").length;
  const totalDocs = rows.reduce((acc, r) => acc + (r.document_count || 0), 0);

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
    <div className="flex -mx-4 -mt-4 -mb-28 md:-mb-24 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8 min-h-[calc(100dvh-6rem)] items-stretch">
      {/* Main Library Column */}
      <div className="flex-1 min-w-0 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-24 space-y-5">
        <ListPageHeader
          breadcrumb="Transactions"
          title="Trade Transactions"
          description="Manage shipments, linked documents, cross-document verification, and compliance reports."
          onOpenMobileInfo={() => setMobileInfoOpen(true)}
          primaryAction={
            canWrite && (
              <button type="button" onClick={() => setModalOpen(true)} className={primaryBtnCls}>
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

        {/* Search + Filter + View Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-[var(--tc-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, buyer, seller, country..."
              className={`${inputCls} pl-10 text-xs`}
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              className={secondaryBtnCls}
            >
              <Filter className="w-3.5 h-3.5" />
              Filter
            </button>
            <div className="inline-flex h-10 items-center rounded-[12px] border border-[var(--tc-border)] bg-[var(--tc-surface)] p-1">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                aria-label="Folder grid view"
                className={`inline-flex h-8 w-8 items-center justify-center rounded-[9px] transition-colors ${
                  viewMode === "grid"
                    ? "bg-[var(--tc-navy)] text-white"
                    : "text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)]"
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                aria-label="Table view"
                className={`inline-flex h-8 w-8 items-center justify-center rounded-[9px] transition-colors ${
                  viewMode === "table"
                    ? "bg-[var(--tc-navy)] text-white"
                    : "text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)]"
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Status Pill Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {STATUS_PILLS.map((pill) => {
            const active = statusPill === pill.key;
            return (
              <button
                key={pill.label}
                type="button"
                onClick={() => setStatusPill(pill.key)}
                className={`tc-chip px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                  active
                    ? "bg-[var(--tc-navy)] text-white border-[var(--tc-navy)]"
                    : "bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] border-[var(--tc-border)] hover:text-[var(--tc-ink)]"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Expandable Date & Sort Drawer */}
        {filterOpen && (
          <div className="tc-card p-4 flex flex-wrap items-center gap-3">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className={`${inputCls} w-auto py-1.5 text-xs`}
              aria-label="Filter from date"
            />
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className={`${selectCls} py-1.5 text-xs`}>
              <option value="updated_at">Sort: Last Updated</option>
              <option value="created_at">Sort: Created Date</option>
              <option value="reference_code">Sort: Reference</option>
            </select>
          </div>
        )}

        {/* Content: 3x2 Folder Grid OR Table View */}
        {isLoading ? (
          <SurfaceCard noPadding>
            <SkeletonRows rows={5} />
          </SurfaceCard>
        ) : filteredRows.length === 0 ? (
          <SurfaceCard>
            <EmptyState
              icon={FolderKanban}
              title="No trade transactions found"
              description="Create a new trade transaction workspace or clear active filters."
              action={
                canWrite && (
                  <button type="button" onClick={() => setModalOpen(true)} className={accentBtnCls}>
                    <Plus className="w-3.5 h-3.5" />
                    New Transaction
                  </button>
                )
              }
            />
          </SurfaceCard>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
            {filteredRows.map((tx) => {
              const isSelected = selectedTx?.id === tx.id;
              return (
                <div key={tx.id} className="flex flex-col space-y-2 min-w-0">
                  <FolderGridCard
                    selected={isSelected}
                    title={tx.title}
                    countLabel={`${tx.document_count} docs · ${tx.open_discrepancies} findings`}
                    metaLabel={formatCurrency(tx.declared_value, tx.currency)}
                    previewText={`${tx.seller_name} → ${tx.buyer_name} (${tx.origin_country} → ${tx.destination_country})`}
                    badge={
                      <span title={tx.reference_code} className="block truncate font-mono text-[10px] font-semibold opacity-90">
                        {tx.reference_code}
                      </span>
                    }
                    onClick={() => setSelectedId(tx.id)}
                  />
                  <div className="flex items-center justify-between gap-2 px-1 min-w-0">
                    <span
                      className={`tc-chip inline-flex px-2.5 py-0.5 border text-[10px] font-semibold capitalize ${statusBadgeClass(
                        tx.verification_status
                      )}`}
                    >
                      {tx.verification_status.replace(/_/g, " ")}
                    </span>
                    <Link
                      href={`/app/transactions/${tx.id}`}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-[var(--tc-teal)] hover:underline"
                    >
                      Open Workspace <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <SurfaceCard noPadding>
            <div className="tc-table-wrap">
              <table className="tc-table w-full min-w-[820px] text-left text-xs">
                <thead className="text-[var(--tc-ink-muted)] font-medium">
                  <tr>
                    <th className="px-5 py-3.5">Ref &amp; Title</th>
                    <th className="px-4 py-3.5">Parties</th>
                    <th className="px-4 py-3.5">Corridor &amp; Terms</th>
                    <th className="px-4 py-3.5 text-right">Value</th>
                    <th className="px-4 py-3.5 text-right">Docs / Findings</th>
                    <th className="px-4 py-3.5">Status &amp; Risk</th>
                    <th className="px-5 py-3.5 text-right">Workspace</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--tc-border)]">
                  {filteredRows.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[var(--tc-surface-subtle)]/70 transition-colors">
                      <td className="px-5 py-3.5 max-w-[240px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <Link
                            href={`/app/transactions/${tx.id}`}
                            title={tx.reference_code}
                            className="truncate font-mono font-semibold text-[var(--tc-ink)] hover:text-[var(--tc-teal)]"
                          >
                            {tx.reference_code}
                          </Link>
                          {tx.is_demo && (
                            <span className="tc-chip px-2 py-0.5 bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 text-[#8A5B0C] text-[10px] font-semibold">
                              DEMO
                            </span>
                          )}
                        </div>
                        <p title={tx.title} className="truncate text-[var(--tc-ink-body)] font-medium mt-0.5">
                          {tx.title}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 max-w-[220px]">
                        <p title={tx.seller_name} className="truncate font-semibold text-[var(--tc-ink)]">
                          {tx.seller_name}
                        </p>
                        <p title={tx.buyer_name} className="truncate text-[11px] text-[var(--tc-ink-muted)]">
                          → {tx.buyer_name}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <p className="text-[var(--tc-ink-body)]">
                          {tx.origin_country} → {tx.destination_country}
                        </p>
                        <p className="text-[11px] text-[var(--tc-ink-muted)] font-mono">
                          {tx.incoterms || "—"} · {tx.trade_direction.toUpperCase()}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-semibold text-[var(--tc-ink)] whitespace-nowrap">
                        {formatCurrency(tx.declared_value, tx.currency)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[var(--tc-ink-muted)] whitespace-nowrap">
                        {tx.document_count} docs · {tx.open_discrepancies} findings
                      </td>
                      <td className="px-4 py-3.5 space-x-1.5 whitespace-nowrap">
                        <span
                          className={`tc-chip inline-flex px-2.5 py-0.5 border text-[10px] font-semibold capitalize ${statusBadgeClass(
                            tx.verification_status
                          )}`}
                        >
                          {tx.verification_status.replace(/_/g, " ")}
                        </span>
                        <span
                          className={`tc-chip inline-flex px-2 py-0.5 border text-[10px] font-semibold uppercase ${severityBadgeClass(
                            tx.risk_level
                          )}`}
                        >
                          {tx.risk_level}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <Link href={`/app/transactions/${tx.id}`} className={`${primaryBtnCls} min-h-[34px] py-1.5 px-3 text-[11px]`}>
                          Open
                          <ArrowRight className="w-3 h-3" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SurfaceCard>
        )}
      </div>

      {/* Ref 3 Right Info Panel */}
      <InfoPanel
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
        usageCards={[
          {
            label: "Verified Workspaces",
            value: `${verifiedCount} / ${rows.length}`,
            progressPct: rows.length > 0 ? Math.round((verifiedCount / rows.length) * 100) : 0,
            tone: "teal",
          },
          {
            label: "Linked Documents",
            value: `${totalDocs} files`,
            progressPct: Math.min(100, totalDocs * 10),
            tone: "blue",
          },
        ]}
        properties={
          selectedTx
            ? [
                { label: "Reference", value: selectedTx.reference_code },
                { label: "Declared Value", value: formatCurrency(selectedTx.declared_value, selectedTx.currency) },
                { label: "Last modified", value: formatDate(selectedTx.updated_at) },
                { label: "Owner", value: user?.full_name || activeOrg?.name || "Org Owner" },
              ]
            : [{ label: "Organisation", value: activeOrg?.name || "Workspace" }]
        }
        tags={
          selectedTx
            ? [
                { label: selectedTx.trade_direction.toUpperCase(), tone: "blue" },
                { label: selectedTx.incoterms || "INCOTERM", tone: "teal" },
                {
                  label: `Risk: ${selectedTx.risk_level}`,
                  tone: selectedTx.risk_level === "CRITICAL" ? "red" : selectedTx.risk_level === "HIGH" ? "amber" : "green",
                },
              ]
            : []
        }
        links={[
          ...(selectedTx
            ? [{ label: `Open ${selectedTx.reference_code}`, href: `/app/transactions/${selectedTx.id}`, icon: "pin" as const }]
            : []),
          { label: "Verification Queue", href: "/app/verification", icon: "activity" as const },
        ]}
      />

      {/* Create Transaction Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[var(--tc-navy)]/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="tc-enter bg-[var(--tc-surface)] rounded-[24px] max-w-xl w-full border border-[var(--tc-border)] shadow-2xl overflow-hidden">
            <div className="border-b border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[var(--tc-ink)]">Create New Trade Transaction</h3>
                <p className="text-[11px] text-[var(--tc-ink-muted)] mt-0.5">
                  Configure counterparty corridor, Incoterms, and declared invoice baseline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full p-1 text-[var(--tc-ink-muted)] hover:bg-black/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4 text-xs">
              {error && <BannerAlert tone="error">{error}</BannerAlert>}
              <div>
                <label className="block font-medium text-[var(--tc-ink-body)] mb-1">
                  Shipment / Transaction Title *
                </label>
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
                  <label className="block font-medium text-[var(--tc-ink-body)] mb-1">Exporter / Seller *</label>
                  <input
                    required
                    value={form.seller_name}
                    onChange={(e) => setForm({ ...form, seller_name: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--tc-ink-body)] mb-1">Importer / Buyer *</label>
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
                  <label className="block font-medium text-[var(--tc-ink-body)] mb-1">Direction</label>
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
                  <label className="block font-medium text-[var(--tc-ink-body)] mb-1">Origin Country *</label>
                  <input
                    required
                    value={form.origin_country}
                    onChange={(e) => setForm({ ...form, origin_country: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--tc-ink-body)] mb-1">Destination Country *</label>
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
                  <label className="block font-medium text-[var(--tc-ink-body)] mb-1">Currency</label>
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
                  <label className="block font-medium text-[var(--tc-ink-body)] mb-1">Declared Value</label>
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
                  <label className="block font-medium text-[var(--tc-ink-body)] mb-1">Incoterms</label>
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
              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--tc-border)]">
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
