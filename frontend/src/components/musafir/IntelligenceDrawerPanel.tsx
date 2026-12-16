"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronsRight,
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
    <div className="flex h-full flex-col bg-[var(--tc-surface)]">
      {/* Header with >> Collapse Button (Ref 3 Info Panel) */}
      <div className="flex items-center justify-between border-b border-[var(--tc-border)] px-4 py-3.5">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--tc-ink)]">Info · Intelligence</h2>
          <p className="text-[11px] text-[var(--tc-ink-muted)]">
            Live context &amp; sources
            {pulse?.is_demo ? " · DEMO dataset" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close Intelligence Panel"
          title="Collapse Intelligence Panel"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--tc-ink-muted)] hover:bg-[var(--tc-surface-subtle)] hover:text-[var(--tc-ink)]"
        >
          <ChevronsRight className="hidden h-4 w-4 lg:block" />
          <X className="h-4 w-4 lg:hidden" />
        </button>
      </div>

      {/* Conversation Context + Linked Transaction + Tags Strip */}
      {vstate && (
        <div className="border-b border-[var(--tc-border)] bg-[var(--tc-surface-subtle)]/55 px-4 py-3 text-[11px] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--tc-ink-muted)]">Linked Transaction</span>
            {vstate.transaction_ref ? (
              <Link href={uploadHref} className="font-mono font-semibold text-[var(--tc-blue)] hover:underline">
                {vstate.transaction_ref}
              </Link>
            ) : (
              <span className="font-medium text-[var(--tc-ink)]">All Org Records</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="tc-chip bg-[var(--tc-surface)] border border-[var(--tc-border)] px-2 py-0.5 text-[10px] font-medium text-[var(--tc-ink-body)]">
              Docs: {vstate.documents_count}
            </span>
            <span className="tc-chip bg-[var(--tc-red-soft)] border border-[var(--tc-red)]/25 px-2 py-0.5 text-[10px] font-medium text-[var(--tc-red)]">
              Discrepancies: {vstate.discrepancies_count}
            </span>
            {pulse?.is_demo && (
              <span className="tc-chip bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 px-2 py-0.5 text-[10px] font-semibold text-[#9C6812]">
                DEMO
              </span>
            )}
          </div>
        </div>
      )}

      {/* Section Tabs (wrapped cleanly so all 5 stay visible) */}
      <nav
        aria-label="Intelligence Categories"
        className="flex flex-wrap gap-1 border-b border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-3 py-2"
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
              className={`tc-chip inline-flex min-h-[30px] items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold transition-all ${
                active
                  ? "bg-[var(--tc-navy)] text-white shadow-sm"
                  : "bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)] border border-[var(--tc-border)]"
              }`}
            >
              <Icon className={`h-3 w-3 ${active ? "text-[var(--tc-teal-bright)]" : ""}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Content */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 pb-6 lg:pb-4 text-xs text-[var(--tc-ink)]">
        {isLoading && !pulse && (
          <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-4 text-[var(--tc-ink-muted)]">
            Loading live workspace verification data...
          </div>
        )}

        {tab === "docs" && (
          <>
            {/* Document Verification Checklist Card */}
            <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-semibold text-[var(--tc-ink)]">Document Checklist</span>
                <span
                  className={`tc-chip px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    vstate?.status === "verified successfully"
                      ? "bg-[var(--tc-green-soft)] text-[var(--tc-green)]"
                      : vstate?.status === "discrepancies detected" ||
                          vstate?.status === "verification failed"
                        ? "bg-[var(--tc-red-soft)] text-[var(--tc-red)]"
                        : "bg-[var(--tc-blue-soft)] text-[var(--tc-blue)]"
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
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-semibold text-[var(--tc-ink)]">
                        <span className="truncate" title={row.document_type}>{row.document_type}</span>
                        {row.is_demo && (
                          <span className="tc-chip bg-[var(--tc-blue-soft)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--tc-blue)]">
                            DEMO
                          </span>
                        )}
                      </div>
                      <div title={row.filename || row.status} className="truncate text-[11px] text-[var(--tc-ink-muted)]">
                        {row.filename || row.status}
                      </div>
                    </div>
                    <span
                      className={`tc-chip px-2 py-0.5 text-[10px] font-semibold ${
                        row.verification === "verified"
                          ? "bg-[var(--tc-green-soft)] text-[var(--tc-green)]"
                          : row.verification === "discrepancies detected"
                            ? "bg-[var(--tc-red-soft)] text-[var(--tc-red)]"
                            : "bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)]"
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
                  className="tc-btn inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 bg-[var(--tc-blue)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--tc-navy)]"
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
        className="hidden h-full w-[360px] shrink-0 border-l border-[var(--tc-border)] bg-[var(--tc-surface)] lg:block xl:w-[390px]"
      >
        {panelInner}
      </aside>

      {/* Mobile / Tablet Bottom Sheet */}
      <div
        onClick={onCloseMobile}
        className="fixed inset-0 z-50 flex items-end bg-[var(--tc-navy)]/40 backdrop-blur-[2px] lg:hidden"
      >
        <aside
          aria-label="Trade Intelligence Bottom Sheet"
          onClick={(e) => e.stopPropagation()}
          className="flex h-[78dvh] w-full flex-col overflow-hidden rounded-t-[24px] border-t border-[var(--tc-border)] bg-[var(--tc-surface)] shadow-2xl"
        >
          {panelInner}
        </aside>
      </div>
    </>
  );
}
