"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FileCheck2,
  Ship,
  Upload,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface WorkspacePulseData {
  verification_state: {
    status: string;
    documents_count: number;
    missing_core_documents: string[];
    discrepancies_count: number;
    transaction_ref?: string | null;
    upload_href: string;
    is_demo: boolean;
    last_checked_at?: string | null;
  };
  checklist: {
    document_type: string;
    uploaded: boolean;
    status: string;
    verification: string;
    filename?: string | null;
    is_demo: boolean;
  }[];
  discrepancies: {
    title: string;
    severity: string;
    match_status: string;
    doc_a?: string | null;
    doc_b?: string | null;
    explanation: string;
    suggested_correction: string;
    is_demo: boolean;
  }[];
  shipments: {
    id: string;
    reference: string;
    status: string;
    origin: string;
    destination: string;
    eta?: string | null;
    carrier?: string | null;
  }[];
  risk_alerts: {
    id: string;
    title: string;
    severity: string;
    claim_type: string;
    recommended_action: string;
    status: string;
  }[];
  pending_tasks: {
    id: string;
    title: string;
    priority: string;
    status: string;
    due_date?: string | null;
  }[];
  recent_activity: {
    action: string;
    resource_type: string;
    at: string;
  }[];
  charts: {
    source: string;
    last_updated: string;
    transactions_by_status: { name: string; count: number }[];
    shipments_by_status: { name: string; count: number }[];
  };
  is_demo: boolean;
  last_updated: string;
}

interface IntelligenceDrawerPanelProps {
  pulse: WorkspacePulseData | undefined;
  isLoading: boolean;
  isOpen: boolean;
  onCloseMobile: () => void;
}

type PanelTab = "docs" | "shipments" | "risks" | "charts" | "activity";

export function IntelligenceDrawerPanel({
  pulse,
  isLoading,
  isOpen,
  onCloseMobile,
}: IntelligenceDrawerPanelProps) {
  const [tab, setTab] = useState<PanelTab>("docs");

  if (!isOpen) return null;

  const vstate = pulse?.verification_state;
  const uploadHref = vstate?.upload_href || "/app/documents";

  const panelInner = (
    <div className="flex h-full flex-col bg-[#FFFFFF]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Trade Intelligence Panel</h2>
          <p className="text-[11px] text-slate-500">
            Live workspace records
            {pulse?.is_demo ? " · Includes labelled DEMO dataset" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close Intelligence Panel"
          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Section Tabs (wrapped cleanly so all 5 stay visible without horizontal clipping) */}
      <nav
        aria-label="Intelligence Categories"
        className="flex flex-wrap gap-1 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2"
      >
        {[
          { id: "docs" as PanelTab, label: "Docs", icon: FileCheck2 },
          { id: "shipments" as PanelTab, label: "Shipments", icon: Ship },
          { id: "risks" as PanelTab, label: "Risks & Tasks", icon: AlertTriangle },
          { id: "charts" as PanelTab, label: "Insights", icon: BarChart3 },
          { id: "activity" as PanelTab, label: "Activity", icon: Activity },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all ${
                active
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white text-slate-600 hover:text-slate-900 border border-slate-200/80"
              }`}
            >
              <Icon className={`h-3 w-3 ${active ? "text-teal-400" : "text-slate-500"}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Content */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs text-[#172B3A]">
        {isLoading && !pulse && (
          <div className="rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] p-4 text-[#667789]">
            Loading live workspace verification data...
          </div>
        )}

        {tab === "docs" && (
          <>
            {/* Document Verification Checklist Card */}
            <div className="rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#173B57]">Document Verification Checklist</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    vstate?.status === "verified successfully"
                      ? "bg-[#21865B]/15 text-[#21865B]"
                      : vstate?.status === "discrepancies detected" ||
                          vstate?.status === "verification failed"
                        ? "bg-[#D85D5D]/15 text-[#D85D5D]"
                        : "bg-[#EAF3FA] text-[#1769AA]"
                  }`}
                >
                  {vstate?.status || "not checked"}
                </span>
              </div>

              <div className="mt-2.5 space-y-2">
                {(pulse?.checklist || [
                  { document_type: "Commercial Invoice", uploaded: false, status: "not uploaded", verification: "not checked", is_demo: false },
                  { document_type: "Packing List", uploaded: false, status: "not uploaded", verification: "not checked", is_demo: false },
                  { document_type: "Bill of Lading", uploaded: false, status: "not uploaded", verification: "not checked", is_demo: false },
                ]).map((row) => (
                  <div
                    key={row.document_type}
                    className="flex items-center justify-between rounded-lg border border-[#DFE6ED] bg-[#FFFFFF] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#172B3A]">
                        {row.document_type}
                        {row.is_demo && (
                          <span className="ml-1.5 rounded bg-[#EAF3FA] px-1.5 py-0.5 text-[9px] font-bold text-[#1769AA]">
                            DEMO
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-[#667789]">
                        {row.filename || row.status}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                        row.verification === "verified"
                          ? "bg-[#21865B]/10 text-[#21865B]"
                          : row.verification === "discrepancies detected"
                            ? "bg-[#D85D5D]/10 text-[#D85D5D]"
                            : "bg-[#F5F7FA] text-[#667789]"
                      }`}
                    >
                      {row.verification}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-3">
                <Link
                  href={uploadHref}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#1769AA] px-3 py-2 text-xs font-semibold text-white hover:bg-[#173B57]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Documents</span>
                </Link>
              </div>
            </div>

            {/* Discrepancy Cards */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#667789]">
                Discrepancy Findings ({pulse?.discrepancies.length || 0})
              </div>
              {(!pulse?.discrepancies || pulse.discrepancies.length === 0) ? (
                <div className="rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] p-3 text-[#667789]">
                  {vstate?.documents_count === 0
                    ? "No documents uploaded yet, so discrepancies cannot be checked."
                    : "No discrepancy records found for the current filter."}
                </div>
              ) : (
                pulse.discrepancies.map((d, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-[#DFE6ED] bg-[#FFFFFF] p-3 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#172B3A]">{d.title}</span>
                      <div className="flex items-center gap-1">
                        {d.is_demo && (
                          <span className="rounded bg-[#EAF3FA] px-1.5 py-0.5 text-[9px] font-bold text-[#1769AA]">
                            DEMO
                          </span>
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            d.severity === "CRITICAL" || d.severity === "HIGH"
                              ? "bg-[#D85D5D]/15 text-[#D85D5D]"
                              : "bg-[#D99A32]/15 text-[#9A6712]"
                          }`}
                        >
                          {d.severity}
                        </span>
                      </div>
                    </div>
                    {(d.doc_a || d.doc_b) && (
                      <div className="mt-1.5 rounded bg-[#F5F7FA] p-2 text-[11px] text-[#667789]">
                        {d.doc_a && <div>A: {d.doc_a}</div>}
                        {d.doc_b && <div>B: {d.doc_b}</div>}
                      </div>
                    )}
                    <p className="mt-1.5 text-[11px] leading-snug text-[#172B3A]">
                      {d.explanation}
                    </p>
                    <p className="mt-1 text-[11px] font-medium text-[#1769AA]">
                      Suggested fix: {d.suggested_correction}
                    </p>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {tab === "shipments" && (
          <div className="space-y-2.5">
            {(!pulse?.shipments || pulse.shipments.length === 0) ? (
              <div className="rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] p-4 text-center">
                <p className="font-semibold text-[#172B3A]">No shipments recorded yet</p>
                <p className="mt-1 text-[11px] text-[#667789]">
                  Add a sea or air shipment in Logistics to track ETAs, carriers, and customs milestones.
                </p>
                <Link
                  href="/app/shipments"
                  className="mt-3 inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#1769AA] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#173B57]"
                >
                  Open Shipments
                </Link>
              </div>
            ) : (
              pulse.shipments.map((s) => (
                <Link
                  key={s.id}
                  href="/app/shipments"
                  className="block rounded-xl border border-[#DFE6ED] bg-[#FFFFFF] p-3 hover:border-[#1769AA]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#173B57]">{s.reference}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        s.status === "delayed"
                          ? "bg-[#D85D5D]/15 text-[#D85D5D]"
                          : s.status === "delivered"
                            ? "bg-[#21865B]/15 text-[#21865B]"
                            : "bg-[#EAF3FA] text-[#1769AA]"
                      }`}
                    >
                      {s.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#172B3A]">
                    {s.origin} → {s.destination}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-[#667789]">
                    <span>Carrier: {s.carrier || "Unassigned"}</span>
                    <span>ETA: {s.eta || "Not set"}</span>
                  </div>
                </Link>
              ))
            )}
          </div>
        )}

        {tab === "risks" && (
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#667789]">
                Risk Alerts ({pulse?.risk_alerts.length || 0})
              </div>
              {(!pulse?.risk_alerts || pulse.risk_alerts.length === 0) ? (
                <div className="rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] p-3 text-[#667789]">
                  No open risk alerts recorded in this workspace.
                </div>
              ) : (
                <div className="space-y-2">
                  {pulse.risk_alerts.map((r) => (
                    <div key={r.id} className="rounded-xl border border-[#DFE6ED] bg-[#FFFFFF] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#172B3A]">{r.title}</span>
                        <span className="rounded bg-[#D85D5D]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#D85D5D]">
                          {r.severity}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#1769AA]">{r.recommended_action}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#667789]">
                Pending Operational Tasks ({pulse?.pending_tasks.length || 0})
              </div>
              {(!pulse?.pending_tasks || pulse.pending_tasks.length === 0) ? (
                <div className="rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] p-3 text-[#667789]">
                  No open operational tasks pending.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {pulse.pending_tasks.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between rounded-lg border border-[#DFE6ED] bg-[#FFFFFF] px-3 py-2"
                    >
                      <span className="min-w-0 truncate font-medium text-[#172B3A]">{t.title}</span>
                      <span className="ml-2 shrink-0 rounded bg-[#EAF3FA] px-1.5 py-0.5 text-[10px] font-semibold text-[#1769AA]">
                        {t.priority}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "charts" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] p-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#173B57]">Transactions by Status</span>
                <span className="text-[10px] text-[#667789]">Real Workspace Data</span>
              </div>
              {!pulse?.charts.transactions_by_status.length ? (
                <div className="py-6 text-center text-[11px] text-[#667789]">
                  No transaction records yet. Create a transaction to view live metrics.
                </div>
              ) : (
                <div className="mt-2 h-40 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={pulse.charts.transactions_by_status}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#DFE6ED" />
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#667789" }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#667789" }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#1769AA" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              <div className="mt-2 flex items-center justify-between border-t border-[#DFE6ED] pt-1.5 text-[10px] text-[#667789]">
                <span>Source: {pulse?.charts.source || "TradeCheck Workspace Database"}</span>
                <span>
                  Updated:{" "}
                  {pulse?.charts.last_updated
                    ? new Date(pulse.charts.last_updated).toLocaleTimeString()
                    : "Just now"}
                </span>
              </div>
            </div>
          </div>
        )}

        {tab === "activity" && (
          <div className="space-y-2">
            {(!pulse?.recent_activity || pulse.recent_activity.length === 0) ? (
              <div className="rounded-xl border border-[#DFE6ED] bg-[#F5F7FA] p-3 text-[#667789]">
                No recent activity logs recorded yet.
              </div>
            ) : (
              pulse.recent_activity.map((a, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-lg border border-[#DFE6ED] bg-[#FFFFFF] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#172B3A]">{a.action}</div>
                    <div className="text-[10px] text-[#667789]">{a.resource_type}</div>
                  </div>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1769AA]" />
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        aria-label="Trade Intelligence Sidebar"
        className="hidden h-full w-[360px] shrink-0 border-l border-[#DFE6ED] bg-[#FFFFFF] lg:block xl:w-[390px]"
      >
        {panelInner}
      </aside>

      {/* Mobile / Tablet Bottom Sheet */}
      <aside
        aria-label="Trade Intelligence Bottom Sheet"
        className="fixed inset-x-0 bottom-0 z-50 flex h-[72vh] flex-col rounded-t-2xl border-t border-[#DFE6ED] bg-[#FFFFFF] shadow-2xl lg:hidden"
      >
        {panelInner}
      </aside>
    </>
  );
}
