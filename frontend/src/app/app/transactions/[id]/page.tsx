"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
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
    return <div className="py-16 text-center text-xs text-[#738091]">Loading transaction workspace...</div>;
  }

  if (txError || !tx) {
    return (
      <div className="bg-white border border-[#E2E8ED] rounded-xl p-10 text-center space-y-3">
        <p className="text-sm font-bold text-[#C84F55]">
          {txErrObj instanceof Error ? txErrObj.message : "Transaction could not be loaded."}
        </p>
        <Link href="/app/transactions" className="inline-block px-4 py-2 rounded-lg bg-[#14283D] text-white text-xs font-semibold">
          Back to Transactions
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Demo Banner if Synthetic */}
      {tx.is_demo && (
        <div className="px-4 py-2.5 rounded-xl bg-[#D69B36]/15 border border-[#D69B36]/40 text-xs font-semibold text-[#8A5B0C] flex items-center justify-between">
          <span>SYNTHETIC DEMONSTRATION TRANSACTION — Processed through real extraction &amp; cross-document verification rules.</span>
          <span className="font-mono">{tx.reference_code}</span>
        </div>
      )}

      {/* Workspace Header */}
      <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-[#14283D] text-white">
              {tx.reference_code}
            </span>
            <span className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold ${statusBadgeClass(tx.verification_status)}`}>
              {tx.verification_status.replace(/_/g, " ")}
            </span>
            <span className={`px-2.5 py-0.5 rounded border text-[11px] font-bold ${severityBadgeClass(tx.risk_level)}`}>
              RISK: {tx.risk_level}
            </span>
          </div>
          <h1 className="text-xl font-extrabold text-[#14283D] mt-2">{tx.title}</h1>
          <p className="text-xs text-[#738091] mt-1">
            {tx.seller_name} → {tx.buyer_name} · {tx.origin_country} to {tx.destination_country} · {tx.incoterms || "—"} · {formatCurrency(tx.declared_value, tx.currency)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canWrite && (
            <button
              type="button"
              onClick={handleRunVerification}
              disabled={verifying || docs.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#168C85] hover:bg-[#106F69] text-white text-xs font-bold disabled:opacity-50"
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
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#14283D] hover:bg-[#203B56] text-white text-xs font-bold disabled:opacity-50"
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
              className="p-2.5 rounded-lg border border-[#E2E8ED] text-[#738091] hover:text-[#C84F55] hover:border-[#C84F55]/40"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55] font-medium">
          {actionError}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#E2E8ED] pb-2">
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
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                active ? "bg-[#14283D] text-white" : "bg-white border border-[#E2E8ED] text-[#233244] hover:bg-[#F5F7F8]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB: DOCUMENTS & UPLOAD */}
      {tab === "documents" && (
        <div className="space-y-6">
          <DocumentUploader transactionId={txId} disabled={!canWrite} onUploaded={() => void refreshAll()} />

          <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
            <div className="px-5 py-3.5 border-b border-[#E2E8ED] flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#14283D]">Transaction Document Repository</h2>
              <span className="text-[11px] text-[#738091]">Private signed-URL access only</span>
            </div>
            <div className="divide-y divide-[#E2E8ED]">
              {docs.length === 0 ? (
                <p className="p-8 text-center text-xs text-[#738091]">Upload PDFs or images above to begin automated extraction.</p>
              ) : (
                docs.map((doc) => (
                  <div key={doc.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#14283D]">{doc.filename}</span>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusBadgeClass(doc.processing_status)}`}>
                          {doc.processing_status}
                        </span>
                        {doc.prompt_injection_flagged && (
                          <span className="px-2 py-0.5 rounded bg-[#C84F55]/10 text-[#C84F55] text-[10px] font-bold">
                            UNTRUSTED TEXT SANITIZED
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#738091] mt-1">
                        {doc.page_count} page(s) · Confidence {doc.classification_confidence ? `${(doc.classification_confidence * 100).toFixed(0)}%` : "Manual"}
                      </p>
                      {doc.processing_error && (
                        <p className="text-[11px] text-[#D69B36] mt-1">{doc.processing_error}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={doc.category}
                        disabled={!canWrite}
                        onChange={(e) => void handleOverrideCategory(doc.id, e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#E2E8ED] text-xs bg-white font-medium disabled:opacity-60"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDocId(doc.id);
                          setTab("extraction");
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#E2E8ED] text-xs font-semibold hover:bg-[#F5F7F8]"
                      >
                        Inspect Fields
                      </button>
                      <a
                        href={resolveBackendUrl(doc.signed_preview_url)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2E8ED] text-xs font-semibold hover:bg-[#F5F7F8]"
                      >
                        Preview <ExternalLink className="w-3 h-3" />
                      </a>
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleRetryDoc(doc.id)}
                            title="Retry extraction"
                            className="p-1.5 rounded-lg border border-[#E2E8ED] text-[#738091] hover:text-[#14283D]"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteDoc(doc.id)}
                            title="Delete document"
                            className="p-1.5 rounded-lg border border-[#E2E8ED] text-[#738091] hover:text-[#C84F55]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: EXTRACTION & EVIDENCE */}
      {tab === "extraction" && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-3 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#738091] px-1">Select Document</p>
            {docs.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedDocId(d.id)}
                className={`w-full text-left p-3 rounded-xl border text-xs ${
                  activeDocId === d.id ? "bg-white border-[#168C85] shadow-sm" : "bg-white/60 border-[#E2E8ED]"
                }`}
              >
                <p className="font-bold text-[#14283D]">{d.category}</p>
                <p className="text-[#738091] truncate mt-0.5">{d.filename}</p>
              </button>
            ))}
          </div>

          <div className="lg:col-span-9 space-y-5">
            {docDetails ? (
              <>
                <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
                  <div className="px-5 py-3.5 border-b border-[#E2E8ED] flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-[#14283D]">{docDetails.document.category} — Structured Fields</h3>
                      <p className="text-[11px] text-[#738091]">
                        Original extracted values are preserved immutably when manual corrections are saved.
                      </p>
                    </div>
                    <a
                      href={resolveBackendUrl(docDetails.document.signed_preview_url)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-[#168C85] inline-flex items-center gap-1"
                    >
                      Open Original File <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  <div className="divide-y divide-[#E2E8ED]">
                    {docDetails.fields.length === 0 ? (
                      <p className="p-6 text-xs text-[#738091]">No structured fields extracted from this document.</p>
                    ) : (
                      docDetails.fields.map((f) => (
                        <div key={f.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-[#14283D]">{f.field_label}</span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F5F7F8] text-[#738091]">
                                Page {f.page_number} · {f.confidence_tier} ({(f.confidence_score * 100).toFixed(0)}%)
                              </span>
                            </div>
                            {f.evidence_snippet && (
                              <p className="text-[11px] font-mono text-[#738091] bg-[#F5F7F8] px-2 py-1 rounded">
                                Evidence: &quot;{f.evidence_snippet}&quot;
                              </p>
                            )}
                            {f.corrected_value && (
                              <p className="text-[11px] text-[#31876B]">
                                Original extracted: <span className="line-through font-mono">{f.original_value}</span> → Corrected: <strong className="font-mono">{f.corrected_value}</strong>
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {editingFieldId === f.id ? (
                              <>
                                <input
                                  value={editValue}
                                  onChange={(e) => setEditValue(e.target.value)}
                                  className="px-2.5 py-1.5 rounded border border-[#168C85] text-xs font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveFieldCorrection(f.id)}
                                  className="px-2.5 py-1.5 rounded bg-[#168C85] text-white text-xs font-semibold"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingFieldId(null)}
                                  className="px-2 py-1.5 text-xs text-[#738091]"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="text-xs font-mono font-bold text-[#14283D]">{f.active_value}</span>
                                {canWrite && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingFieldId(f.id);
                                      setEditValue(f.active_value || "");
                                    }}
                                    className="p-1.5 rounded border border-[#E2E8ED] hover:bg-[#F5F7F8] text-[#738091]"
                                    title="Correct field value"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Extracted Page Text */}
                <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#738091] mb-3">Extracted Page Text</h4>
                  {docDetails.pages.map((p) => (
                    <div key={p.page_number} className="mb-3 last:mb-0">
                      <p className="text-[11px] font-mono text-[#168C85] mb-1">
                        Page {p.page_number} · Method: {p.extraction_method}
                      </p>
                      <pre className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED] text-[11px] font-mono whitespace-pre-wrap max-h-48 overflow-y-auto">
                        {p.raw_text || "[No machine-readable text extracted]"}
                      </pre>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">
                Upload a document to inspect extracted fields and page evidence.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: VERIFICATION & DISCREPANCIES */}
      {tab === "verification" && (
        <div className="space-y-4">
          {findings.length === 0 ? (
            <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center space-y-3">
              <CheckCircle2 className="w-8 h-8 text-[#31876B] mx-auto" />
              <p className="text-sm font-bold text-[#14283D]">No Discrepancies Flagged</p>
              <p className="text-xs text-[#738091]">Upload documents and click &quot;Run Verification&quot; to evaluate cross-document rules.</p>
            </div>
          ) : (
            findings.map((fn) => (
              <div key={fn.id} className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className={`px-2.5 py-0.5 rounded border text-[11px] font-bold ${severityBadgeClass(fn.severity)}`}>
                      {fn.severity}
                    </span>
                    <h3 className="text-sm font-bold text-[#14283D]">{fn.title}</h3>
                  </div>
                  <span className="text-[11px] font-mono text-[#738091]">{fn.rule_reference}</span>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED]">
                    <p className="text-[11px] font-semibold text-[#738091]">{fn.doc_a_name || "Document A"}</p>
                    <p className="font-mono font-bold text-[#14283D] mt-1">{fn.doc_a_value || "—"}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-[#C84F55]/5 border border-[#C84F55]/25">
                    <p className="text-[11px] font-semibold text-[#738091]">{fn.doc_b_name || "Document B"}</p>
                    <p className="font-mono font-bold text-[#C84F55] mt-1">{fn.doc_b_value || "—"}</p>
                  </div>
                </div>

                <div className="grid md:grid-cols-3 gap-4 text-xs">
                  <div>
                    <p className="font-bold text-[#14283D]">What &amp; Why Detected</p>
                    <p className="text-[#738091] mt-1">{fn.reason}</p>
                  </div>
                  <div>
                    <p className="font-bold text-[#14283D]">Operational Impact</p>
                    <p className="text-[#738091] mt-1">{fn.why_it_matters}</p>
                  </div>
                  <div>
                    <p className="font-bold text-[#14283D]">Recommended Next Action</p>
                    <p className="text-[#168C85] font-medium mt-1">{fn.recommended_action}</p>
                    <p className="text-[11px] text-[#738091] mt-1">Evidence: {fn.evidence_location}</p>
                  </div>
                </div>

                {fn.correction_task && (
                  <div className="pt-3 border-t border-[#E2E8ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#14283D]">Correction Owner:</span>
                      <span className="text-[#738091]">{fn.correction_task.owner_party}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#738091]">Resolution Status:</span>
                      <select
                        value={fn.correction_task.status}
                        disabled={!canWrite}
                        onChange={(e) => void handleUpdateTask(fn.correction_task!.id, e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#E2E8ED] bg-white font-semibold disabled:opacity-60"
                      >
                        {CORRECTION_STATUSES.map((s) => (
                          <option key={s} value={s}>{s.replace(/_/g, " ").toUpperCase()}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: LC INTELLIGENCE */}
      {tab === "lc" && (
        <div className="bg-white border border-[#E2E8ED] rounded-xl p-6 shadow-card space-y-5">
          {!lcData?.lc_record ? (
            <p className="text-xs text-[#738091]">No Letter of Credit uploaded in this transaction. Upload an LC PDF and run Verification to populate LC Intelligence.</p>
          ) : (
            <>
              <div className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED] text-xs text-[#233244]">
                <strong>Scope Notice:</strong> {lcData.lc_record.rule_standard_note}
              </div>
              <div className="grid sm:grid-cols-3 gap-4 text-xs">
                <div><span className="text-[#738091]">LC Number:</span> <strong className="font-mono">{lcData.lc_record.lc_number || "—"}</strong></div>
                <div><span className="text-[#738091]">Issuing Bank:</span> <strong>{lcData.lc_record.issuing_bank || "—"}</strong></div>
                <div><span className="text-[#738091]">Max Amount:</span> <strong className="font-mono">{lcData.lc_record.currency} {lcData.lc_record.max_amount || "—"}</strong></div>
                <div><span className="text-[#738091]">Expiry Date:</span> <strong className="font-mono">{lcData.lc_record.expiry_date || "—"}</strong></div>
                <div><span className="text-[#738091]">Latest Shipment:</span> <strong className="font-mono">{lcData.lc_record.latest_shipment_date || "—"}</strong></div>
                <div><span className="text-[#738091]">Presentation Period:</span> <strong>{lcData.lc_record.presentation_period_days ? `${lcData.lc_record.presentation_period_days} days` : "—"}</strong></div>
              </div>
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#14283D]">Explainable LC Checklist</h3>
                {(lcData.lc_record.checklist_results || []).map((chk: any) => (
                  <div key={chk.check_id} className="p-3.5 rounded-lg border border-[#E2E8ED] flex items-start justify-between gap-4 text-xs">
                    <div>
                      <p className="font-bold text-[#14283D]">{chk.title}</p>
                      <p className="text-[#738091] mt-0.5">{chk.detail}</p>
                      <p className="text-[10px] font-mono text-[#738091] mt-1">{chk.category_reference}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${statusBadgeClass(chk.status)}`}>
                      {chk.status}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB: INDIA EXIM COMPLIANCE */}
      {tab === "compliance" && (
        <div className="bg-white border border-[#E2E8ED] rounded-xl p-6 shadow-card space-y-3">
          {compliance.length === 0 ? (
            <p className="text-xs text-[#738091]">Run Verification to evaluate India EXIM regulatory checks.</p>
          ) : (
            compliance.map((c) => (
              <div key={c.id} className="p-4 rounded-xl border border-[#E2E8ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#168C85]">{c.rule_code}</span>
                    <span className="font-bold text-[#14283D]">{c.rule_name}</span>
                  </div>
                  <p className="text-[#233244] mt-1">{c.explanation}</p>
                  <p className="text-[11px] text-[#738091] mt-1">
                    Authority: {c.authority} ({c.jurisdiction}) · Verified: {c.last_verified_date} · Source: {c.source_reference}
                  </p>
                </div>
                <span className={`px-2.5 py-1 rounded border text-[11px] font-bold uppercase shrink-0 ${statusBadgeClass(c.status)}`}>
                  {c.status}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: AI COPILOT */}
      {tab === "copilot" && <CopilotPanel transactionId={txId} />}

      {/* TAB: REPORTS & TEAM COLLABORATION */}
      {tab === "reports" && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#14283D]">PDF Verification Reports</h3>
              {canWrite && (
                <button
                  type="button"
                  onClick={handleGenerateReport}
                  disabled={generatingReport}
                  className="px-3 py-1.5 rounded-lg bg-[#168C85] text-white text-xs font-semibold"
                >
                  {generatingReport ? "Generating..." : "New PDF Report"}
                </button>
              )}
            </div>
            <div className="space-y-2.5">
              {reports.length === 0 ? (
                <p className="text-xs text-[#738091]">No reports generated yet.</p>
              ) : (
                reports.map((r: any) => (
                  <div key={r.id} className="p-3.5 rounded-lg border border-[#E2E8ED] flex items-center justify-between text-xs">
                    <div>
                      <p className="font-mono font-bold text-[#14283D]">{r.audit_reference}</p>
                      <p className="text-[11px] text-[#738091]">{formatDate(r.created_at)} · Status: {r.overall_status}</p>
                    </div>
                    <a
                      href={resolveBackendUrl(r.download_url)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#14283D] text-white font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PDF
                    </a>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-4">
            <h3 className="text-sm font-bold text-[#14283D]">Team Notes &amp; Review Discussion</h3>
            <div className="space-y-2.5 max-h-64 overflow-y-auto">
              {comments.length === 0 ? (
                <p className="text-xs text-[#738091]">No internal notes posted yet.</p>
              ) : (
                comments.map((c: any) => (
                  <div key={c.id} className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED] text-xs">
                    <div className="flex justify-between font-semibold text-[#14283D]">
                      <span>{c.author_name}</span>
                      <span className="text-[11px] text-[#738091]">{formatDate(c.created_at)}</span>
                    </div>
                    <p className="mt-1 text-[#233244]">{c.body}</p>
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
                  className="flex-1 px-3 py-2 rounded-lg border border-[#E2E8ED] text-xs"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#14283D] text-white text-xs font-semibold">
                  Post
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
