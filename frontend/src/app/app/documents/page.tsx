"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText, RefreshCw } from "lucide-react";
import { DocumentUploader } from "@/components/app/DocumentUploader";
import { apiFetch, resolveBackendUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, statusBadgeClass } from "@/lib/utils";
import {
  AppPageHeader,
  BannerAlert,
  EmptyState,
  selectCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

export default function DocumentsPage() {
  const { activeOrg } = useAuth();
  const canWrite = activeOrg?.role !== "viewer";
  const qc = useQueryClient();
  const [selectedTxId, setSelectedTxId] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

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
  const filtered = categoryFilter ? docs.filter((d) => d.category === categoryFilter) : docs;

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Document Vault"
        title="Smart Document Upload Centre"
        description="Upload PDFs or images into any transaction, auto-classify across 12 trade categories, and inspect private HMAC-signed previews."
      />

      {isError && (
        <BannerAlert tone="error">
          {error instanceof Error ? error.message : "Failed to load documents."}
        </BannerAlert>
      )}

      {/* Upload Box */}
      <SurfaceCard
        title="Upload to Transaction Workspace"
        subtitle="Select target transaction before dropping PDF, JPG, PNG, or TIFF files"
        action={
          transactions.length > 0 ? (
            <select
              value={targetTxId}
              onChange={(e) => setSelectedTxId(e.target.value)}
              className={`${selectCls} text-xs min-w-[240px]`}
            >
              {transactions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.reference_code} — {t.title}
                </option>
              ))}
            </select>
          ) : (
            <Link href="/app/transactions?new=1" className="text-xs font-semibold text-teal-700 hover:underline">
              Create a Transaction first →
            </Link>
          )
        }
      >
        {targetTxId ? (
          <DocumentUploader
            transactionId={targetTxId}
            disabled={!canWrite}
            onUploaded={() => void qc.invalidateQueries({ queryKey: ["org-docs", activeOrg?.id] })}
          />
        ) : (
          <p className="text-xs text-slate-500">Create a transaction first to enable document uploads.</p>
        )}
      </SurfaceCard>

      {/* Document Repository Table */}
      <SurfaceCard
        title={`Organisation Document Repository (${filtered.length})`}
        noPadding
        action={
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className={`${selectCls} py-1.5 text-xs`}
          >
            <option value="">All Categories</option>
            {Array.from(new Set(docs.map((d) => d.category))).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        }
      >
        {isLoading ? (
          <SkeletonRows rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No documents uploaded yet"
            description="Drop Commercial Invoices, Packing Lists, Bills of Lading, or LCs above to extract structured trade data."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/90 text-slate-500 font-medium border-b border-slate-200/80">
                <tr>
                  <th className="px-5 py-3">Document</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Pages</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Uploaded</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 font-medium text-slate-900">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-teal-700 shrink-0">
                          <FileText className="w-3.5 h-3.5" />
                        </span>
                        <Link href={`/app/transactions/${d.transaction_id}`} className="hover:text-teal-700 hover:underline">
                          {d.filename}
                        </Link>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">{d.category}</td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-600">{d.page_count}</td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-semibold capitalize ${statusBadgeClass(
                          d.processing_status
                        )}`}
                      >
                        {d.processing_status}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] text-slate-500">{formatDate(d.created_at)}</td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-2">
                      <a
                        href={resolveBackendUrl(d.signed_preview_url)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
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
                        className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300"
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
        )}
      </SurfaceCard>
    </div>
  );
}
