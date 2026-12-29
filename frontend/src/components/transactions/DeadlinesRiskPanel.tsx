"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Plus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { severityBadgeClass, statusBadgeClass } from "@/lib/utils";
import {
  accentBtnCls,
  BannerAlert,
  EmptyState,
  inputCls,
  secondaryBtnCls,
  selectCls,
  SurfaceCard,
} from "@/components/app/ui";

export function DeadlinesRiskPanel({
  transactionId,
  canWrite,
}: {
  transactionId: string;
  canWrite: boolean;
}) {
  const qc = useQueryClient();
  const [viewMode, setViewMode] = useState<"timeline" | "calendar">("timeline");
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [deadlineType, setDeadlineType] = useState("inspection");
  const [reminderDays, setReminderDays] = useState(3);
  const [error, setError] = useState<string | null>(null);

  const { data: riskScore } = useQuery<any>({
    queryKey: ["tx-risk-score", transactionId],
    queryFn: () => apiFetch(`/transactions/${transactionId}/risk-score`),
  });

  const { data: deadlines = [] } = useQuery<any[]>({
    queryKey: ["tx-deadlines", transactionId],
    queryFn: () => apiFetch(`/transactions/${transactionId}/deadlines`),
  });

  const handleAddDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !dueDate) return;
    setError(null);
    try {
      await apiFetch(`/transactions/${transactionId}/deadlines`, {
        method: "POST",
        body: JSON.stringify({
          deadline_type: deadlineType,
          title: title.trim(),
          due_date: dueDate,
          reminder_days_before: reminderDays,
        }),
      });
      setTitle("");
      setDueDate("");
      await qc.invalidateQueries({ queryKey: ["tx-deadlines", transactionId] });
      await qc.invalidateQueries({ queryKey: ["tx-risk-score", transactionId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create deadline.");
    }
  };

  const handlePatchDeadline = async (id: string, body: Record<string, any>) => {
    setError(null);
    try {
      await apiFetch(`/deadlines/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      await qc.invalidateQueries({ queryKey: ["tx-deadlines", transactionId] });
      await qc.invalidateQueries({ queryKey: ["tx-risk-score", transactionId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update deadline.");
    }
  };

  const handleDeleteDeadline = async (id: string) => {
    try {
      await apiFetch(`/deadlines/${id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["tx-deadlines", transactionId] });
      await qc.invalidateQueries({ queryKey: ["tx-risk-score", transactionId] });
    } catch {
      // silent
    }
  };

  const dims = riskScore?.dimensions;

  return (
    <div className="space-y-5">
      {error && <BannerAlert tone="error">{error}</BannerAlert>}

      {/* Upgrade 3: 3-Dimension Trade Risk Score */}
      <SurfaceCard
        title="Trade Risk Score Intelligence"
        subtitle={
          riskScore?.methodology_note ||
          "Deterministic 3-axis score dynamically updated as findings resolve."
        }
        action={
          riskScore && (
            <span className={`px-3 py-1 rounded-full border text-xs font-bold tabular-nums ${severityBadgeClass(riskScore.overall_level)}`}>
              Composite Score: {riskScore.overall_score}/100 ({riskScore.overall_level})
            </span>
          )
        }
      >
        {!dims ? (
          <p className="text-xs text-slate-500">Calculating trade risk score...</p>
        ) : (
          <div className="grid md:grid-cols-3 gap-4 text-xs">
            {[
              { key: "lc_feasibility_risk", title: "1. LC Feasibility Risk", badge: "Pre-Shipment Clauses (30%)" },
              { key: "documentation_discrepancy_risk", title: "2. Documentation Discrepancy Risk", badge: "Verified Mismatches (45%)" },
              { key: "deadline_operational_risk", title: "3. Deadline & Operational Risk", badge: "Timelines & Alerts (25%)" },
            ].map((meta) => {
              const d = dims[meta.key];
              return (
                <div key={meta.key} className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{meta.title}</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold tabular-nums ${severityBadgeClass(d.level)}`}>
                      {d.score}/100
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        d.score >= 75
                          ? "bg-red-600"
                          : d.score >= 50
                          ? "bg-amber-500"
                          : d.score >= 25
                          ? "bg-blue-500"
                          : "bg-teal-600"
                      }`}
                      style={{ width: `${Math.min(100, d.score)}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-600">{d.basis}</p>
                  {(d.drivers || []).slice(0, 4).map((dr: any, idx: number) => (
                    <div key={idx} className="text-[11px] flex items-start justify-between gap-2 text-slate-700 bg-white rounded-lg px-2.5 py-1.5 border border-slate-200/60">
                      <span className="leading-snug">{dr.label}</span>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">+{dr.points}</span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      {/* Upgrade 4: Deadline Management + Timeline/Calendar */}
      <SurfaceCard
        title="Shipment & LC Deadline Intelligence"
        subtitle="Tracks LC shipment cutoffs, expiry dates, calculated presentation windows, and cargo inspection milestones."
        action={
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("timeline")}
              className={`px-2.5 py-1 rounded-md font-medium ${viewMode === "timeline" ? "bg-slate-900 text-white" : "text-slate-600"}`}
            >
              <Clock className="w-3.5 h-3.5 inline mr-1" /> Timeline
            </button>
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={`px-2.5 py-1 rounded-md font-medium ${viewMode === "calendar" ? "bg-slate-900 text-white" : "text-slate-600"}`}
            >
              <CalendarDays className="w-3.5 h-3.5 inline mr-1" /> Calendar
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {canWrite && (
            <form onSubmit={handleAddDeadline} className="grid sm:grid-cols-5 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs">
              <select value={deadlineType} onChange={(e) => setDeadlineType(e.target.value)} className={selectCls}>
                <option value="cargo_readiness">Cargo Readiness</option>
                <option value="inspection">Pre-Shipment Inspection</option>
                <option value="certificate_prep">Certificate Preparation</option>
                <option value="customs_cutoff">Customs Port Cutoff</option>
                <option value="custom">Custom Reminder</option>
              </select>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Milestone description..."
                className={`${inputCls} sm:col-span-2`}
                required
              />
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={inputCls}
                required
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={reminderDays}
                  onChange={(e) => setReminderDays(Number(e.target.value))}
                  className={`${inputCls} w-16`}
                  title="Reminder days before"
                />
                <button type="submit" className={`${accentBtnCls} flex-1 justify-center`}>
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
            </form>
          )}

          {deadlines.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No LC or shipment deadlines tracked yet"
              description="Upload an LC and run verification to auto-populate cutoffs, or add a custom deadline above."
            />
          ) : viewMode === "timeline" ? (
            <div className="space-y-2.5">
              {deadlines.map((dl) => (
                <div
                  key={dl.id}
                  className="p-4 rounded-xl border border-slate-200/80 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${statusBadgeClass(dl.status)}`}>
                        {dl.status.replace(/_/g, " ")}
                      </span>
                      <span className="font-mono font-semibold text-slate-900">{dl.due_date}</span>
                      {dl.days_remaining !== null && dl.days_remaining !== undefined && (
                        <span className="font-mono text-[11px] text-slate-500">
                          ({dl.days_remaining < 0 ? `${Math.abs(dl.days_remaining)}d overdue` : `${dl.days_remaining}d left`})
                        </span>
                      )}
                      {dl.requires_confirmation && !dl.confirmed_at && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                          <AlertTriangle className="w-3 h-3" /> Confirm Date Calculation
                        </span>
                      )}
                    </div>
                    <h4 className="font-semibold text-slate-900">{dl.title}</h4>
                    {(dl.confirmation_note || dl.notes) && (
                      <p className="text-[11px] text-slate-600">{dl.confirmation_note || dl.notes}</p>
                    )}
                  </div>

                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {dl.requires_confirmation && !dl.confirmed_at && (
                        <button
                          type="button"
                          onClick={() => void handlePatchDeadline(dl.id, { confirm_calculation: true })}
                          className={secondaryBtnCls}
                        >
                          Confirm Date
                        </button>
                      )}
                      {dl.status !== "completed" && (
                        <button
                          type="button"
                          onClick={() => void handlePatchDeadline(dl.id, { status: "completed" })}
                          className={accentBtnCls}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Done
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteDeadline(dl.id)}
                        className="p-2 text-slate-400 hover:text-red-600"
                        title="Delete deadline"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {deadlines.map((dl) => (
                <div key={dl.id} className="rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">{dl.due_date}</span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase ${statusBadgeClass(dl.status)}`}>
                      {dl.status}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-900">{dl.title}</p>
                  <p className="text-[11px] text-slate-500 capitalize">{dl.deadline_type.replace(/_/g, " ")}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </SurfaceCard>
    </div>
  );
}
