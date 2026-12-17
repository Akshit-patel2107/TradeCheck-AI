"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  MoreHorizontal,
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

const PRIMARY_TABS: { id: PanelTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "docs", label: "Docs", icon: FileCheck2 },
  { id: "shipments", label: "Shipments", icon: Ship },
  { id: "risks", label: "Risks & Tasks", icon: AlertTriangle },
];

const SECONDARY_TABS: { id: PanelTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "charts", label: "Insights", icon: BarChart3 },
  { id: "activity", label: "Activity", icon: Activity },
];

function compactVerificationLabel(verification: string, uploaded: boolean): string {
  if (!uploaded && verification === "not checked") return "Missing";
  switch (verification) {
    case "verified":
    case "verified successfully":
      return "Verified";
    case "discrepancies detected":
    case "verification failed":
      return "Flagged";
    case "not checked":
      return "Pending";
    default:
      return verification;
  }
}

export function IntelligenceDrawerPanel({
  pulse,
  isLoading,
  isOpen,
  onCloseMobile,
}: IntelligenceDrawerPanelProps) {
  const [tab, setTab] = useState<PanelTab>("docs");
  const [moreOpen, setMoreOpen] = useState(false);

  if (!isOpen) return null;

  const vstate = pulse?.verification_state;
  const uploadHref = vstate?.upload_href || "/app/documents";
  const activeSecondary = SECONDARY_TABS.find((s) => s.id === tab);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Info and Trade Intelligence Drawer"
      onClick={() => {
        setMoreOpen(false);
        onCloseMobile();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-[var(--tc-navy)]/25 backdrop-blur-[2px]"
    >
      <aside
        aria-label="Trade Intelligence Drawer"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[420px] flex-col border-l border-[var(--tc-border)] bg-[var(--tc-surface)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--tc-border)] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-[var(--tc-ink)]">Info · Intelligence</h2>
            <p className="mt-0.5 text-[11px] text-[var(--tc-ink-muted)]">
              Live workspace context{pulse?.is_demo ? " · Demo sample" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close Intelligence Drawer"
            title="Close Intelligence Drawer"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)] transition-colors hover:border-[var(--tc-blue)] hover:text-[var(--tc-ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Context & Compact Single-Pill Summary */}
        {vstate && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--tc-border)] bg-[var(--tc-surface-subtle)]/65 px-5 py-3 text-[11px]">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="text-[var(--tc-ink-muted)]">Scope:</span>
              {vstate.transaction_ref ? (
                <Link
                  href={uploadHref}
                  className="truncate font-mono font-semibold text-[var(--tc-blue)] hover:underline"
                >
                  {vstate.transaction_ref}
                </Link>
              ) : (
                <span className="truncate font-medium text-[var(--tc-ink)]">All Org Records</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="tc-chip tc-num border border-[var(--tc-border)] bg-[var(--tc-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--tc-ink-body)]">
                {vstate.documents_count} Docs
              </span>
              <span
                className={`tc-chip tc-num border px-2.5 py-0.5 text-[11px] font-semibold ${
                  vstate.discrepancies_count > 0
                    ? "border-[var(--tc-red)]/25 bg-[var(--tc-red-soft)] text-[var(--tc-red)]"
                    : "border-[var(--tc-green)]/25 bg-[var(--tc-green-soft)] text-[var(--tc-green)]"
                }`}
              >
                {vstate.discrepancies_count} Issues
              </span>
            </div>
          </div>
        )}

        {/* Single-Row Tab Bar + Overflow Menu */}
        <nav
          aria-label="Intelligence Categories"
          className="relative flex flex-nowrap items-center justify-between gap-1.5 border-b border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-4 py-2.5"
        >
          <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
            {PRIMARY_TABS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setMoreOpen(false);
                  }}
                  className={`tc-chip inline-flex h-[32px] shrink-0 items-center gap-1.5 px-3 text-[11px] font-semibold transition-all ${
                    active
                      ? "bg-[var(--tc-navy)] text-white shadow-sm"
                      : "border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:border-[var(--tc-blue)]/40 hover:text-[var(--tc-ink)]"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? "text-[var(--tc-teal-bright)]" : ""}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-label="More intelligence views"
              className={`tc-chip inline-flex h-[32px] items-center gap-1 px-2.5 text-[11px] font-semibold transition-all ${
                activeSecondary
                  ? "bg-[var(--tc-navy)] text-white shadow-sm"
                  : "border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:border-[var(--tc-blue)]/40 hover:text-[var(--tc-ink)]"
              }`}
            >
              <MoreHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span>{activeSecondary ? activeSecondary.label : "More"}</span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-75" />
            </button>

            {moreOpen && (
              <div
                role="menu"
                className="absolute right-0 top-[38px] z-20 w-40 rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface)] p-1.5 shadow-xl"
              >
                {SECONDARY_TABS.map((sec) => {
                  const Icon = sec.icon;
                  const active = tab === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setTab(sec.id);
                        setMoreOpen(false);
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                        active
                          ? "bg-[var(--tc-navy)] text-white"
                          : "text-[var(--tc-ink-body)] hover:bg-[var(--tc-surface-subtle)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{sec.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs text-[var(--tc-ink)]">
          {isLoading && !pulse && (
            <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-4 text-[var(--tc-ink-muted)]">
              Loading live workspace verification data...
            </div>
          )}

          {tab === "docs" && (
            <>
              {/* Document Checklist */}
              <div className="rounded-2xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-[13px] font-semibold text-[var(--tc-ink)]">
                    Document Checklist
                  </span>
                  <span
                    className={`tc-chip px-2.5 py-0.5 text-[10px] font-semibold capitalize ${
                      vstate?.status === "verified successfully"
                        ? "bg-[var(--tc-green-soft)] text-[var(--tc-green)]"
                        : vstate?.status === "discrepancies detected" ||
                            vstate?.status === "verification failed"
                          ? "bg-[var(--tc-red-soft)] text-[var(--tc-red)]"
                          : "bg-[var(--tc-surface)] border border-[var(--tc-border)] text-[var(--tc-ink-muted)]"
                    }`}
                  >
                    {vstate?.status || "not checked"}
                  </span>
                </div>

                <div className="mt-3 space-y-2">
                  {(pulse?.checklist || [
                    {
                      document_type: "Commercial Invoice",
                      uploaded: false,
                      status: "not uploaded",
                      verification: "not checked",
                      is_demo: false,
                    },
                    {
                      document_type: "Packing List",
                      uploaded: false,
                      status: "not uploaded",
                      verification: "not checked",
                      is_demo: false,
                    },
                    {
                      document_type: "Bill of Lading",
                      uploaded: false,
                      status: "not uploaded",
                      verification: "not checked",
                      is_demo: false,
                    },
                  ]).map((row) => {
                    const statusBadge = compactVerificationLabel(row.verification, row.uploaded);
                    const isFlagged =
                      row.verification === "discrepancies detected" ||
                      row.verification === "verification failed";
                    const isVerified =
                      row.verification === "verified" || row.verification === "verified successfully";
                    return (
                      <div
                        key={row.document_type}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className="truncate text-xs font-semibold text-[var(--tc-ink)]"
                            title={row.document_type}
                          >
                            {row.document_type}
                          </div>
                          <div
                            title={row.filename || row.status}
                            className="mt-0.5 truncate text-[11px] text-[var(--tc-ink-muted)]"
                          >
                            {row.filename || row.status}
                          </div>
                        </div>
                        <span
                          title={row.verification}
                          className={`tc-chip shrink-0 px-2.5 py-0.5 text-[10px] font-semibold ${
                            isVerified
                              ? "bg-[var(--tc-green-soft)] text-[var(--tc-green)]"
                              : isFlagged
                                ? "bg-[var(--tc-red-soft)] text-[var(--tc-red)]"
                                : "bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)]"
                          }`}
                        >
                          {statusBadge}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Single Primary Blue CTA in Drawer */}
                <div className="mt-3.5">
                  <Link
                    href={uploadHref}
                    className="tc-btn inline-flex min-h-[40px] w-full items-center justify-center gap-2 bg-[var(--tc-blue)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--tc-navy)]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Documents</span>
                  </Link>
                </div>
              </div>

              {/* Discrepancy Findings */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--tc-ink-muted)]">
                    Discrepancy Findings
                  </span>
                  <span className="tc-num text-[11px] font-semibold text-[var(--tc-ink-muted)]">
                    {pulse?.discrepancies.length || 0}
                  </span>
                </div>

                {!pulse?.discrepancies || pulse.discrepancies.length === 0 ? (
                  <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-4 text-[var(--tc-ink-muted)]">
                    {vstate?.documents_count === 0
                      ? "No documents uploaded yet, so discrepancies cannot be checked."
                      : "No discrepancy records found for the current filter."}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {pulse.discrepancies.map((d, i) => (
                      <div
                        key={`${d.title}-${i}`}
                        className="rounded-2xl border border-[var(--tc-border)] bg-[var(--tc-surface)] p-4 shadow-sm"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="min-w-0 font-semibold leading-snug text-[var(--tc-ink)]">
                            {d.title}
                          </span>
                          <span
                            className={`tc-chip shrink-0 px-2 py-0.5 text-[10px] font-semibold ${
                              d.severity === "CRITICAL" || d.severity === "HIGH"
                                ? "bg-[var(--tc-red-soft)] text-[var(--tc-red)]"
                                : "bg-[var(--tc-amber-soft)] text-[#8A5B0C]"
                            }`}
                          >
                            {d.severity}
                          </span>
                        </div>
                        {(d.doc_a || d.doc_b) && (
                          <div className="mt-2 space-y-0.5 rounded-lg bg-[var(--tc-surface-subtle)] p-2.5 text-[11px] text-[var(--tc-ink-muted)]">
                            {d.doc_a && <div className="truncate" title={d.doc_a}>A: {d.doc_a}</div>}
                            {d.doc_b && <div className="truncate" title={d.doc_b}>B: {d.doc_b}</div>}
                          </div>
                        )}
                        <p className="mt-2 text-[11px] leading-relaxed text-[var(--tc-ink-body)]">
                          {d.explanation}
                        </p>
                        <p className="mt-1.5 text-[11px] font-medium leading-relaxed text-[var(--tc-blue)]">
                          Suggested fix: {d.suggested_correction}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {tab === "shipments" && (
            <div className="space-y-2.5">
              {!pulse?.shipments || pulse.shipments.length === 0 ? (
                <div className="rounded-2xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-5 text-center">
                  <p className="font-semibold text-[var(--tc-ink)]">No shipments recorded yet</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--tc-ink-muted)]">
                    Add a sea or air shipment in Logistics to track ETAs, carriers, and customs milestones.
                  </p>
                  <Link
                    href="/app/shipments"
                    className="tc-btn mt-3.5 inline-flex min-h-[40px] items-center justify-center bg-[var(--tc-blue)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--tc-navy)]"
                  >
                    Open Shipments
                  </Link>
                </div>
              ) : (
                pulse.shipments.map((s) => (
                  <Link
                    key={s.id}
                    href="/app/shipments"
                    className="block rounded-2xl border border-[var(--tc-border)] bg-[var(--tc-surface)] p-4 transition-colors hover:border-[var(--tc-blue)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[var(--tc-ink)]">{s.reference}</span>
                      <span
                        className={`tc-chip px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                          s.status === "delayed"
                            ? "bg-[var(--tc-red-soft)] text-[var(--tc-red)]"
                            : s.status === "delivered"
                              ? "bg-[var(--tc-green-soft)] text-[var(--tc-green)]"
                              : "bg-[var(--tc-blue-soft)] text-[var(--tc-blue)]"
                        }`}
                      >
                        {s.status.replace("_", " ")}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[11px] font-medium text-[var(--tc-ink-body)]">
                      {s.origin} → {s.destination}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--tc-ink-muted)]">
                      <span>Carrier: {s.carrier || "Unassigned"}</span>
                      <span>ETA: {s.eta || "Not set"}</span>
                    </div>
                  </Link>
                ))
              )}
            </div>
          )}

          {tab === "risks" && (
            <div className="space-y-4">
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--tc-ink-muted)]">
                  Risk Alerts ({pulse?.risk_alerts.length || 0})
                </div>
                {!pulse?.risk_alerts || pulse.risk_alerts.length === 0 ? (
                  <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-4 text-[var(--tc-ink-muted)]">
                    No open risk alerts recorded in this workspace.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {pulse.risk_alerts.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-2xl border border-[var(--tc-border)] bg-[var(--tc-surface)] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-[var(--tc-ink)]">{r.title}</span>
                          <span className="tc-chip shrink-0 bg-[var(--tc-red-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--tc-red)]">
                            {r.severity}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--tc-blue)]">
                          {r.recommended_action}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--tc-ink-muted)]">
                  Pending Operational Tasks ({pulse?.pending_tasks.length || 0})
                </div>
                {!pulse?.pending_tasks || pulse.pending_tasks.length === 0 ? (
                  <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-4 text-[var(--tc-ink-muted)]">
                    No open operational tasks pending.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {pulse.pending_tasks.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3.5 py-2.5"
                      >
                        <span className="min-w-0 truncate font-medium text-[var(--tc-ink)]">
                          {t.title}
                        </span>
                        <span className="tc-chip shrink-0 bg-[var(--tc-blue-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--tc-blue)]">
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
              <div className="rounded-2xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--tc-ink)]">Transactions by Status</span>
                  <span className="text-[10px] text-[var(--tc-ink-muted)]">Live Workspace Data</span>
                </div>
                {!pulse?.charts.transactions_by_status.length ? (
                  <div className="py-6 text-center text-[11px] text-[var(--tc-ink-muted)]">
                    No transaction records yet. Create a transaction to view live metrics.
                  </div>
                ) : (
                  <div className="mt-3 h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={pulse.charts.transactions_by_status}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#DFE6ED" />
                        <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#6C6961" }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#6C6961" }} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#1769AA" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
                <div className="mt-3 flex items-center justify-between border-t border-[var(--tc-border)] pt-2 text-[10px] text-[var(--tc-ink-muted)]">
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
            <div className="space-y-2.5">
              {!pulse?.recent_activity || pulse.recent_activity.length === 0 ? (
                <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-4 text-[var(--tc-ink-muted)]">
                  No recent activity logs recorded yet.
                </div>
              ) : (
                pulse.recent_activity.map((a, idx) => (
                  <div
                    key={`${a.action}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[var(--tc-ink)]">{a.action}</div>
                      <div className="text-[10px] text-[var(--tc-ink-muted)]">{a.resource_type}</div>
                    </div>
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--tc-blue)]" />
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
