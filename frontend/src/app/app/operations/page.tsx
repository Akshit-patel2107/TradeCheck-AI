"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  MailCheck,
  Radar,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";
import { InfoPanel } from "@/components/app/InfoPanel";
import {
  accentBtnCls,
  BannerAlert,
  EmptyState,
  inputCls,
  ListPageHeader,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SurfaceCard,
} from "@/components/app/ui";

export default function OperationsPage() {
  const { activeOrg, user } = useAuth();
  const canWrite = activeOrg?.role !== "viewer";
  const canDecideApprovals =
    activeOrg?.role === "super_admin" ||
    activeOrg?.role === "org_owner" ||
    activeOrg?.role === "org_admin" ||
    activeOrg?.role === "compliance_manager" ||
    activeOrg?.role === "finance_manager";
  const qc = useQueryClient();

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);

  const [taskTitle, setTaskTitle] = useState("");
  const [taskCategory, setTaskCategory] = useState("compliance");
  const [taskPriority, setTaskPriority] = useState("high");
  const [taskDue, setTaskDue] = useState("");

  const [policyNo, setPolicyNo] = useState("");
  const [insurerName, setInsurerName] = useState("");
  const [insuredAmt, setInsuredAmt] = useState("");
  const [validFrom, setValidFrom] = useState(new Date().toISOString().slice(0, 10));
  const [validTo, setValidTo] = useState("");

  const [claimType, setClaimType] = useState("damage");
  const [incidentDate, setIncidentDate] = useState(new Date().toISOString().slice(0, 10));
  const [claimDesc, setClaimDesc] = useState("");
  const [lossAmt, setLossAmt] = useState("");
  const [returnCost, setReturnCost] = useState("");

  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  const { data: tasks = [] } = useQuery<any[]>({
    queryKey: ["ops-tasks", activeOrg?.id],
    queryFn: () => apiFetch("/tasks"),
    enabled: Boolean(activeOrg),
  });

  const { data: approvals = [] } = useQuery<any[]>({
    queryKey: ["ops-approvals", activeOrg?.id],
    queryFn: () => apiFetch("/approvals"),
    enabled: Boolean(activeOrg),
  });

  const { data: alerts = [] } = useQuery<any[]>({
    queryKey: ["ops-alerts", activeOrg?.id],
    queryFn: () => apiFetch("/risk-alerts"),
    enabled: Boolean(activeOrg),
  });

  const { data: policies = [] } = useQuery<any[]>({
    queryKey: ["ins-policies", activeOrg?.id],
    queryFn: () => apiFetch("/insurance/policies"),
    enabled: Boolean(activeOrg),
  });

  const { data: claims = [] } = useQuery<any[]>({
    queryKey: ["ins-claims", activeOrg?.id],
    queryFn: () => apiFetch("/insurance/claims"),
    enabled: Boolean(activeOrg),
  });

  const invalidateOps = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["ops-tasks", activeOrg?.id] }),
      qc.invalidateQueries({ queryKey: ["ops-approvals", activeOrg?.id] }),
      qc.invalidateQueries({ queryKey: ["ops-alerts", activeOrg?.id] }),
      qc.invalidateQueries({ queryKey: ["ins-policies", activeOrg?.id] }),
      qc.invalidateQueries({ queryKey: ["ins-claims", activeOrg?.id] }),
      qc.invalidateQueries({ queryKey: ["command-center", activeOrg?.id] }),
    ]);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: taskTitle,
          category: taskCategory,
          priority: taskPriority,
          due_date: taskDue || null,
        }),
      });
      setTaskTitle("");
      setTaskDue("");
      setNotice("Operational task created.");
      await invalidateOps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create task.");
    }
  };

  const handleTaskStatus = async (taskId: string, status: string) => {
    setError(null);
    try {
      await apiFetch(`/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await invalidateOps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update task.");
    }
  };

  const handleDecision = async (approvalId: string, decision: "approve" | "reject") => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<any>(`/approvals/${approvalId}/decide`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          decision_note: decisionNotes[approvalId] || null,
        }),
      });
      setNotice(`Approval ${res.status.replace(/_/g, " ")}: ${res.execution_result}`);
      await invalidateOps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process approval decision.");
    }
  };

  const handleRunRiskScan = async () => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<any>("/risk-alerts/scan", { method: "POST" });
      setNotice(`Lifecycle risk scan finished: ${res.new_alerts_created} new alerts detected.`);
      await invalidateOps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not scan lifecycle risks.");
    }
  };

  const handleAckAlert = async (alertId: string, status: string) => {
    setError(null);
    try {
      await apiFetch(`/risk-alerts/${alertId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await invalidateOps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update alert.");
    }
  };

  const handleAddPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/insurance/policies", {
        method: "POST",
        body: JSON.stringify({
          policy_number: policyNo,
          insurer_name: insurerName,
          insured_amount: Number(insuredAmt),
          valid_from: validFrom,
          valid_to: validTo,
        }),
      });
      setPolicyNo("");
      setInsurerName("");
      setInsuredAmt("");
      setValidTo("");
      setNotice("Marine / credit insurance policy saved.");
      await invalidateOps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add insurance policy.");
    }
  };

  const handleAddClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/insurance/claims", {
        method: "POST",
        body: JSON.stringify({
          claim_type: claimType,
          incident_date: incidentDate,
          description: claimDesc,
          estimated_loss_amount: Number(lossAmt),
          return_logistics_cost: returnCost ? Number(returnCost) : 0,
        }),
      });
      setClaimDesc("");
      setLossAmt("");
      setReturnCost("");
      setNotice("Insurance claim / cargo return case logged.");
      await invalidateOps();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not file claim.");
    }
  };

  const pendingApprovals = approvals.filter((a) => a.status === "pending").length;
  const openTasks = tasks.filter((t) => t.status !== "resolved").length;

  return (
    <div className="flex -mx-4 -mt-4 -mb-28 md:-mb-24 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8 min-h-[calc(100dvh-6rem)] items-stretch">
      <div className="flex-1 min-w-0 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-24 space-y-5">
        <ListPageHeader
          breadcrumb="Risk, Claims & Tasks"
          title="Risk, Claims & Tasks"
          description="Review every AI-staged email or action before execution, run automated lifecycle risk scans, and manage tasks, insurance policies, and cargo returns."
          onOpenMobileInfo={() => setMobileInfoOpen(true)}
          primaryAction={
            canWrite && (
              <button type="button" onClick={handleRunRiskScan} className={primaryBtnCls}>
                <Radar className="h-3.5 w-3.5 text-[var(--tc-teal-bright)]" />
                Scan Lifecycle Risks
              </button>
            )
          }
        />

        {error && <BannerAlert tone="error">{error}</BannerAlert>}
        {notice && <BannerAlert tone="success">{notice}</BannerAlert>}

        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <MailCheck className="h-4 w-4 text-[var(--tc-teal)]" />
              Human-Confirmed Approvals Inbox ({approvals.length})
            </span>
          }
          subtitle="Staged outreach and payment recovery drafts never send automatically."
        >
          {approvals.length === 0 ? (
            <EmptyState
              icon={MailCheck}
              title="No staged approval requests"
              description="When MUSAFIR or Counterparties stage an email or action for review, it appears here for confirmation."
            />
          ) : (
            <div className="space-y-3">
              {approvals.map((item) => (
                <div key={item.id} className="rounded-[16px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)]/55 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--tc-ink)]">{item.title}</span>
                        <span className={`tc-chip border px-2.5 py-0.5 text-[10px] font-semibold capitalize ${statusBadgeClass(item.status)}`}>
                          {item.status.replace(/_/g, " ")}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-[var(--tc-ink-muted)]">
                        Recipient: <span className="font-mono">{item.recipient || "Unspecified"}</span> · Subject:{" "}
                        <span className="font-medium text-[var(--tc-ink)]">{item.draft_subject || "N/A"}</span>
                      </div>
                    </div>
                  </div>
                  {item.draft_body && (
                    <pre className="whitespace-pre-wrap rounded-xl bg-[var(--tc-surface)] border border-[var(--tc-border)] p-3 text-xs text-[var(--tc-ink-body)] font-sans">
                      {item.draft_body}
                    </pre>
                  )}
                  {item.execution_result && (
                    <div className="rounded-xl border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3 py-2 text-xs text-[var(--tc-ink-body)]">
                      Execution log: {item.execution_result}
                    </div>
                  )}
                  {item.status === "pending" && canDecideApprovals && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        value={decisionNotes[item.id] || ""}
                        onChange={(e) => setDecisionNotes((p) => ({ ...p, [item.id]: e.target.value }))}
                        placeholder="Reviewer decision note (optional)"
                        className={`${inputCls} flex-1 py-1.5`}
                      />
                      <button type="button" onClick={() => handleDecision(item.id, "approve")} className={accentBtnCls}>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve &amp; Execute
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(item.id, "reject")}
                        className="tc-btn inline-flex items-center gap-1 border border-[var(--tc-red)]/30 bg-[var(--tc-red-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--tc-red)]"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>

        <div className="grid gap-5 lg:grid-cols-2">
          <SurfaceCard
            title={
              <span className="inline-flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[var(--tc-amber)]" />
                Lifecycle Risk Alerts ({alerts.length})
              </span>
            }
          >
            {alerts.length === 0 ? (
              <EmptyState
                icon={ShieldAlert}
                title="No active risk alerts"
                description='Click "Scan Lifecycle Risks" above to audit overdue invoices, shipment delays, and compliance holds.'
              />
            ) : (
              <div className="space-y-3">
                {alerts.map((al) => (
                  <div key={al.id} className="rounded-[14px] border border-[var(--tc-border)] p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--tc-ink)]">{al.title}</span>
                      <span className={`tc-chip border px-2 py-0.5 text-[10px] font-semibold uppercase ${statusBadgeClass(al.severity)}`}>
                        {al.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-[var(--tc-ink-muted)]">{al.description}</p>
                    {al.recommended_action && (
                      <p className="mt-1.5 font-medium text-[var(--tc-teal)]">Next action: {al.recommended_action}</p>
                    )}
                    {canWrite && al.status === "open" && (
                      <div className="mt-2.5 flex gap-2">
                        <button type="button" onClick={() => handleAckAlert(al.id, "acknowledged")} className={secondaryBtnCls}>
                          Acknowledge
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAckAlert(al.id, "resolved")}
                          className="tc-btn bg-[var(--tc-green)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                        >
                          Resolve
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>

          <SurfaceCard
            title={
              <span className="inline-flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-[var(--tc-teal)]" />
                Shared Operational Task Queue ({tasks.length})
              </span>
            }
          >
            {canWrite && (
              <form onSubmit={handleCreateTask} className="mb-4 grid gap-2 sm:grid-cols-4">
                <input
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Task title (e.g. File amended BL)"
                  className={`${inputCls} sm:col-span-2 py-1.5 text-xs`}
                />
                <select value={taskCategory} onChange={(e) => setTaskCategory(e.target.value)} className={`${selectCls} py-1.5 text-xs`}>
                  <option value="compliance">Compliance</option>
                  <option value="logistics">Logistics</option>
                  <option value="finance">Finance</option>
                  <option value="counterparty">Counterparty</option>
                </select>
                <button type="submit" className={primaryBtnCls}>
                  Add Task
                </button>
              </form>
            )}

            <div className="space-y-2.5">
              {tasks.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--tc-ink-muted)]">No operational tasks queued.</p>
              ) : (
                tasks.map((tk) => (
                  <div
                    key={tk.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--tc-border)] p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[var(--tc-ink)] break-words">{tk.title}</div>
                      <div className="text-[11px] text-[var(--tc-ink-muted)] mt-0.5">
                        {tk.category} · priority {tk.priority} {tk.due_date ? `· due ${tk.due_date}` : ""}
                      </div>
                    </div>
                    {canWrite ? (
                      <select
                        value={tk.status}
                        onChange={(e) => handleTaskStatus(tk.id, e.target.value)}
                        className={`${selectCls} py-1 text-xs`}
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In Progress</option>
                        <option value="awaiting_approval">Awaiting Approval</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    ) : (
                      <span className="text-xs font-medium text-[var(--tc-ink-muted)]">{tk.status}</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </SurfaceCard>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <SurfaceCard title="Marine & Credit Insurance Policies">
            {canWrite && (
              <form onSubmit={handleAddPolicy} className="mb-4 grid gap-2.5 sm:grid-cols-2">
                <input required value={policyNo} onChange={(e) => setPolicyNo(e.target.value)} placeholder="Policy number" className={`${inputCls} font-mono text-xs`} />
                <input required value={insurerName} onChange={(e) => setInsurerName(e.target.value)} placeholder="Insurer (e.g. ECGC / New India)" className={`${inputCls} text-xs`} />
                <input required type="number" value={insuredAmt} onChange={(e) => setInsuredAmt(e.target.value)} placeholder="Insured Sum (USD)" className={`${inputCls} font-mono text-xs`} />
                <input required type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} className={`${inputCls} text-xs`} />
                <button type="submit" className={`${primaryBtnCls} sm:col-span-2`}>
                  Register Insurance Policy
                </button>
              </form>
            )}
            <div className="space-y-2">
              {policies.map((p) => (
                <div key={p.id} className="rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3 text-xs">
                  <div className="font-mono font-semibold text-[var(--tc-ink)]">{p.policy_number}</div>
                  <div className="text-[var(--tc-ink-muted)] mt-0.5">
                    {p.insurer_name} · {p.currency} {Number(p.insured_amount).toLocaleString()} · Valid to {p.valid_to}
                  </div>
                </div>
              ))}
            </div>
          </SurfaceCard>

          <SurfaceCard
            title={
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-[var(--tc-red)]" />
                Claims, Disputes &amp; Rejected Cargo Returns
              </span>
            }
          >
            {canWrite && (
              <form onSubmit={handleAddClaim} className="mb-4 grid gap-2.5 sm:grid-cols-2">
                <select value={claimType} onChange={(e) => setClaimType(e.target.value)} className={`${selectCls} text-xs`}>
                  <option value="damage">Cargo Damage Claim</option>
                  <option value="shortage">Shortage Claim</option>
                  <option value="loss">Total Loss Claim</option>
                  <option value="rejected_cargo_return">Rejected Cargo Return</option>
                </select>
                <input required type="number" value={lossAmt} onChange={(e) => setLossAmt(e.target.value)} placeholder="Estimated loss (USD)" className={`${inputCls} font-mono text-xs`} />
                <input required value={claimDesc} onChange={(e) => setClaimDesc(e.target.value)} placeholder="Incident summary & surveyor detail" className={`${inputCls} sm:col-span-2 text-xs`} />
                <button
                  type="submit"
                  className="tc-btn bg-[var(--tc-red)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 sm:col-span-2"
                >
                  Log Claim / Return Case
                </button>
              </form>
            )}
            <div className="space-y-2">
              {claims.map((cl) => (
                <div key={cl.id} className="rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold uppercase text-[var(--tc-ink)]">{cl.claim_type.replace(/_/g, " ")}</span>
                    <span className="tc-chip border border-[var(--tc-border)] bg-[var(--tc-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--tc-ink-body)]">
                      {cl.status}
                    </span>
                  </div>
                  <div className="mt-1 text-[var(--tc-ink-muted)]">{cl.description}</div>
                  <div className="mt-1 font-mono text-[11px] text-[var(--tc-ink-muted)]">
                    Loss: {cl.currency} {Number(cl.estimated_loss_amount).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </SurfaceCard>
        </div>
      </div>

      <InfoPanel
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
        usageCards={[
          {
            label: "Pending Approvals",
            value: `${pendingApprovals}`,
            progressPct: approvals.length > 0 ? Math.round((pendingApprovals / approvals.length) * 100) : 0,
            tone: "amber",
          },
          {
            label: "Open Ops Tasks",
            value: `${openTasks} / ${tasks.length}`,
            progressPct: tasks.length > 0 ? Math.round((openTasks / tasks.length) * 100) : 0,
            tone: "blue",
          },
        ]}
        properties={[
          { label: "Active Policies", value: `${policies.length}` },
          { label: "Logged Claims", value: `${claims.length}` },
          { label: "Owner", value: user?.full_name || activeOrg?.name || "Org Owner" },
        ]}
        tags={[
          { label: "Human-Gated", tone: "teal" },
          { label: alerts.length > 0 ? `${alerts.length} Risk Alerts` : "No Alerts", tone: alerts.length > 0 ? "red" : "green" },
        ]}
        links={[
          { label: "Finance & Recovery", href: "/app/finance", icon: "pin" },
          { label: "Shipments", href: "/app/shipments", icon: "activity" },
        ]}
      />
    </div>
  );
}
