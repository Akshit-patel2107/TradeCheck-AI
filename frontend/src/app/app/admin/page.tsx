"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Cpu, Lock, PlusCircle, Sliders } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, statusBadgeClass } from "@/lib/utils";
import {
  accentBtnCls,
  AppPageHeader,
  BannerAlert,
  inputCls,
  MetricTile,
  selectCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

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
      <BannerAlert tone="error">
        {error instanceof Error ? error.message : "Administrator permission required."}
      </BannerAlert>
    );
  }

  if (isLoading || !data) {
    return (
      <SurfaceCard noPadding>
        <SkeletonRows rows={5} />
      </SurfaceCard>
    );
  }

  const h = data.system_health;

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Platform Control"
        title="Administration & System Health"
        description="System readiness, AI provider status, extraction jobs, feature flags, and security audit logs. API credentials stay strictly server-side."
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricTile label="System Status" value={h.status.toUpperCase()} tone="emerald" />
        <MetricTile label="Default AI Mode" value={h.ai_default_provider} />
        <MetricTile label="Gemini Key" value={h.gemini_configured ? "Configured" : "Fallback"} />
        <MetricTile label="OpenAI Key" value={h.openai_configured ? "Configured" : "Not Set"} />
        <MetricTile label="Failed Jobs" value={String(h.failed_jobs)} tone={h.failed_jobs > 0 ? "crimson" : "default"} />
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        {user?.is_super_admin && (
          <SurfaceCard
            title={
              <span className="inline-flex items-center gap-2">
                <Cpu className="w-4 h-4 text-teal-600" />
                Provider &amp; Regulatory Integrations
              </span>
            }
          >
            <div className="space-y-2.5 text-xs">
              {data.integrations.map((i: any) => (
                <div key={i.provider_key} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{i.display_name}</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${statusBadgeClass(i.is_enabled ? "pass" : "warning")}`}>
                      {i.is_enabled ? "ACTIVE" : "STANDBY"}
                    </span>
                  </div>
                  <p className="text-slate-600 mt-1">{i.status_message}</p>
                </div>
              ))}
            </div>
          </SurfaceCard>
        )}

        {user?.is_super_admin && (
          <SurfaceCard
            title={
              <span className="inline-flex items-center gap-2">
                <Sliders className="w-4 h-4 text-teal-600" />
                Platform Feature Flags
              </span>
            }
          >
            <div className="space-y-2.5 text-xs">
              {data.feature_flags.map((f: any) => (
                <div
                  key={f.flag_key}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-mono font-semibold text-slate-900">{f.flag_key}</p>
                    <p className="text-slate-600 mt-0.5">{f.description}</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold text-[10px] shrink-0">
                    {f.enabled ? "ENABLED" : "DISABLED"}
                  </span>
                </div>
              ))}
            </div>
          </SurfaceCard>
        )}
      </div>

      {user?.is_super_admin && (
        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <PlusCircle className="w-4 h-4 text-teal-600" />
              Regulatory Rule Registry ({rules.length})
            </span>
          }
        >
          {ruleError && <div className="mb-3"><BannerAlert tone="error">{ruleError}</BannerAlert></div>}
          {ruleMsg && <div className="mb-3"><BannerAlert tone="success">{ruleMsg}</BannerAlert></div>}
          <form onSubmit={handleCreateRule} className="grid sm:grid-cols-5 gap-2.5 text-xs">
            <input
              required
              value={ruleCode}
              onChange={(e) => setRuleCode(e.target.value)}
              placeholder="IN-DGFT-NEW-005"
              className={`${inputCls} font-mono uppercase`}
            />
            <input
              required
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Rule Title"
              className={`${inputCls} sm:col-span-2`}
            />
            <input
              value={sourceRef}
              onChange={(e) => setSourceRef(e.target.value)}
              placeholder="DGFT Circular / Ref"
              className={inputCls}
            />
            <div className="flex gap-2">
              <select value={authority} onChange={(e) => setAuthority(e.target.value)} className={selectCls}>
                <option value="DGFT">DGFT</option>
                <option value="CBIC">CBIC</option>
                <option value="RBI">RBI</option>
                <option value="ICEGATE">ICEGATE</option>
              </select>
              <button type="submit" className={accentBtnCls}>
                Add
              </button>
            </div>
          </form>
        </SurfaceCard>
      )}

      {(data.recent_jobs || []).length > 0 && (
        <SurfaceCard title="Recent Document Extraction Jobs" noPadding>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/90 text-slate-500 font-medium border-b border-slate-200/80">
                <tr>
                  <th className="px-5 py-3">Document</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recent_jobs.map((j: any) => (
                  <tr key={j.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-2.5 font-mono text-slate-900">{j.document_id.slice(0, 8)}</td>
                    <td className="px-4 py-2.5 text-slate-700">{j.provider_used || "deterministic"}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${statusBadgeClass(
                          j.status === "completed" ? "pass" : "fail"
                        )}`}
                      >
                        {j.status}
                      </span>
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums text-slate-600">
                      {j.duration_ms ? `${j.duration_ms} ms` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      )}

      <SurfaceCard
        title={
          <span className="inline-flex items-center gap-2">
            <Lock className="w-4 h-4 text-teal-600" />
            Recent Security &amp; Compliance Audit Logs
          </span>
        }
        noPadding
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/90 text-slate-500 font-medium border-b border-slate-200/80">
              <tr>
                <th className="px-5 py-3">Action</th>
                <th className="px-4 py-3">Resource</th>
                <th className="px-5 py-3 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.audit_logs.map((a: any) => (
                <tr key={a.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-2.5 font-mono font-semibold text-slate-900">{a.action}</td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {a.resource_type} {a.resource_id ? `(${a.resource_id.slice(0, 8)})` : ""}
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono text-slate-500">{formatDate(a.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SurfaceCard>
    </div>
  );
}
