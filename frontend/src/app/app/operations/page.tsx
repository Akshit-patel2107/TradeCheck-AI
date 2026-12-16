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

export default function OperationsPage() {
  const { activeOrg } = useAuth();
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

  // Task form
  const [taskTitle, setTaskTitle] = useState("");
  const [taskCategory, setTaskCategory] = useState("compliance");
  const [taskPriority, setTaskPriority] = useState("high");
  const [taskDue, setTaskDue] = useState("");

  // Policy form
  const [policyNo, setPolicyNo] = useState("");
  const [insurerName, setInsurerName] = useState("");
  const [insuredAmt, setInsuredAmt] = useState("");
  const [validFrom, setValidFrom] = useState(new Date().toISOString().slice(0, 10));
  const [validTo, setValidTo] = useState("");

  // Claim / Return form
  const [claimType, setClaimType] = useState("damage");
  const [incidentDate, setIncidentDate] = useState(new Date().toISOString().slice(0, 10));
  const [claimDesc, setClaimDesc] = useState("");
  const [lossAmt, setLossAmt] = useState("");
  const [returnCost, setReturnCost] = useState("");

  // Decision notes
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-teal-600">
            Approvals, Risk Radar &amp; Cargo Protection
          </p>
          <h1 className="mt-1 text-2xl font-bold text-[#0A1A3A]">
            Operations, Approvals &amp; Risk Control
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review every AI-staged email or action before execution, run automated lifecycle risk scans, and manage tasks, policies, and cargo returns.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={handleRunRiskScan}
            className="inline-flex items-center gap-2 rounded-full bg-[#0A1A3A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#17306B]"
          >
            <Radar className="h-4 w-4 text-teal-400" />
            Scan Lifecycle Risks
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800">
          {notice}
        </div>
      )}

      {/* Pending Approvals Queue */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2 text-base font-bold text-[#0A1A3A]">
          <MailCheck className="h-5 w-5 text-teal-600" />
          Human-Confirmed Approvals Inbox ({approvals.length})
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Staged outreach and payment recovery drafts never send automatically. Approve or reject each item explicitly.
        </p>

        {approvals.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No staged approval requests yet.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {approvals.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#0A1A3A]">{item.title}</span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(item.status)}`}>
                        {item.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Recipient: <span className="font-mono">{item.recipient || "Unspecified"}</span> | Subject:{" "}
                      <span className="font-medium">{item.draft_subject || "N/A"}</span>
                    </div>
                  </div>
                </div>
                {item.draft_body && (
                  <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                    {item.draft_body}
                  </pre>
                )}
                {item.execution_result && (
                  <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    Execution log: {item.execution_result}
                  </div>
                )}
                {item.status === "pending" && canDecideApprovals && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      value={decisionNotes[item.id] || ""}
                      onChange={(e) => setDecisionNotes((p) => ({ ...p, [item.id]: e.target.value }))}
                      placeholder="Reviewer decision note (optional)"
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleDecision(item.id, "approve")}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve &amp; Execute
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecision(item.id, "reject")}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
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
      </div>

      {/* Risk Radar + Operational Tasks */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Risk Alerts */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-base font-bold text-[#0A1A3A]">
            <ShieldAlert className="h-5 w-5 text-amber-500" />
            Lifecycle Risk Alerts ({alerts.length})
          </div>
          {alerts.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              No risk alerts active. Click &ldquo;Scan Lifecycle Risks&rdquo; to audit overdue invoices, shipment delays, and compliance holds.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {alerts.map((al) => (
                <div key={al.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#0A1A3A]">{al.title}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(al.severity)}`}>
                      {al.severity}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{al.description}</p>
                  {al.recommended_action && (
                    <p className="mt-1 text-xs font-medium text-teal-700">
                      Next action: {al.recommended_action}
                    </p>
                  )}
                  {canWrite && al.status === "open" && (
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleAckAlert(al.id, "acknowledged")}
                        className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Acknowledge
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAckAlert(al.id, "resolved")}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Shared Operational Tasks */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-base font-bold text-[#0A1A3A]">
            <ClipboardList className="h-5 w-5 text-teal-600" />
            Shared Operational Task Queue ({tasks.length})
          </div>

          {canWrite && (
            <form onSubmit={handleCreateTask} className="mt-3 grid gap-2 sm:grid-cols-4">
              <input
                required
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Task title (e.g. File amended BL)"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs sm:col-span-2"
              />
              <select
                value={taskCategory}
                onChange={(e) => setTaskCategory(e.target.value)}
                className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
              >
                <option value="compliance">Compliance</option>
                <option value="logistics">Logistics</option>
                <option value="finance">Finance</option>
                <option value="counterparty">Counterparty</option>
              </select>
              <button className="rounded-lg bg-[#0A1A3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#17306B]">
                Add Task
              </button>
            </form>
          )}

          <div className="mt-4 space-y-2.5">
            {tasks.map((tk) => (
              <div key={tk.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div>
                  <div className="text-xs font-bold text-[#0A1A3A]">{tk.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {tk.category} • priority {tk.priority} {tk.due_date ? `• due ${tk.due_date}` : ""}
                  </div>
                </div>
                {canWrite ? (
                  <select
                    value={tk.status}
                    onChange={(e) => handleTaskStatus(tk.id, e.target.value)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="awaiting_approval">Awaiting Approval</option>
                    <option value="resolved">Resolved</option>
                  </select>
                ) : (
                  <span className="text-xs font-medium text-slate-600">{tk.status}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Insurance Policies & Claims / Cargo Return */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-bold text-[#0A1A3A]">Marine &amp; Credit Insurance Policies</h2>
          {canWrite && (
            <form onSubmit={handleAddPolicy} className="mt-3 grid gap-2 sm:grid-cols-2">
              <input
                required
                value={policyNo}
                onChange={(e) => setPolicyNo(e.target.value)}
                placeholder="Policy number"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
              <input
                required
                value={insurerName}
                onChange={(e) => setInsurerName(e.target.value)}
                placeholder="Insurer (e.g. ECGC / New India)"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
              <input
                required
                type="number"
                value={insuredAmt}
                onChange={(e) => setInsuredAmt(e.target.value)}
                placeholder="Insured Sum (USD)"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
              <input
                required
                type="date"
                value={validTo}
                onChange={(e) => setValidTo(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
              <button className="rounded-lg bg-[#0A1A3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#17306B] sm:col-span-2">
                Register Insurance Policy
              </button>
            </form>
          )}
          <div className="mt-4 space-y-2">
            {policies.map((p) => (
              <div key={p.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                <div className="font-mono font-bold text-[#0A1A3A]">{p.policy_number}</div>
                <div className="text-slate-600">
                  {p.insurer_name} • {p.currency} {Number(p.insured_amount).toLocaleString()} • Valid to {p.valid_to}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-base font-bold text-[#0A1A3A]">
            <AlertTriangle className="h-4 w-4 text-red-500" />
            Claims, Disputes &amp; Rejected Cargo Returns
          </div>
          {canWrite && (
            <form onSubmit={handleAddClaim} className="mt-3 grid gap-2 sm:grid-cols-2">
              <select
                value={claimType}
                onChange={(e) => setClaimType(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              >
                <option value="damage">Cargo Damage Claim</option>
                <option value="shortage">Shortage Claim</option>
                <option value="loss">Total Loss Claim</option>
                <option value="rejected_cargo_return">Rejected Cargo Return</option>
              </select>
              <input
                required
                type="number"
                value={lossAmt}
                onChange={(e) => setLossAmt(e.target.value)}
                placeholder="Estimated loss (USD)"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
              <input
                required
                value={claimDesc}
                onChange={(e) => setClaimDesc(e.target.value)}
                placeholder="Incident summary & surveyor detail"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs sm:col-span-2"
              />
              <button className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 sm:col-span-2">
                Log Claim / Return Case
              </button>
            </form>
          )}
          <div className="mt-4 space-y-2">
            {claims.map((cl) => (
              <div key={cl.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-[#0A1A3A]">{cl.claim_type.replace(/_/g, " ")}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {cl.status}
                  </span>
                </div>
                <div className="mt-1 text-slate-600">{cl.description}</div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Loss: {cl.currency} {Number(cl.estimated_loss_amount).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
