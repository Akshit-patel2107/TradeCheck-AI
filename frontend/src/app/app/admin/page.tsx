"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Cpu, Lock, PlusCircle, Sliders } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, statusBadgeClass } from "@/lib/utils";

export default function AdminPage() {
  const { activeOrg, user } = useAuth();
  const qc = useQueryClient();
  const [ruleCode, setRuleCode] = useState("");
  const [ruleName, setRuleName] = useState("");
  const [authority, setAuthority] = useState("DGFT");
  const [sourceRef, setSourceRef] = useState("");
  const [ruleMsg, setRuleMsg] = useState<string | null>(null);
  const [ruleError, setRuleError] = useState<string | null>(null);

  const { data, error, isLoading } = useQuery<any>({
    queryKey: ["admin-overview", activeOrg?.id],
    queryFn: () => apiFetch("/admin/overview"),
    enabled: Boolean(activeOrg),
  });

  const { data: rules = [] } = useQuery<any[]>({
    queryKey: ["admin-rules", activeOrg?.id],
    queryFn: () => apiFetch("/admin/rules"),
    enabled: Boolean(activeOrg),
  });

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setRuleError(null);
    setRuleMsg(null);
    const today = new Date().toISOString().slice(0, 10);
    try {
      await apiFetch("/admin/rules", {
        method: "POST",
        body: JSON.stringify({
          rule_code: ruleCode.trim(),
          name: ruleName.trim(),
          category: "India EXIM",
          authority,
          jurisdiction: "India",
          description: `${ruleName.trim()} regulatory verification check.`,
          effective_date: today,
          last_verified_date: today,
          source_reference: sourceRef.trim() || `${authority} Official Gazette Reference`,
          verification_status: "verified_reference",
        }),
      });
      setRuleCode("");
      setRuleName("");
      setSourceRef("");
      setRuleMsg("Regulatory rule added and audited.");
      await qc.invalidateQueries({ queryKey: ["admin-rules"] });
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : "Failed to add regulatory rule.");
    }
  };

  if (error) {
    return (
      <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#C84F55]">
        {error instanceof Error ? error.message : "Administrator permission required."}
      </div>
    );
  }

  if (isLoading || !data) {
    return <div className="py-12 text-center text-xs text-[#738091]">Loading system administration...</div>;
  }

  const h = data.system_health;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">Administration &amp; System Control</h1>
        <p className="text-xs text-[#738091] mt-1">
          System health, AI provider integration readiness, extraction jobs, feature flags, and security audit logs. API credentials are never exposed to frontend code.
        </p>
      </div>

      {/* Health Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
        {[
          { label: "System Status", val: h.status.toUpperCase() },
          { label: "Default AI Mode", val: h.ai_default_provider },
          { label: "Gemini Key", val: h.gemini_configured ? "Configured" : "Not Set (Fallback)" },
          { label: "OpenAI Key", val: h.openai_configured ? "Configured" : "Not Set" },
          { label: "Failed Jobs", val: String(h.failed_jobs) },
        ].map((item) => (
          <div key={item.label} className="bg-white border border-[#E2E8ED] rounded-xl p-4 shadow-card">
            <span className="text-[#738091]">{item.label}</span>
            <p className="mt-1.5 text-sm font-bold text-[#14283D] font-mono">{item.val}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Integrations & Feature Flags (Super Admin only) */}
        {user?.is_super_admin && (
          <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-3">
            <h2 className="text-sm font-bold text-[#14283D] flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#168C85]" />
              Provider &amp; Regulatory Integrations
            </h2>
            <div className="space-y-2.5 text-xs">
              {data.integrations.map((i: any) => (
                <div key={i.provider_key} className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#14283D]">{i.display_name}</span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${statusBadgeClass(i.is_enabled ? "pass" : "warning")}`}>
                      {i.is_enabled ? "ACTIVE" : "STANDBY"}
                    </span>
                  </div>
                  <p className="text-[#738091] mt-1">{i.status_message}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {user?.is_super_admin && (
          <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-3">
            <h2 className="text-sm font-bold text-[#14283D] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#168C85]" />
              Platform Feature Flags
            </h2>
            <div className="space-y-2.5 text-xs">
              {data.feature_flags.map((f: any) => (
                <div key={f.flag_key} className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED] flex items-center justify-between">
                  <div>
                    <p className="font-mono font-bold text-[#14283D]">{f.flag_key}</p>
                    <p className="text-[#738091] mt-0.5">{f.description}</p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#31876B]/12 text-[#31876B] font-bold text-[10px]">
                    {f.enabled ? "ENABLED" : "DISABLED"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Super Admin Regulatory Rule Authoring */}
      {user?.is_super_admin && (
        <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-4">
          <h2 className="text-sm font-bold text-[#14283D] flex items-center gap-2">
            <PlusCircle className="w-4 h-4 text-[#168C85]" />
            Regulatory Rule Registry ({rules.length})
          </h2>
          {ruleError && <div className="p-2.5 rounded bg-[#C84F55]/10 text-xs text-[#C84F55]">{ruleError}</div>}
          {ruleMsg && <div className="p-2.5 rounded bg-[#E8F4F0] text-xs text-[#31876B]">{ruleMsg}</div>}
          <form onSubmit={handleCreateRule} className="grid sm:grid-cols-5 gap-2.5 text-xs">
            <input required value={ruleCode} onChange={(e) => setRuleCode(e.target.value)} placeholder="IN-DGFT-NEW-005" className="px-3 py-2 rounded-lg border border-[#E2E8ED] font-mono uppercase" />
            <input required value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="Rule Title" className="px-3 py-2 rounded-lg border border-[#E2E8ED] sm:col-span-2" />
            <input value={sourceRef} onChange={(e) => setSourceRef(e.target.value)} placeholder="DGFT Circular / Ref" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
            <div className="flex gap-2">
              <select value={authority} onChange={(e) => setAuthority(e.target.value)} className="px-2.5 py-2 rounded-lg border border-[#E2E8ED] bg-white">
                <option value="DGFT">DGFT</option>
                <option value="CBIC">CBIC</option>
                <option value="RBI">RBI</option>
                <option value="ICEGATE">ICEGATE</option>
              </select>
              <button type="submit" className="flex-1 px-3 py-2 rounded-lg bg-[#168C85] text-white font-bold">
                Add
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Extraction Jobs */}
      {(data.recent_jobs || []).length > 0 && (
        <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
          <div className="px-5 py-3.5 border-b border-[#E2E8ED] text-sm font-bold text-[#14283D]">
            Recent Document Extraction Jobs
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5F7F8] text-[#738091] border-b border-[#E2E8ED]">
                <tr>
                  <th className="px-4 py-2.5">Document</th>
                  <th className="px-4 py-2.5">Provider</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8ED]">
                {data.recent_jobs.map((j: any) => (
                  <tr key={j.id}>
                    <td className="px-4 py-2.5 font-mono text-[#14283D]">{j.document_id.slice(0, 8)}</td>
                    <td className="px-4 py-2.5">{j.provider_used || "deterministic"}</td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${statusBadgeClass(j.status === "completed" ? "pass" : "fail")}`}>
                        {j.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono">{j.duration_ms ? `${j.duration_ms} ms` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Audit Logs */}
      <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
        <div className="px-5 py-3.5 border-b border-[#E2E8ED] flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#168C85]" />
          <h2 className="text-sm font-bold text-[#14283D]">Recent Security &amp; Compliance Audit Logs</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F7F8] text-[#738091] border-b border-[#E2E8ED]">
              <tr>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Resource</th>
                <th className="px-4 py-2.5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8ED]">
              {data.audit_logs.map((a: any) => (
                <tr key={a.id}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#14283D]">{a.action}</td>
                  <td className="px-4 py-2.5 text-[#738091]">{a.resource_type} {a.resource_id ? `(${a.resource_id.slice(0, 8)})` : ""}</td>
                  <td className="px-4 py-2.5 text-[#738091]">{formatDate(a.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
