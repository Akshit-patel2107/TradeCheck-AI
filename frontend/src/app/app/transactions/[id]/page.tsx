"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  FileCheck2,
  FileText,
  Landmark,
  MessageSquare,
  Play,
  RefreshCw,
  Scale,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { DocumentUploader } from "@/components/app/DocumentUploader";
import { CopilotPanel } from "@/components/app/CopilotPanel";
import { apiFetch, resolveBackendUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCurrency, formatDate, severityBadgeClass, statusBadgeClass } from "@/lib/utils";
import {
  accentBtnCls,
  BannerAlert,
  EmptyState,
  inputCls,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

const CATEGORIES = [
  "Commercial Invoice",
  "Packing List",
  "Bill of Lading",
  "Air Waybill",
  "Certificate of Origin",
  "Shipping Bill",
  "Letter of Credit",
  "Purchase Order",
  "Proforma Invoice",
  "Insurance Certificate",
  "Inspection Certificate",
  "Other Supporting Documents",
];

const CORRECTION_STATUSES = [
  "open",
  "under_review",
  "correction_suggested",
  "awaiting_confirmation",
  "resolved",
  "rejected",
  "escalated",
];

type TabKey = "documents" | "extraction" | "verification" | "lc" | "compliance" | "copilot" | "reports";

interface DocItem {
  id: string;
  filename: string;
  mime_type: string;
  page_count: number;
  category: string;
  classification_confidence?: number | null;
  processing_status: string;
  processing_error?: string | null;
  prompt_injection_flagged: boolean;
  signed_preview_url: string;
}

interface ExtractedFieldItem {
  id: string;
  field_group: string;
  field_key: string;
  field_label: string;
  original_value?: string | null;
  corrected_value?: string | null;
  active_value?: string | null;
  normalized_value?: string | null;
  value_status: string;
  confidence_score: number;
  confidence_tier: string;
  page_number: number;
  evidence_snippet?: string | null;
}

interface FindingItem {
  id: string;
  severity: string;
  category: string;
  match_status: string;
  title: string;
  field_name: string;
  doc_a_name?: string | null;
  doc_a_value?: string | null;
  doc_b_name?: string | null;
  doc_b_value?: string | null;
  reason: string;
  why_it_matters: string;
  evidence_location?: string | null;
  recommended_action: string;
  rule_reference?: string | null;
  correction_task?: {
    id: string;
    status: string;
    owner_party: string;
    checklist?: { step: string; done: boolean }[] | null;
    resolution_notes?: string | null;
  } | null;
}

export default function TransactionWorkspacePage() {
  const { id: txId } = useParams<{ id: string }>();
  const router = useRouter();
  const { activeOrg, user } = useAuth();
  const qc = useQueryClient();
  const canWrite = activeOrg?.role !== "viewer";
  const canDeleteTx = Boolean(user?.is_super_admin || activeOrg?.role === "org_owner" || activeOrg?.role === "org_admin");

  const [tab, setTab] = useState<TabKey>("documents");
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: tx, isLoading: loadingTx, isError: txError, error: txErrObj } = useQuery<any>({
    queryKey: ["tx", txId],
    queryFn: () => apiFetch(`/transactions/${txId}`),
  });

  const { data: docs = [] } = useQuery<DocItem[]>({
    queryKey: ["tx-docs", txId],
    queryFn: () => apiFetch<DocItem[]>(`/transactions/${txId}/documents`),
  });

  const activeDocId = selectedDocId || docs[0]?.id || null;

  const { data: docDetails } = useQuery<{
    document: DocItem;
    pages: { page_number: number; raw_text: string; extraction_method: string }[];
    fields: ExtractedFieldItem[];
  }>({
    queryKey: ["doc-details", activeDocId],
    queryFn: () => apiFetch(`/documents/${activeDocId}/details`),
    enabled: Boolean(activeDocId),
  });

  const { data: findings = [] } = useQuery<FindingItem[]>({
    queryKey: ["tx-findings", txId],
    queryFn: () => apiFetch<FindingItem[]>(`/transactions/${txId}/findings`),
  });

  const { data: lcData } = useQuery<{ lc_record: any }>({
    queryKey: ["tx-lc", txId],
    queryFn: () => apiFetch(`/transactions/${txId}/lc`),
  });

  const { data: compliance = [] } = useQuery<any[]>({
    queryKey: ["tx-compliance", txId],
    queryFn: () => apiFetch(`/transactions/${txId}/compliance`),
  });

  const { data: reports = [] } = useQuery<any[]>({
    queryKey: ["tx-reports", txId],
    queryFn: () => apiFetch(`/reports`),
    select: (all) => all.filter((r: any) => r.transaction_id === txId),
  });

  const { data: comments = [] } = useQuery<any[]>({
    queryKey: ["tx-comments", txId],
    queryFn: () => apiFetch(`/transactions/${txId}/comments`),
  });

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: ["tx", txId] });
    await qc.invalidateQueries({ queryKey: ["tx-docs", txId] });
    await qc.invalidateQueries({ queryKey: ["doc-details", activeDocId] });
    await qc.invalidateQueries({ queryKey: ["tx-findings", txId] });
    await qc.invalidateQueries({ queryKey: ["tx-lc", txId] });
    await qc.invalidateQueries({ queryKey: ["tx-compliance", txId] });
  };

  const handleRunVerification = async () => {
    setVerifying(true);
    setActionError(null);
    try {
      await apiFetch(`/transactions/${txId}/verify`, { method: "POST" });
      await refreshAll();
      setTab("verification");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Verification run failed.");
    } finally {
      setVerifying(false);
    }
  };

  const handleOverrideCategory = async (docId: string, category: string) => {
    setActionError(null);
    try {
      await apiFetch(`/documents/${docId}/category`, {
        method: "PATCH",
        body: JSON.stringify({ category }),
      });
      await refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update document category.");
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    setActionError(null);
    try {
      await apiFetch(`/documents/${docId}`, { method: "DELETE" });
      setSelectedDocId(null);
      await refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to delete document.");
    }
  };

  const handleRetryDoc = async (docId: string) => {
    setActionError(null);
    try {
      await apiFetch(`/documents/${docId}/retry`, { method: "POST" });
      await refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Extraction retry failed.");
    }
  };

  const handleSaveFieldCorrection = async (fieldId: string) => {
    setActionError(null);
    try {
      await apiFetch(`/extracted-fields/${fieldId}`, {
        method: "PATCH",
        body: JSON.stringify({ corrected_value: editValue }),
      });
      setEditingFieldId(null);
      await refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to save field correction.");
    }
  };

  const handleUpdateTask = async (taskId: string, status: string, resolution_notes?: string) => {
    setActionError(null);
    try {
      await apiFetch(`/corrections/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ status, resolution_notes }),
      });
      await qc.invalidateQueries({ queryKey: ["tx-findings", txId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update correction task.");
    }
  };

  const handleGenerateReport = async () => {
    setGeneratingReport(true);
    setActionError(null);
    try {
      await apiFetch(`/transactions/${txId}/reports`, { method: "POST" });
      await qc.invalidateQueries({ queryKey: ["tx-reports", txId] });
      setTab("reports");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not generate compliance PDF.");
    } finally {
      setGeneratingReport(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setActionError(null);
    try {
      await apiFetch(`/transactions/${txId}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: commentBody.trim(), comment_type: "note" }),
      });
      setCommentBody("");
      await qc.invalidateQueries({ queryKey: ["tx-comments", txId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to post note.");
    }
  };

  const handleDeleteTransaction = async () => {
    if (!window.confirm("Archive and delete this trade transaction and all linked findings?")) return;
    setActionError(null);
    try {
      await apiFetch(`/transactions/${txId}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["transactions-list"] });
      router.push("/app/transactions");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete transaction.");
    }
  };

  if (loadingTx) {
    return (
      <SurfaceCard noPadding>
        <SkeletonRows rows={6} />
      </SurfaceCard>
    );
  }

  if (txError || !tx) {
    return (
      <SurfaceCard className="p-8 text-center">
        <p className="text-sm font-semibold text-red-600">
          {txErrObj instanceof Error ? txErrObj.message : "Transaction could not be loaded."}
        </p>
        <Link href="/app/transactions" className={`${primaryBtnCls} mt-4`}>
          Back to Transactions
        </Link>
      </SurfaceCard>
    );
  }

  return (
    <div className="space-y-6">
      {/* Demo Banner if Synthetic */}
      {tx.is_demo && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200/80 text-xs font-medium text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>SYNTHETIC DEMONSTRATION TRANSACTION</strong> — Processed through real extraction &amp; cross-document verification rules.
          </span>
          <span className="font-mono font-semibold">{tx.reference_code}</span>
        </div>
      )}

      {/* Workspace Header */}
      <SurfaceCard>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold px-2.5 py-0.5 rounded-md bg-slate-900 text-white">
                {tx.reference_code}
              </span>
              <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-medium capitalize ${statusBadgeClass(tx.verification_status)}`}>
                {tx.verification_status.replace(/_/g, " ")}
              </span>
              <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-semibold uppercase ${severityBadgeClass(tx.risk_level)}`}>
                RISK: {tx.risk_level}
              </span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 mt-2">{tx.title}</h1>
            <p className="text-xs text-slate-500 mt-1">
              {tx.seller_name} → {tx.buyer_name} · {tx.origin_country} to {tx.destination_country} ·{" "}
              <span className="font-mono">{tx.incoterms || "—"}</span> ·{" "}
              <span className="font-mono font-semibold text-slate-700">
                {formatCurrency(tx.declared_value, tx.currency)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canWrite && (
              <button
                type="button"
                onClick={handleRunVerification}
                disabled={verifying || docs.length === 0}
                className={accentBtnCls}
              >
                <Play className="w-3.5 h-3.5" />
                {verifying ? "Verifying..." : "Run Verification"}
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={handleGenerateReport}
                disabled={generatingReport || docs.length === 0}
                className={primaryBtnCls}
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                {generatingReport ? "Generating PDF..." : "Generate PDF Report"}
              </button>
            )}
            {canDeleteTx && (
              <button
                type="button"
                onClick={() => void handleDeleteTransaction()}
                title="Delete transaction"
                className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-200 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </SurfaceCard>

      {actionError && <BannerAlert tone="error">{actionError}</BannerAlert>}

      {/* Segmented Workspace Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
        {[
          { key: "documents", label: `Documents (${docs.length})`, icon: FileText },
          { key: "extraction", label: "Extraction & Evidence", icon: Edit3 },
          { key: "verification", label: `Discrepancies (${findings.length})`, icon: ShieldAlert },
          { key: "lc", label: "LC Intelligence", icon: Landmark },
          { key: "compliance", label: `India EXIM (${compliance.length})`, icon: Scale },
          { key: "copilot", label: "AI Copilot", icon: Bot },
          { key: "reports", label: `Reports & Team (${reports.length})`, icon: MessageSquare },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key as TabKey)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all ${
                active
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? "text-teal-400" : "text-slate-500"}`} />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB: DOCUMENTS & UPLOAD */}
      {tab === "documents" && (
        <div className="space-y-5">
          <DocumentUploader transactionId={txId} disabled={!canWrite} onUploaded={() => void refreshAll()} />

          <SurfaceCard
            title="Transaction Document Repository"
            subtitle="Private HMAC signed-URL access only"
            noPadding
          >
            {docs.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No documents uploaded"
                description="Upload PDFs or images above to begin automated trade extraction."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {docs.map((doc) => (
                  <div key={doc.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-slate-900 truncate">{doc.filename}</span>
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold capitalize ${statusBadgeClass(doc.processing_status)}`}>
                          {doc.processing_status}
                        </span>
                        {doc.prompt_injection_flagged && (
                          <span className="px-2 py-0.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-[10px] font-semibold">
                            UNTRUSTED TEXT SANITIZED
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 font-mono">
                        {doc.page_count} page(s) · Confidence {doc.classification_confidence ? `${(doc.classification_confidence * 100).toFixed(0)}%` : "Manual"}
                      </p>
                      {doc.processing_error && <p className="text-[11px] text-amber-700 mt-1">{doc.processing_error}</p>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={doc.category}
                        disabled={!canWrite}
                        onChange={(e) => void handleOverrideCategory(doc.id, e.target.value)}
                        className={`${selectCls} py-1.5 text-xs`}
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDocId(doc.id);
                          setTab("extraction");
                        }}
                        className={secondaryBtnCls}
                      >
                        Inspect Fields
                      </button>
                      <a
                        href={resolveBackendUrl(doc.signed_preview_url)}
                        target="_blank"
                        rel="noreferrer"
                        className={secondaryBtnCls}
                      >
                        Preview <ExternalLink className="w-3 h-3" />
                      </a>
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleRetryDoc(doc.id)}
                            title="Retry extraction"
                            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-900"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteDoc(doc.id)}
                            title="Delete document"
                            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* TAB: EXTRACTION & EVIDENCE */}
      {tab === "extraction" && (
        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-3 space-y-2">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 px-1">
              Select Document
            </p>
            {docs.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedDocId(d.id)}
                className={`w-full text-left p-3 rounded-xl border text-xs transition-all ${
                  activeDocId === d.id
                    ? "bg-white border-teal-600 shadow-sm ring-2 ring-teal-600/10"
                    : "bg-white/75 border-slate-200/80 hover:border-slate-300"
                }`}
              >
                <p className="font-semibold text-slate-900">{d.category}</p>
                <p className="text-slate-500 truncate mt-0.5">{d.filename}</p>
              </button>
            ))}
          </div>

          <div className="lg:col-span-9 space-y-5">
            {docDetails ? (
              <>
                <SurfaceCard
                  title={`${docDetails.document.category} — Structured Fields`}
                  subtitle="Original extracted values remain preserved immutably alongside manual edits"
                  noPadding
                  action={
                    <a
                      href={resolveBackendUrl(docDetails.document.signed_preview_url)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
                    >
                      Open Original File <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  }
                >
                  {docDetails.fields.length === 0 ? (
                    <p className="p-6 text-xs text-slate-500">No structured fields extracted from this document.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {docDetails.fields.map((f) => (
                        <div key={f.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-slate-900">{f.field_label}</span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                Page {f.page_number} · {f.confidence_tier} ({(f.confidence_score * 100).toFixed(0)}%)
                              </span>
                            </div>
                            {f.evidence_snippet && (
                              <p className="text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200/70 px-2.5 py-1 rounded-md">
                                Evidence: &quot;{f.evidence_snippet}&quot;
                              </p>
                            )}
                            {f.corrected_value && (
                              <p className="text-[11px] text-emerald-700">
                                Original: <span className="line-through font-mono">{f.original_value}</span> → Corrected:{" "}
                                <strong className="font-mono">{f.corrected_value}</strong>
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {editingFieldId === f.id ? (
                              <>
                                <input
                                  value={editValue}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  className={`${inputCls} font-mono py-1.5 w-44`}
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveFieldCorrection(f.id)}
                                  className={accentBtnCls}
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingFieldId(null)}
                                  className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-900"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="text-xs font-mono font-semibold text-slate-900">{f.active_value}</span>
                                {canWrite && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingFieldId(f.id);
                                      setEditValue(f.active_value || "");
                                    }}
                                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-slate-900"
                                    title="Correct field value"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </SurfaceCard>

                <SurfaceCard title="Extracted Page Text" subtitle="Raw OCR / PDF text extracted per page">
                  <div className="space-y-3">
                    {docDetails.pages.map((p) => (
                      <div key={p.page_number}>
                        <p className="text-[11px] font-mono text-teal-700 mb-1">
                          Page {p.page_number} · Method: {p.extraction_method}
                        </p>
                        <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-[11px] font-mono whitespace-pre-wrap max-h-48 overflow-y-auto text-slate-700">
                          {p.raw_text || "[No machine-readable text extracted]"}
                        </pre>
                      </div>
                    ))}
                  </div>
                </SurfaceCard>
              </>
            ) : (
              <SurfaceCard>
                <EmptyState
                  icon={FileText}
                  title="Select or upload a document"
                  description="Upload a document in the Documents tab to inspect structured fields and raw page evidence."
                />
              </SurfaceCard>
            )}
          </div>
        </div>
      )}

      {/* TAB: VERIFICATION & DISCREPANCIES */}
      {tab === "verification" && (
        <div className="space-y-4">
          {findings.length === 0 ? (
            <SurfaceCard>
              <EmptyState
                icon={CheckCircle2}
                title="No Discrepancies Flagged"
                description="Upload documents and click Run Verification to evaluate cross-document, LC, and India EXIM rules."
              />
            </SurfaceCard>
          ) : (
            findings.map((fn) => (
              <SurfaceCard key={fn.id}>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className={`px-2.5 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${severityBadgeClass(fn.severity)}`}>
                        {fn.severity}
                      </span>
                      <h3 className="text-sm font-semibold text-slate-900">{fn.title}</h3>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">{fn.rule_reference}</span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                      <p className="text-[11px] font-medium text-slate-500">{fn.doc_a_name || "Document A"}</p>
                      <p className="font-mono font-semibold text-slate-900 mt-1">{fn.doc_a_value || "—"}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-red-50/70 border border-red-200/80">
                      <p className="text-[11px] font-medium text-slate-600">{fn.doc_b_name || "Document B"}</p>
                      <p className="font-mono font-semibold text-red-700 mt-1">{fn.doc_b_value || "—"}</p>
                    </div>
                  </div>

                  <div className="grid md:grid-cols-3 gap-4 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">What &amp; Why Detected</p>
                      <p className="text-slate-600 mt-1 leading-relaxed">{fn.reason}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900">Operational Impact</p>
                      <p className="text-slate-600 mt-1 leading-relaxed">{fn.why_it_matters}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900">Recommended Next Action</p>
                      <p className="text-teal-700 font-medium mt-1 leading-relaxed">{fn.recommended_action}</p>
                      <p className="text-[11px] font-mono text-slate-500 mt-1">Evidence: {fn.evidence_location}</p>
                    </div>
                  </div>

                  {fn.correction_task && (
                    <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">Correction Owner:</span>
                        <span className="text-slate-600">{fn.correction_task.owner_party}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-500">Resolution Status:</span>
                        <select
                          value={fn.correction_task.status}
                          disabled={!canWrite}
                          onChange={(e) => void handleUpdateTask(fn.correction_task!.id, e.target.value)}
                          className={`${selectCls} py-1 text-xs font-medium`}
                        >
                          {CORRECTION_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s.replace(/_/g, " ").toUpperCase()}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </SurfaceCard>
            ))
          )}
        </div>
      )}

      {/* TAB: LC INTELLIGENCE */}
      {tab === "lc" && (
        <SurfaceCard title="Letter of Credit Consistency Checklist">
          {!lcData?.lc_record ? (
            <EmptyState
              icon={Landmark}
              title="No Letter of Credit extracted"
              description="Upload an LC PDF in the Documents tab and click Run Verification to populate LC Intelligence."
            />
          ) : (
            <div className="space-y-5">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs text-slate-700">
                <strong>Scope Notice:</strong> {lcData.lc_record.rule_standard_note}
              </div>
              <div className="grid sm:grid-cols-3 gap-4 text-xs">
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
                  <span className="text-slate-500">LC Number</span>
                  <p className="mt-1 font-mono font-semibold text-slate-900">{lcData.lc_record.lc_number || "—"}</p>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
                  <span className="text-slate-500">Issuing Bank</span>
                  <p className="mt-1 font-semibold text-slate-900">{lcData.lc_record.issuing_bank || "—"}</p>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
                  <span className="text-slate-500">Max Amount</span>
                  <p className="mt-1 font-mono font-semibold text-slate-900">
                    {lcData.lc_record.currency} {lcData.lc_record.max_amount || "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
                  <span className="text-slate-500">Expiry Date</span>
                  <p className="mt-1 font-mono font-semibold text-slate-900">{lcData.lc_record.expiry_date || "—"}</p>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
                  <span className="text-slate-500">Latest Shipment</span>
                  <p className="mt-1 font-mono font-semibold text-slate-900">
                    {lcData.lc_record.latest_shipment_date || "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
                  <span className="text-slate-500">Presentation Period</span>
                  <p className="mt-1 font-mono font-semibold text-slate-900">
                    {lcData.lc_record.presentation_period_days
                      ? `${lcData.lc_record.presentation_period_days} days`
                      : "—"}
                  </p>
                </div>
              </div>
              <div className="space-y-2.5">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  Explainable LC Checklist
                </h3>
                {(lcData.lc_record.checklist_results || []).map((chk: any) => (
                  <div
                    key={chk.check_id}
                    className="p-3.5 rounded-lg border border-slate-200/80 flex items-start justify-between gap-4 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">{chk.title}</p>
                      <p className="text-slate-600 mt-0.5">{chk.detail}</p>
                      <p className="text-[10px] font-mono text-slate-500 mt-1">{chk.category_reference}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase shrink-0 ${statusBadgeClass(chk.status)}`}>
                      {chk.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </SurfaceCard>
      )}

      {/* TAB: INDIA EXIM COMPLIANCE */}
      {tab === "compliance" && (
        <SurfaceCard title="India EXIM Regulatory Evaluation">
          {compliance.length === 0 ? (
            <EmptyState
              icon={Scale}
              title="No compliance evaluations yet"
              description="Run Verification to evaluate DGFT, CBIC, ICEGATE, and RBI checks for this shipment."
            />
          ) : (
            <div className="space-y-3">
              {compliance.map((c) => (
                <div
                  key={c.id}
                  className="p-4 rounded-xl border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-teal-700">{c.rule_code}</span>
                      <span className="font-semibold text-slate-900">{c.rule_name}</span>
                    </div>
                    <p className="text-slate-700 mt-1">{c.explanation}</p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Authority: {c.authority} ({c.jurisdiction}) · Verified: {c.last_verified_date} · Source:{" "}
                      {c.source_reference}
                    </p>
                  </div>
                  <span className={`px-2.5 py-1 rounded-md border text-[10px] font-semibold uppercase shrink-0 ${statusBadgeClass(c.status)}`}>
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      )}

      {/* TAB: AI COPILOT */}
      {tab === "copilot" && <CopilotPanel transactionId={txId} />}

      {/* TAB: REPORTS & TEAM COLLABORATION */}
      {tab === "reports" && (
        <div className="grid lg:grid-cols-2 gap-5">
          <SurfaceCard
            title="PDF Verification Reports"
            action={
              canWrite && (
                <button
                  type="button"
                  onClick={handleGenerateReport}
                  disabled={generatingReport}
                  className={accentBtnCls}
                >
                  {generatingReport ? "Generating..." : "New PDF Report"}
                </button>
              )
            }
          >
            <div className="space-y-2.5">
              {reports.length === 0 ? (
                <p className="text-xs text-slate-500">No reports generated yet.</p>
              ) : (
                reports.map((r: any) => (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-lg border border-slate-200/80 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-mono font-semibold text-slate-900">{r.audit_reference}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {formatDate(r.created_at)} · Status: {r.overall_status}
                      </p>
                    </div>
                    <a
                      href={resolveBackendUrl(r.download_url)}
                      target="_blank"
                      rel="noreferrer"
                      className={primaryBtnCls}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PDF
                    </a>
                  </div>
                ))
              )}
            </div>
          </SurfaceCard>

          <SurfaceCard title="Team Notes & Review Discussion">
            <div className="space-y-4">
              <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {comments.length === 0 ? (
                  <p className="text-xs text-slate-500">No internal notes posted yet.</p>
                ) : (
                  comments.map((c: any) => (
                    <div key={c.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs">
                      <div className="flex justify-between font-semibold text-slate-900">
                        <span>{c.author_name}</span>
                        <span className="text-[11px] font-mono text-slate-500">{formatDate(c.created_at)}</span>
                      </div>
                      <p className="mt-1 text-slate-700 leading-relaxed">{c.body}</p>
                    </div>
                  ))
                )}
              </div>
              {canWrite && (
                <form onSubmit={handleAddComment} className="flex gap-2">
                  <input
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Add internal review note or escalation comment..."
                    className={`${inputCls} flex-1`}
                  />
                  <button type="submit" className={primaryBtnCls}>
                    Post
                  </button>
                </form>
              )}
            </div>
          </SurfaceCard>
        </div>
      )}
    </div>
  );
}
