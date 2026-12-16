"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText, Filter, LayoutGrid, List, RefreshCw, Search } from "lucide-react";
import { DocumentUploader } from "@/components/app/DocumentUploader";
import { InfoPanel } from "@/components/app/InfoPanel";
import { apiFetch, resolveBackendUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, statusBadgeClass } from "@/lib/utils";
import {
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

export default function DocumentsPage() {
  const { activeOrg, user } = useAuth();
  const canWrite = activeOrg?.role !== "viewer";
  const qc = useQueryClient();
  const [selectedTxId, setSelectedTxId] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");
  const [statusPill, setStatusPill] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);

  const { data: transactions = [] } = useQuery<any[]>({
    queryKey: ["tx-for-upload", activeOrg?.id],
    queryFn: () => apiFetch("/transactions"),
    enabled: Boolean(activeOrg),
  });

  const { data: docs = [], isLoading, isError, error } = useQuery<any[]>({
    queryKey: ["org-docs", activeOrg?.id],
    queryFn: () => apiFetch("/documents"),
    enabled: Boolean(activeOrg),
  });

  const targetTxId = selectedTxId || transactions[0]?.id || "";

  const filtered = docs.filter((d) => {
    if (categoryFilter && d.category !== categoryFilter) return false;
    if (statusPill && (d.processing_status || "").toLowerCase() !== statusPill) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        (d.filename || "").toLowerCase().includes(q) ||
        (d.category || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const selectedDoc = filtered.find((d) => d.id === selectedDocId) || filtered[0] || null;
  const processedCount = docs.filter((d) => ["processed", "completed", "verified"].includes((d.processing_status || "").toLowerCase())).length;
  const totalPages = docs.reduce((acc, d) => acc + (Number(d.page_count) || 0), 0);

  return (
    <div className="flex -mx-4 -mt-4 -mb-28 md:-mb-24 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8 min-h-[calc(100dvh-6rem)] items-stretch">
      <div className="flex-1 min-w-0 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-24 space-y-5">
        <ListPageHeader
          breadcrumb="Documents"
          title="Documents"
          description="Upload PDFs or images into any transaction, auto-classify across 12 trade categories, and inspect private signed previews."
          onOpenMobileInfo={() => setMobileInfoOpen(true)}
          primaryAction={
            transactions.length > 0 ? (
              <select
                aria-label="Target Transaction Workspace"
                value={targetTxId}
                onChange={(e) => setSelectedTxId(e.target.value)}
                className={`${selectCls} w-full sm:w-auto sm:max-w-[280px] text-xs font-medium`}
              >
                {transactions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.reference_code} — {t.title}
                  </option>
                ))}
              </select>
            ) : (
              <Link href="/app/transactions?new=1" className={primaryBtnCls}>
                New Transaction
              </Link>
            )
          }
        />

        {isError && (
          <BannerAlert tone="error">
            {error instanceof Error ? error.message : "Failed to load documents."}
          </BannerAlert>
        )}

        {/* Upload Zone */}
        {targetTxId && (
          <SurfaceCard bodyClassName="p-4 sm:p-5">
            <DocumentUploader
              transactionId={targetTxId}
              disabled={!canWrite}
              onUploaded={() => void qc.invalidateQueries({ queryKey: ["org-docs", activeOrg?.id] })}
            />
          </SurfaceCard>
        )}

        {/* Search + Filter + View Mode */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[210px] max-w-md">
            <Search className="w-4 h-4 text-[var(--tc-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search document filename or category..."
              className={`${inputCls} pl-10 text-xs`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
            <div className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
              <Filter className="w-3.5 h-3.5 shrink-0 text-[var(--tc-ink-muted)]" />
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className={`${selectCls} max-w-[180px] text-xs`}
              >
                <option value="">All Categories</option>
                {Array.from(new Set(docs.map((d) => d.category))).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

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
        <div className="flex flex-wrap gap-2">
          {[
            { key: "", label: `All (${docs.length})` },
            { key: "processed", label: "Processed" },
            { key: "needs_ocr_review", label: "Needs Review" },
            { key: "pending", label: "Pending" },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setStatusPill(p.key)}
              className={`tc-chip px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                statusPill === p.key
                  ? "bg-[var(--tc-navy)] text-white border-[var(--tc-navy)]"
                  : "bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] border-[var(--tc-border)] hover:text-[var(--tc-ink)]"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Folder Grid View OR Table View */}
        {isLoading ? (
          <SurfaceCard noPadding>
            <SkeletonRows rows={5} />
          </SurfaceCard>
        ) : filtered.length === 0 ? (
          <SurfaceCard>
            <EmptyState
              icon={FileText}
              title="No documents found"
              description="Upload Commercial Invoices, Packing Lists, Bills of Lading, or LCs above to classify and verify them."
            />
          </SurfaceCard>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map((d) => {
              const isSelected = selectedDoc?.id === d.id;
              return (
                <div key={d.id} className="space-y-2">
                  <FolderGridCard
                    selected={isSelected}
                    title={d.category}
                    countLabel={`${d.page_count} page(s) · ${d.processing_status}`}
                    metaLabel={formatDate(d.created_at)}
                    previewText={d.filename}
                    onClick={() => setSelectedDocId(d.id)}
                  />
                  <div className="flex items-center justify-between px-1">
                    <Link
                      href={`/app/transactions/${d.transaction_id}`}
                      className="text-[11px] font-semibold text-[var(--tc-teal)] hover:underline truncate max-w-[160px]"
                    >
                      {d.filename}
                    </Link>
                    <a
                      href={resolveBackendUrl(d.signed_preview_url)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)]"
                    >
                      Preview <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <SurfaceCard noPadding>
            <div className="tc-table-wrap">
              <table className="tc-table w-full min-w-[720px] text-left text-xs">
                <thead className="text-[var(--tc-ink-muted)] font-medium">
                  <tr>
                    <th className="px-5 py-3.5">Document</th>
                    <th className="px-4 py-3.5">Category</th>
                    <th className="px-4 py-3.5 text-right">Pages</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5 text-right">Uploaded</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--tc-border)]">
                  {filtered.map((d) => (
                    <tr key={d.id} className="hover:bg-[var(--tc-surface-subtle)]/70 transition-colors">
                      <td className="px-5 py-3.5 font-medium text-[var(--tc-ink)] max-w-[260px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--tc-teal-soft)] text-[var(--tc-teal)] shrink-0">
                            <FileText className="w-4 h-4" />
                          </span>
                          <Link
                            href={`/app/transactions/${d.transaction_id}`}
                            title={d.filename}
                            className="min-w-0 truncate hover:text-[var(--tc-teal)] hover:underline"
                          >
                            {d.filename}
                          </Link>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[var(--tc-ink-body)] whitespace-nowrap">{d.category}</td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[var(--tc-ink-muted)]">{d.page_count}</td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className={`tc-chip inline-flex px-2.5 py-0.5 border text-[10px] font-semibold capitalize ${statusBadgeClass(d.processing_status)}`}>
                          {d.processing_status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[var(--tc-ink-muted)] whitespace-nowrap">{formatDate(d.created_at)}</td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-2">
                        <a
                          href={resolveBackendUrl(d.signed_preview_url)}
                          target="_blank"
                          rel="noreferrer"
                          className={`${secondaryBtnCls} min-h-[34px] py-1 px-2.5 text-[11px]`}
                        >
                          Preview <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            void apiFetch(`/documents/${d.id}/retry`, { method: "POST" }).then(() =>
                              qc.invalidateQueries({ queryKey: ["org-docs", activeOrg?.id] })
                            )
                          }
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)]"
                          title="Re-run extraction"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SurfaceCard>
        )}
      </div>

      {/* Right Info Panel */}
      <InfoPanel
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
        usageCards={[
          {
            label: "Processed Documents",
            value: `${processedCount} / ${docs.length}`,
            progressPct: docs.length > 0 ? Math.round((processedCount / docs.length) * 100) : 0,
            tone: "blue",
          },
          {
            label: "Total Extracted Pages",
            value: `${totalPages} pages`,
            progressPct: Math.min(100, totalPages * 5),
            tone: "teal",
          },
        ]}
        properties={
          selectedDoc
            ? [
                { label: "Document", value: selectedDoc.filename },
                { label: "Category", value: selectedDoc.category },
                { label: "Pages", value: `${selectedDoc.page_count} page(s)` },
                { label: "Created", value: formatDate(selectedDoc.created_at) },
                { label: "Owner", value: user?.full_name || activeOrg?.name || "Org Owner" },
              ]
            : [{ label: "Organisation", value: activeOrg?.name || "Workspace" }]
        }
        tags={
          selectedDoc
            ? [
                { label: selectedDoc.category, tone: "blue" },
                {
                  label: selectedDoc.processing_status,
                  tone: selectedDoc.processing_status === "processed" ? "green" : "amber",
                },
              ]
            : []
        }
        links={[
          ...(selectedDoc
            ? [{ label: "Open Linked Transaction", href: `/app/transactions/${selectedDoc.transaction_id}`, icon: "pin" as const }]
            : []),
          { label: "Verification Findings", href: "/app/verification", icon: "activity" as const },
        ]}
      />
    </div>
  );
}
