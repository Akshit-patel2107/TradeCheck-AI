"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/utils";
import {
  accentBtnCls,
  AppPageHeader,
  BannerAlert,
  inputCls,
  primaryBtnCls,
  selectCls,
  SurfaceCard,
} from "@/components/app/ui";

const ORG_ROLES = [
  "org_owner",
  "org_admin",
  "compliance_manager",
  "doc_executive",
  "viewer",
];

export default function TeamPage() {
  const { activeOrg, user, refreshMe, switchOrganisation } = useAuth();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("doc_executive");
  const [inviteInfo, setInviteInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acceptToken, setAcceptToken] = useState("");
  const [acceptStatus, setAcceptStatus] = useState<string | null>(null);

  const canManageTeam = Boolean(
    user?.is_super_admin || activeOrg?.role === "org_owner" || activeOrg?.role === "org_admin"
  );

  const { data, isError, error: loadError } = useQuery<{ members: any[]; invitations: any[] }>({
    queryKey: ["org-members", activeOrg?.id],
    queryFn: () => apiFetch("/organisations/members"),
    enabled: Boolean(activeOrg),
  });

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInviteInfo(null);
    try {
      const res = await apiFetch<{ email: string; token: string }>("/organisations/invite", {
        method: "POST",
        body: JSON.stringify({ email, role }),
      });
      setInviteInfo(`Invitation created for ${res.email}. Token: ${res.token}`);
      setEmail("");
      await qc.invalidateQueries({ queryKey: ["org-members", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send invitation.");
    }
  };

  const handleRoleChange = async (memberId: string, nextRole: string) => {
    setError(null);
    try {
      await apiFetch(`/organisations/members/${memberId}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role: nextRole }),
      });
      await qc.invalidateQueries({ queryKey: ["org-members", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update member role.");
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptToken.trim()) return;
    setError(null);
    setAcceptStatus(null);
    try {
      const res = await apiFetch<{ status: string; organisation_id: string }>("/organisations/invitations/accept", {
        method: "POST",
        body: JSON.stringify({ token: acceptToken.trim() }),
      });
      await refreshMe();
      switchOrganisation(res.organisation_id);
      await qc.invalidateQueries();
      setAcceptToken("");
      setAcceptStatus("Invitation accepted and workspace switched.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept invitation token.");
    }
  };

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Access Control"
        title="Team & Role Management"
        description={
          <>
            Role-based access control for <strong className="font-semibold text-slate-900">{activeOrg?.name}</strong>.
          </>
        }
      />

      {isError && (
        <BannerAlert tone="error">
          {loadError instanceof Error ? loadError.message : "Failed to load team directory."}
        </BannerAlert>
      )}

      <SurfaceCard title="Join Another Organisation via Invitation Token">
        {acceptStatus && <div className="mb-3"><BannerAlert tone="success">{acceptStatus}</BannerAlert></div>}
        <form onSubmit={handleAcceptInvite} className="flex flex-col sm:flex-row gap-3">
          <input
            required
            value={acceptToken}
            onChange={(e) => setAcceptToken(e.target.value)}
            placeholder="Paste invitation token"
            className={`${inputCls} flex-1 font-mono`}
          />
          <button type="submit" className={primaryBtnCls}>
            Accept Invite
          </button>
        </form>
      </SurfaceCard>

      {canManageTeam && (
        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-teal-600" />
              Invite Team Member
            </span>
          }
        >
          {error && <div className="mb-3"><BannerAlert tone="error">{error}</BannerAlert></div>}
          {inviteInfo && (
            <div className="mb-3"><BannerAlert tone="success"><span className="font-mono">{inviteInfo}</span></BannerAlert></div>
          )}
          <form onSubmit={handleInvite} className="flex flex-col sm:flex-row gap-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="colleague@company.in"
              className={`${inputCls} flex-1`}
            />
            <select value={role} onChange={(e) => setRole(e.target.value)} className={selectCls}>
              {ORG_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r.replace(/_/g, " ").toUpperCase()}
                </option>
              ))}
            </select>
            <button type="submit" className={accentBtnCls}>
              Send Invite
            </button>
          </form>
        </SurfaceCard>
      )}

      <SurfaceCard
        title={
          <span className="inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-600" />
            Active Members ({data?.members?.length || 0})
          </span>
        }
        noPadding
      >
        <div className="divide-y divide-slate-100">
          {(data?.members || []).map((m) => (
            <div key={m.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-slate-50/50">
              <div>
                <p className="font-semibold text-slate-900">{m.full_name}</p>
                <p className="text-slate-500 mt-0.5">
                  {m.email} · Joined <span className="font-mono">{formatDate(m.joined_at)}</span>
                </p>
              </div>
              <select
                value={m.role}
                disabled={!canManageTeam}
                onChange={(e) => void handleRoleChange(m.id, e.target.value)}
                className={`${selectCls} py-1.5 text-xs font-medium`}
              >
                {ORG_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r.replace(/_/g, " ").toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </SurfaceCard>

      {(data?.invitations || []).length > 0 && (
        <SurfaceCard title="Pending Invitations">
          <div className="space-y-2 text-xs">
            {data!.invitations.map((inv) => (
              <div
                key={inv.id}
                className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  <strong>{inv.email}</strong> ({inv.role})
                </span>
                <span className="font-mono text-slate-500">Token: {inv.token}</span>
              </div>
            ))}
          </div>
        </SurfaceCard>
      )}
    </div>
  );
}
