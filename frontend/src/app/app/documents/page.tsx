"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText, RefreshCw } from "lucide-react";
import { DocumentUploader } from "@/components/app/DocumentUploader";
import { apiFetch, resolveBackendUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, statusBadgeClass } from "@/lib/utils";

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
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">Smart Document Upload Centre</h1>
        <p className="text-xs text-[#738091] mt-1">
          Upload PDFs or images into any transaction, auto-classify across 12 trade categories, and inspect private signed previews.
        </p>
      </div>

      {isError && (
        <div className="p-3.5 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          {error instanceof Error ? error.message : "Failed to load documents."}
        </div>
      )}

      {/* Upload Box */}
      <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="text-xs font-bold text-[#14283D]">Target Transaction Workspace</label>
          {transactions.length > 0 ? (
            <select
              value={targetTxId}
              onChange={(e) => setSelectedTxId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E2E8ED] text-xs bg-white min-w-[260px]"
            >
              {transactions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.reference_code} — {t.title}
                </option>
              ))}
            </select>
          ) : (
            <Link href="/app/transactions?new=1" className="text-xs font-bold text-[#168C85]">
              Create a Transaction first →
            </Link>
          )}
        </div>

        {targetTxId && (
          <DocumentUploader
            transactionId={targetTxId}
            disabled={!canWrite}
            onUploaded={() => void qc.invalidateQueries({ queryKey: ["org-docs", activeOrg?.id] })}
          />
        )}
      </div>

      {/* Document Repository Table */}
      <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
        <div className="px-5 py-4 border-b border-[#E2E8ED] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#14283D]">All Organisation Documents ({filtered.length})</h2>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#E2E8ED] text-xs bg-white"
          >
            <option value="">All Categories</option>
            {Array.from(new Set(docs.map((d) => d.category))).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F7F8] text-[#738091] font-semibold border-b border-[#E2E8ED]">
              <tr>
                <th className="px-4 py-3">Document</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Pages</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Uploaded</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8ED]">
              {isLoading ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-[#738091]">Loading documents...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-[#738091]">No documents uploaded yet.</td></tr>
              ) : (
                filtered.map((d) => (
                  <tr key={d.id} className="hover:bg-[#F5F7F8]/60">
                    <td className="px-4 py-3 font-semibold text-[#14283D]">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#168C85]" />
                        <Link href={`/app/transactions/${d.transaction_id}`} className="hover:underline">
                          {d.filename}
                        </Link>
                      </div>
                    </td>
                    <td className="px-4 py-3">{d.category}</td>
                    <td className="px-4 py-3 font-mono">{d.page_count}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusBadgeClass(d.processing_status)}`}>
                        {d.processing_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#738091]">{formatDate(d.created_at)}</td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <a
                        href={resolveBackendUrl(d.signed_preview_url)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E8ED] hover:bg-[#F5F7F8]"
                      >
                        Preview <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void apiFetch(`/documents/${d.id}/retry`, { method: "POST" }).then(() => qc.invalidateQueries({ queryKey: ["org-docs", activeOrg?.id] }))}
                        className="p-1.5 rounded border border-[#E2E8ED] text-[#738091]"
                        title="Re-run extraction"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
