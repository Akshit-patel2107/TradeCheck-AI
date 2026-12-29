"use client";

import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileWarning,
  Landmark,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { severityBadgeClass, statusBadgeClass } from "@/lib/utils";
import {
  accentBtnCls,
  BannerAlert,
  EmptyState,
  inputCls,
  primaryBtnCls,
  secondaryBtnCls,
  SurfaceCard,
} from "@/components/app/ui";

interface LCWorkspacePanelProps {
  transactionId: string;
  lcRecord: any | null;
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}

export function LCWorkspacePanel({ transactionId, lcRecord, canWrite, onRefresh }: LCWorkspacePanelProps) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generatingAm, setGeneratingAm] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [customIssueTitle, setCustomIssueTitle] = useState("");
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftWordingEdit, setDraftWordingEdit] = useState("");

  const [form, setForm] = useState<Record<string, any>>({});

  useEffect(() => {
    if (!lcRecord) return;
    setForm({
      lc_number: lcRecord.lc_number || "",
      issuing_bank: lcRecord.issuing_bank || "",
      advising_bank: lcRecord.advising_bank || "",
      applicant: lcRecord.applicant || "",
      beneficiary: lcRecord.beneficiary || "",
      currency: lcRecord.currency || "USD",
      max_amount: lcRecord.max_amount ?? "",
      tolerance_pct: lcRecord.tolerance_pct ?? "",
      latest_shipment_date: lcRecord.latest_shipment_date || "",
      expiry_date: lcRecord.expiry_date || "",
      expiry_place: lcRecord.expiry_place || "",
      presentation_period_days: lcRecord.presentation_period_days ?? "",
      port_of_loading: lcRecord.port_of_loading || "",
      port_of_discharge: lcRecord.port_of_discharge || "",
      partial_shipment: lcRecord.partial_shipment || "",
      transshipment: lcRecord.transshipment || "",
      shipping_conditions: lcRecord.shipping_conditions || "",
      insurance_requirements: lcRecord.insurance_requirements || "",
      special_conditions: lcRecord.special_conditions || "",
      applicable_rules: lcRecord.applicable_rules || "UCP 600 / ISBP 821 (Reference)",
      goods_description: lcRecord.goods_description || "",
      required_certificates: (lcRecord.required_certificates || []).join(", "),
    });
  }, [lcRecord]);

  const { data: amendments = [] } = useQuery<any[]>({
    queryKey: ["tx-lc-amendments", transactionId],
    queryFn: () => apiFetch(`/transactions/${transactionId}/lc/amendments`),
  });

  const handleSaveLC = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, any> = {
        lc_number: form.lc_number || null,
        issuing_bank: form.issuing_bank || null,
        advising_bank: form.advising_bank || null,
        applicant: form.applicant || null,
        beneficiary: form.beneficiary || null,
        currency: form.currency || null,
        max_amount: form.max_amount === "" ? null : Number(form.max_amount),
        tolerance_pct: form.tolerance_pct === "" ? null : Number(form.tolerance_pct),
        latest_shipment_date: form.latest_shipment_date || null,
        expiry_date: form.expiry_date || null,
        expiry_place: form.expiry_place || null,
        presentation_period_days: form.presentation_period_days === "" ? null : Number(form.presentation_period_days),
        port_of_loading: form.port_of_loading || null,
        port_of_discharge: form.port_of_discharge || null,
        partial_shipment: form.partial_shipment || null,
        transshipment: form.transshipment || null,
        shipping_conditions: form.shipping_conditions || null,
        insurance_requirements: form.insurance_requirements || null,
        special_conditions: form.special_conditions || null,
        applicable_rules: form.applicable_rules || null,
        goods_description: form.goods_description || null,
        required_certificates: String(form.required_certificates || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };
      await apiFetch(`/transactions/${transactionId}/lc`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setEditing(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update LC record.");
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateAmendment = async (issue: { title: string; source?: string; original_clause?: string; reason?: string }) => {
    setGeneratingAm(true);
    setError(null);
    try {
      await apiFetch(`/transactions/${transactionId}/lc/amendments`, {
        method: "POST",
        body: JSON.stringify({ issues: [issue] }),
      });
      await qc.invalidateQueries({ queryKey: ["tx-lc-amendments", transactionId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate LC amendment draft.");
    } finally {
      setGeneratingAm(false);
    }
  };

  const handleUpdateDraft = async (id: string, body: Record<string, any>) => {
    setError(null);
    try {
      await apiFetch(`/lc/amendments/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setEditingDraftId(null);
      await qc.invalidateQueries({ queryKey: ["tx-lc-amendments", transactionId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update amendment draft.");
    }
  };

  const handleDeleteDraft = async (id: string) => {
    try {
      await apiFetch(`/lc/amendments/${id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["tx-lc-amendments", transactionId] });
    } catch {
      // silent
    }
  };

  const copyText = (id: string, txt: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(txt);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    }
  };

  const exportAmendmentTxt = (draft: any) => {
    const content = [
      `TRADECHECK AI — LC AMENDMENT DRAFT (FOR HUMAN REVIEW ONLY — NEVER AUTO-SUBMITTED)`,
      `Title: ${draft.title}`,
      `Status: ${draft.status.toUpperCase()}`,
      `Source: ${draft.discrepancy_source || "LC Review"}`,
      "",
      `PROPOSED AMENDMENT WORDING:`,
      draft.proposed_wording,
      "",
      `ALTERNATIVE WORDING:`,
      draft.alternative_wording || "N/A",
      "",
      `REASON & JUSTIFICATION:`,
      draft.amendment_reason,
      draft.business_justification || "",
      "",
      `BUYER COMMUNICATION DRAFT:`,
      draft.buyer_communication || "",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LC_Amendment_Draft_${draft.id.slice(0, 8)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const feasibility: any[] = lcRecord?.feasibility_findings || [];

  return (
    <div className="space-y-5">
      {error && <BannerAlert tone="error">{error}</BannerAlert>}

      <SurfaceCard
        title="Smart Letter of Credit Intelligence"
        subtitle={
          lcRecord?.rule_standard_note ||
          "Structured LC terms, pre-shipment feasibility analysis, and human-reviewed amendment proposals (never auto-submitted)."
        }
        action={
          canWrite && (
            <button type="button" onClick={() => setEditing((v) => !v)} className={secondaryBtnCls}>
              <Edit3 className="w-3.5 h-3.5" />
              {editing ? "Cancel Edit" : lcRecord ? "Edit LC Fields" : "Enter LC Details Manually"}
            </button>
          )
        }
      >
        {editing ? (
          <form onSubmit={handleSaveLC} className="space-y-4">
            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              {[
                ["lc_number", "LC Number"],
                ["issuing_bank", "Issuing Bank"],
                ["advising_bank", "Advising Bank"],
                ["applicant", "Applicant (Buyer)"],
                ["beneficiary", "Beneficiary (Exporter)"],
                ["currency", "Currency"],
                ["max_amount", "Credit Amount"],
                ["tolerance_pct", "Tolerance (%)"],
                ["latest_shipment_date", "Latest Shipment Date (YYYY-MM-DD)"],
                ["expiry_date", "Expiry Date (YYYY-MM-DD)"],
                ["expiry_place", "Expiry Place"],
                ["presentation_period_days", "Presentation Period (Days)"],
                ["port_of_loading", "Port of Loading"],
                ["port_of_discharge", "Port of Discharge"],
                ["partial_shipment", "Partial Shipment Condition"],
                ["transshipment", "Transshipment Condition"],
                ["applicable_rules", "Applicable Rules"],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="block font-medium text-[var(--tc-ink-muted)] mb-1">{label}</label>
                  <input
                    value={form[key] ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                    className={inputCls}
                  />
                </div>
              ))}
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-[var(--tc-ink-muted)] mb-1">Required Certificates (comma separated)</label>
                <input
                  value={form.required_certificates ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, required_certificates: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--tc-ink-muted)] mb-1">Shipping Conditions</label>
                <input
                  value={form.shipping_conditions ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, shipping_conditions: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--tc-ink-muted)] mb-1">Insurance Requirements</label>
                <input
                  value={form.insurance_requirements ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, insurance_requirements: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--tc-ink-muted)] mb-1">Special Conditions (SWIFT 47A)</label>
                <input
                  value={form.special_conditions ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, special_conditions: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="submit" disabled={saving} className={accentBtnCls}>
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Save &amp; Re-evaluate LC Feasibility
              </button>
            </div>
          </form>
        ) : !lcRecord ? (
          <EmptyState
            icon={Landmark}
            title="No Letter of Credit parsed yet"
            description="Upload a Letter of Credit PDF in Documents and click Run Verification, or click Enter LC Details Manually."
          />
        ) : (
          <div className="space-y-5">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {[
                ["LC Number", lcRecord.lc_number],
                ["Issuing Bank", lcRecord.issuing_bank],
                ["Advising Bank", lcRecord.advising_bank],
                ["Applicant / Buyer", lcRecord.applicant],
                ["Beneficiary / Exporter", lcRecord.beneficiary],
                ["Credit Amount", `${lcRecord.currency || ""} ${lcRecord.max_amount ?? "—"}`],
                ["Latest Shipment", lcRecord.latest_shipment_date],
                ["Expiry Date & Place", `${lcRecord.expiry_date || "—"} (${lcRecord.expiry_place || "—"})`],
                ["Presentation Window", lcRecord.presentation_period_days ? `${lcRecord.presentation_period_days} days` : "Unstated (Confirm 48)"],
                ["Port of Loading", lcRecord.port_of_loading],
                ["Port of Discharge", lcRecord.port_of_discharge],
                ["Partial / Transshipment", `${lcRecord.partial_shipment || "—"} / ${lcRecord.transshipment || "—"}`],
                ["Insurance Clause", lcRecord.insurance_requirements],
                ["Shipping Conditions", lcRecord.shipping_conditions],
                ["Applicable Rules", lcRecord.applicable_rules],
                ["Required Certificates", (lcRecord.required_certificates || []).join(", ") || "None specified"],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 min-w-0">
                  <span className="text-[11px] text-slate-500">{label}</span>
                  <p className="mt-1 font-semibold text-slate-900 break-words">{val || "—"}</p>
                </div>
              ))}
            </div>

            {lcRecord.special_conditions && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs">
                <p className="font-semibold text-amber-900">Special LC Conditions (Field 47A)</p>
                <p className="mt-1 text-amber-800 whitespace-pre-line">{lcRecord.special_conditions}</p>
              </div>
            )}

            {/* Pre-Shipment Feasibility Risks */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  Pre-Shipment Feasibility Analysis ({feasibility.length} Operational Risk Checks)
                </h3>
                <span className="text-[11px] text-slate-500">
                  Pre-shipment risk warnings are separate from confirmed post-dispatch discrepancies
                </span>
              </div>
              {feasibility.length === 0 ? (
                <p className="text-xs text-slate-500">No high-friction pre-shipment clauses flagged on this LC.</p>
              ) : (
                <div className="space-y-2.5">
                  {feasibility.map((item: any) => (
                    <div key={item.id} className="p-4 rounded-xl border border-slate-200/80 bg-white space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${severityBadgeClass(item.severity)}`}>
                            {item.severity}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-semibold">
                            Pre-Shipment Risk · {(Number(item.confidence || 0.85) * 100).toFixed(0)}% conf
                          </span>
                          <h4 className="font-semibold text-slate-900">{item.issue_title}</h4>
                        </div>
                        {canWrite && (
                          <button
                            type="button"
                            disabled={generatingAm}
                            onClick={() =>
                              void handleGenerateAmendment({
                                title: item.issue_title,
                                source: "LC Pre-Shipment Feasibility",
                                original_clause: item.original_clause,
                                reason: item.reason,
                              })
                            }
                            className={secondaryBtnCls}
                          >
                            <Sparkles className="w-3.5 h-3.5 text-[var(--tc-teal)]" />
                            Draft Amendment
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg">
                        Clause: {item.original_clause}
                      </p>
                      <p className="text-slate-700"><strong>Why it creates operational risk:</strong> {item.reason}</p>
                      <p className="text-slate-600"><strong>Business Impact:</strong> {item.business_impact}</p>
                      <p className="text-teal-800"><strong>Recommended Action:</strong> {item.recommended_action}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Documentary Checklist */}
            <div className="space-y-2.5">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                Explainable Documentary Consistency Checklist
              </h3>
              {(lcRecord.checklist_results || []).map((chk: any) => (
                <div
                  key={chk.check_id}
                  className="p-3.5 rounded-lg border border-slate-200/80 flex items-start justify-between gap-4 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{chk.title}</p>
                    <p className="text-slate-600 mt-0.5">{chk.detail}</p>
                    <p className="text-[10px] font-mono text-slate-500 mt-1">{chk.category_reference}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {chk.status !== "pass" && canWrite && (
                      <button
                        type="button"
                        disabled={generatingAm}
                        onClick={() =>
                          void handleGenerateAmendment({
                            title: chk.title,
                            source: chk.check_id,
                            reason: chk.detail,
                          })
                        }
                        className="text-[11px] font-semibold text-teal-700 hover:underline"
                      >
                        Draft Amendment
                      </button>
                    )}
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${statusBadgeClass(chk.status)}`}>
                      {chk.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </SurfaceCard>

      {/* LC Amendment Intelligence */}
      <SurfaceCard
        title="LC Amendment Intelligence (Draft Only — Never Auto-Submitted)"
        subtitle="Generate SWIFT MT707 wording proposals & buyer communication letters. Review and edit before manual dispatch to buyer/bank."
        action={
          canWrite && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customIssueTitle.trim()) return;
                void handleGenerateAmendment({ title: customIssueTitle.trim(), source: "Manual User Selection" });
                setCustomIssueTitle("");
              }}
              className="flex items-center gap-2"
            >
              <input
                value={customIssueTitle}
                onChange={(e) => setCustomIssueTitle(e.target.value)}
                placeholder="Custom clause or issue to amend..."
                className={`${inputCls} w-56 text-xs`}
              />
              <button type="submit" disabled={generatingAm} className={accentBtnCls}>
                {generatingAm ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Draft
              </button>
            </form>
          )
        }
      >
        {amendments.length === 0 ? (
          <EmptyState
            icon={FileWarning}
            title="No LC amendment drafts yet"
            description="Click 'Draft Amendment' next to any pre-shipment feasibility risk or failed LC check above."
          />
        ) : (
          <div className="space-y-4">
            {amendments.map((am) => (
              <div key={am.id} className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${statusBadgeClass(am.status)}`}>
                        {am.status}
                      </span>
                      <h4 className="font-semibold text-slate-900">{am.title}</h4>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">Source: {am.discrepancy_source || "LC Review"}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canWrite && am.status !== "approved" && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateDraft(am.id, { status: "approved" })}
                        className={accentBtnCls}
                      >
                        Approve Draft
                      </button>
                    )}
                    <button type="button" onClick={() => copyText(am.id, am.proposed_wording)} className={secondaryBtnCls}>
                      <Copy className="w-3.5 h-3.5" />
                      {copiedId === am.id ? "Copied" : "Copy Wording"}
                    </button>
                    <button type="button" onClick={() => exportAmendmentTxt(am)} className={primaryBtnCls}>
                      <Download className="w-3.5 h-3.5" />
                      Export
                    </button>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteDraft(am.id)}
                        className="p-2 text-slate-400 hover:text-red-600"
                        title="Delete draft"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {editingDraftId === am.id ? (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={draftWordingEdit}
                      onChange={(e) => setDraftWordingEdit(e.target.value)}
                      className={`${inputCls} w-full`}
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleUpdateDraft(am.id, { proposed_wording: draftWordingEdit })}
                        className={accentBtnCls}
                      >
                        Save Wording
                      </button>
                      <button type="button" onClick={() => setEditingDraftId(null)} className={secondaryBtnCls}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-teal-50/60 border border-teal-200/70 p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-teal-900">Proposed Amendment Wording</span>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDraftId(am.id);
                            setDraftWordingEdit(am.proposed_wording);
                          }}
                          className="text-[11px] font-semibold text-teal-700 hover:underline"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                    <p className="text-slate-800 whitespace-pre-line">{am.proposed_wording}</p>
                  </div>
                )}

                {am.alternative_wording && (
                  <p className="text-slate-600"><strong>Alternative Wording:</strong> {am.alternative_wording}</p>
                )}
                <p className="text-slate-600"><strong>Reason &amp; Justification:</strong> {am.amendment_reason} {am.business_justification}</p>

                {am.buyer_communication && (
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">Buyer Request Letter Draft</span>
                      <button
                        type="button"
                        onClick={() => copyText(`${am.id}_buyer`, am.buyer_communication)}
                        className="text-[11px] font-semibold text-teal-700 hover:underline"
                      >
                        {copiedId === `${am.id}_buyer` ? "Copied!" : "Copy Email"}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-700 whitespace-pre-line font-mono">{am.buyer_communication}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
