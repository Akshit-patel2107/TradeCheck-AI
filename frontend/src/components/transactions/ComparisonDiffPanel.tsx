"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Columns,
  Download,
  Edit3,
  ExternalLink,
  FileWarning,
  Filter,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { apiFetch, resolveBackendUrl } from "@/lib/api";
import { severityBadgeClass, statusBadgeClass } from "@/lib/utils";
import {
  accentBtnCls,
  BannerAlert,
  EmptyState,
  inputCls,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SurfaceCard,
} from "@/components/app/ui";

const CORRECTION_STATUSES = [
  "open",
  "under_review",
  "correction_suggested",
  "awaiting_confirmation",
  "resolved",
  "rejected",
  "escalated",
];

interface ComparisonDiffPanelProps {
  transactionId: string;
  findings: any[];
  docs: any[];
  canWrite: boolean;
  onUpdateTaskStatus: (taskId: string, status: string) => Promise<void>;
  onJumpToDoc: (docId: string) => void;
  onGenerateCorrectedDraftPdf: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function ComparisonDiffPanel({
  transactionId,
  findings,
  docs,
  canWrite,
  onUpdateTaskStatus,
  onJumpToDoc,
  onGenerateCorrectedDraftPdf,
  onRefresh,
}: ComparisonDiffPanelProps) {
  const qc = useQueryClient();
  const [subMode, setSubMode] = useState<"discrepancies" | "matrix" | "corrections">("discrepancies");
  const [sevFilter, setSevFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [docFilter, setDocFilter] = useState("ALL");
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftVal, setDraftVal] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { data: matrix } = useQuery<{ documents: any[]; rows: any[] }>({
    queryKey: ["tx-matrix", transactionId],
    queryFn: () => apiFetch(`/transactions/${transactionId}/comparison-matrix`),
  });

  const { data: correctionDrafts = [] } = useQuery<any[]>({
    queryKey: ["tx-correction-drafts", transactionId],
    queryFn: () => apiFetch(`/transactions/${transactionId}/correction-drafts`),
  });

  const filteredFindings = findings.filter((f) => {
    if (sevFilter !== "ALL" && f.severity !== sevFilter) return false;
    const tStatus = f.correction_task?.status || "open";
    if (statusFilter !== "ALL" && tStatus !== statusFilter) return false;
    if (docFilter !== "ALL" && f.doc_a_id !== docFilter && f.doc_b_id !== docFilter) return false;
    return true;
  });

  const handleSaveDraft = async (draftId: string, status?: string) => {
    setError(null);
    try {
      await apiFetch(`/correction-drafts/${draftId}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...(editingDraftId === draftId ? { edited_value: draftVal } : {}),
          ...(status ? { status } : {}),
        }),
      });
      setEditingDraftId(null);
      await qc.invalidateQueries({ queryKey: ["tx-correction-drafts", transactionId] });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save correction draft.");
    }
  };

  return (
    <div className="space-y-4">
      {error && <BannerAlert tone="error">{error}</BannerAlert>}

      {/* Sub-view switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {[
            { id: "discrepancies", label: `Discrepancy Findings (${findings.length})`, icon: ShieldAlert },
            { id: "matrix", label: "Side-by-Side Comparison Matrix", icon: Columns },
            { id: "corrections", label: `Smart Correction Drafts (${correctionDrafts.length})`, icon: Edit3 },
          ].map((m) => {
            const Icon = m.icon;
            const active = subMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSubMode(m.id as any)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {m.label}
              </button>
            );
          })}
        </div>

        {subMode === "corrections" && canWrite && correctionDrafts.length > 0 && (
          <button type="button" onClick={() => void onGenerateCorrectedDraftPdf()} className={primaryBtnCls}>
            <Download className="w-3.5 h-3.5" />
            Download Labelled Corrected Draft PDF
          </button>
        )}
      </div>

      {/* 1. Filterable Discrepancy List */}
      {subMode === "discrepancies" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-3 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-600 mr-1">
              <Filter className="w-3.5 h-3.5 text-teal-700" /> Filters:
            </span>
            <select value={sevFilter} onChange={(e) => setSevFilter(e.target.value)} className={selectCls}>
              <option value="ALL">All Severities</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
              <option value="UNVERIFIED">UNVERIFIED</option>
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={selectCls}>
              <option value="ALL">All Task Statuses</option>
              {CORRECTION_STATUSES.map((st) => (
                <option key={st} value={st}>{st.replace(/_/g, " ")}</option>
              ))}
            </select>
            <select value={docFilter} onChange={(e) => setDocFilter(e.target.value)} className={selectCls}>
              <option value="ALL">All Documents</option>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>{d.category} ({d.filename})</option>
              ))}
            </select>
            <span className="ml-auto font-mono text-[11px] text-slate-500">
              Showing {filteredFindings.length} of {findings.length}
            </span>
          </div>

          {filteredFindings.length === 0 ? (
            <SurfaceCard>
              <EmptyState
                icon={CheckCircle2}
                title="No matching discrepancy findings"
                description={findings.length === 0 ? "Upload documents and click Run Verification to cross-check fields." : "Adjust filters above to inspect other findings."}
              />
            </SurfaceCard>
          ) : (
            filteredFindings.map((f) => (
              <SurfaceCard key={f.id}>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        {f.discrepancy_code && (
                          <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-900 text-white">
                            {f.discrepancy_code}
                          </span>
                        )}
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${severityBadgeClass(f.severity)}`}>
                          {f.severity}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 uppercase">
                          {f.category} · {f.match_status.replace(/_/g, " ")}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 mt-1.5">{f.title}</h3>
                    </div>

                    {f.correction_task && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500">Task Status:</span>
                        <select
                          disabled={!canWrite}
                          value={f.correction_task.status}
                          onChange={(e) => void onUpdateTaskStatus(f.correction_task!.id, e.target.value)}
                          className={selectCls}
                        >
                          {CORRECTION_STATUSES.map((st) => (
                            <option key={st} value={st}>{st.replace(/_/g, " ")}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="grid md:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-200/80 flex items-start justify-between gap-2">
                      <div>
                        <span className="text-slate-500 font-semibold">{f.doc_a_name || "Document / Requirement"}</span>
                        <p className="mt-1 font-mono font-semibold text-slate-900">{f.doc_a_value || "—"}</p>
                      </div>
                      {f.doc_a_id && (
                        <button
                          type="button"
                          onClick={() => onJumpToDoc(f.doc_a_id)}
                          className="text-[11px] font-semibold text-teal-700 hover:underline inline-flex items-center gap-1 shrink-0"
                        >
                          Inspect <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-200/80 flex items-start justify-between gap-2">
                      <div>
                        <span className="text-slate-500 font-semibold">{f.doc_b_name || "Compared Against"}</span>
                        <p className="mt-1 font-mono font-semibold text-slate-900">{f.doc_b_value || "—"}</p>
                      </div>
                      {f.doc_b_id && (
                        <button
                          type="button"
                          onClick={() => onJumpToDoc(f.doc_b_id)}
                          className="text-[11px] font-semibold text-teal-700 hover:underline inline-flex items-center gap-1 shrink-0"
                        >
                          Inspect <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid md:grid-cols-2 gap-4 text-xs">
                    <div className="space-y-1">
                      <p className="text-slate-700"><strong>Reason:</strong> {f.reason}</p>
                      <p className="text-slate-600"><strong>Why It Matters:</strong> {f.why_it_matters}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        Evidence: {f.evidence_location || "—"} · Ref: {f.rule_reference || "—"}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-lg bg-teal-50/60 border border-teal-200/70 space-y-1">
                      <span className="font-semibold text-teal-900">Recommended Corrective Action</span>
                      <p className="text-teal-800">{f.recommended_action}</p>
                      {f.correction_task && (
                        <p className="text-[11px] text-teal-700">Owner Party: {f.correction_task.owner_party}</p>
                      )}
                    </div>
                  </div>
                </div>
              </SurfaceCard>
            ))
          )}
        </div>
      )}

      {/* 2. Interactive Side-by-Side Comparison Matrix */}
      {subMode === "matrix" && (
        <SurfaceCard
          title="Side-by-Side Document & LC Field Comparison"
          subtitle="Verified field values across LC stipulation and uploaded trade documents with page references (click any cell to jump to extracted evidence)."
          noPadding
        >
          {!matrix || matrix.rows.length === 0 ? (
            <EmptyState
              icon={Columns}
              title="No extracted fields to compare yet"
              description="Upload documents and click Run Verification to populate side-by-side field alignment."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="p-3 sticky left-0 bg-slate-50 z-10">Field</th>
                    <th className="p-3 min-w-[160px]">LC Stipulation</th>
                    {matrix.documents.map((d) => (
                      <th key={d.id} className="p-3 min-w-[180px]">
                        <button type="button" onClick={() => onJumpToDoc(d.id)} className="text-left hover:text-teal-700">
                          <span className="block font-semibold text-slate-900">{d.category}</span>
                          <span className="block font-mono text-[10px] text-slate-500 truncate max-w-[170px]">{d.filename}</span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matrix.rows.map((row) => (
                    <tr key={row.field_key} className="hover:bg-slate-50/50">
                      <td className="p-3 sticky left-0 bg-white z-10 border-r border-slate-100 font-semibold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-2 w-2 rounded-full shrink-0 ${
                              row.status === "mismatch"
                                ? "bg-red-500"
                                : row.status === "review"
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                            }`}
                          />
                          <span>{row.field_label}</span>
                        </div>
                      </td>
                      <td className="p-3 font-mono text-[11px] text-teal-900 bg-teal-50/30">
                        {row.lc_requirement || "—"}
                      </td>
                      {row.cells.map((c: any) => (
                        <td key={c.document_id} className="p-3 align-top">
                          {c.value ? (
                            <button
                              type="button"
                              onClick={() => onJumpToDoc(c.document_id)}
                              className="text-left group w-full"
                              title={c.evidence_snippet || "Click to inspect extracted page evidence"}
                            >
                              <span className={`font-mono font-semibold ${row.status === "mismatch" ? "text-red-700" : "text-slate-900"} group-hover:underline`}>
                                {c.value}
                              </span>
                              <span className="block text-[10px] font-mono text-slate-500 mt-0.5">
                                Page {c.page_number || 1} {c.corrected ? "· Edited" : ""}
                              </span>
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfaceCard>
      )}

      {/* 3. Smart Document Correction Workspace */}
      {subMode === "corrections" && (
        <SurfaceCard
          title="Smart Document Correction Workspace"
          subtitle="Review AI-suggested corrections against expected LC / reference values. Original uploaded documents remain untouched."
        >
          {correctionDrafts.length === 0 ? (
            <EmptyState
              icon={FileWarning}
              title="No pending document corrections"
              description="Run Verification on uploaded documents to auto-generate field correction proposals."
            />
          ) : (
            <div className="space-y-3">
              {correctionDrafts.map((cd) => (
                <div key={cd.id} className="p-4 rounded-xl border border-slate-200/80 bg-white space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${statusBadgeClass(cd.status)}`}>
                        {cd.status.replace(/_/g, " ")}
                      </span>
                      <span className="font-semibold text-slate-900">{cd.field_label}</span>
                      <span className="text-[11px] font-mono text-slate-500">({cd.document_filename})</span>
                    </div>
                    {canWrite && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSaveDraft(cd.id, "approved")}
                          className={accentBtnCls}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveDraft(cd.id, "rejected")}
                          className={secondaryBtnCls}
                        >
                          <XCircle className="w-3.5 h-3.5 text-red-600" /> Reject
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="p-2.5 rounded-lg bg-red-50/50 border border-red-200/60">
                      <span className="text-[10px] font-semibold text-red-800 uppercase">Original Document Value</span>
                      <p className="mt-1 font-mono font-semibold text-red-900">{cd.original_value || "—"}</p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                      <span className="text-[10px] font-semibold text-slate-600 uppercase">Expected Value (LC / Ref)</span>
                      <p className="mt-1 font-mono font-semibold text-slate-900">{cd.expected_value || "—"}</p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-teal-50/60 border border-teal-200/70">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold text-teal-900 uppercase">Suggested Correction</span>
                        {canWrite && editingDraftId !== cd.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDraftId(cd.id);
                              setDraftVal(cd.edited_value || cd.suggested_value || "");
                            }}
                            className="text-[10px] font-semibold text-teal-700 hover:underline"
                          >
                            Edit
                          </button>
                        )}
                      </div>
                      {editingDraftId === cd.id ? (
                        <div className="mt-1 flex gap-1.5">
                          <input value={draftVal} onChange={(e) => setDraftVal(e.target.value)} className={`${inputCls} py-1 font-mono`} />
                          <button type="button" onClick={() => void handleSaveDraft(cd.id)} className={accentBtnCls}>Save</button>
                        </div>
                      ) : (
                        <p className="mt-1 font-mono font-semibold text-teal-900">{cd.edited_value || cd.suggested_value}</p>
                      )}
                    </div>
                  </div>
                  <p className="text-slate-600"><strong>Explanation:</strong> {cd.explanation}</p>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      )}
    </div>
  );
}
