"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/utils";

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
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">Team &amp; Access Control</h1>
        <p className="text-xs text-[#738091] mt-1">
          Role-based access control for <strong>{activeOrg?.name}</strong>.
        </p>
      </div>

      {isError && (
        <div className="p-3 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          {loadError instanceof Error ? loadError.message : "Failed to load team directory."}
        </div>
      )}

      {/* Accept Invitation */}
      <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card">
        <h2 className="text-sm font-bold text-[#14283D] mb-2">Join Another Organisation via Invitation Token</h2>
        {acceptStatus && <div className="mb-3 p-2.5 rounded bg-[#E8F4F0] text-xs text-[#31876B] font-semibold">{acceptStatus}</div>}
        <form onSubmit={handleAcceptInvite} className="flex flex-col sm:flex-row gap-3">
          <input
            required
            value={acceptToken}
            onChange={(e) => setAcceptToken(e.target.value)}
            placeholder="Paste invitation token"
            className="flex-1 px-3.5 py-2 rounded-lg border border-[#E2E8ED] text-xs font-mono"
          />
          <button type="submit" className="px-5 py-2 rounded-lg bg-[#14283D] text-white text-xs font-bold">
            Accept Invite
          </button>
        </form>
      </div>

      {/* Invite Form */}
      {canManageTeam && (
        <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card">
          <h2 className="text-sm font-bold text-[#14283D] mb-3 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#168C85]" />
            Invite Team Member
          </h2>
          {error && <div className="mb-3 p-2.5 rounded bg-[#C84F55]/10 text-xs text-[#C84F55]">{error}</div>}
          {inviteInfo && <div className="mb-3 p-2.5 rounded bg-[#E8F4F0] text-xs text-[#14283D] font-mono">{inviteInfo}</div>}
          <form onSubmit={handleInvite} className="flex flex-col sm:flex-row gap-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="colleague@company.in"
              className="flex-1 px-3.5 py-2 rounded-lg border border-[#E2E8ED] text-xs"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E2E8ED] text-xs bg-white"
            >
              {ORG_ROLES.map((r) => (
                <option key={r} value={r}>{r.replace(/_/g, " ").toUpperCase()}</option>
              ))}
            </select>
            <button type="submit" className="px-5 py-2 rounded-lg bg-[#168C85] text-white text-xs font-bold">
              Send Invite
            </button>
          </form>
        </div>
      )}

      {/* Members Table */}
      <div className="bg-white border border-[#E2E8ED] rounded-xl overflow-hidden shadow-card">
        <div className="px-5 py-3.5 border-b border-[#E2E8ED] flex items-center gap-2">
          <Users className="w-4 h-4 text-[#168C85]" />
          <h2 className="text-sm font-bold text-[#14283D]">Active Members ({data?.members?.length || 0})</h2>
        </div>
        <div className="divide-y divide-[#E2E8ED]">
          {(data?.members || []).map((m) => (
            <div key={m.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold text-[#14283D]">{m.full_name}</p>
                <p className="text-[#738091]">{m.email} · Joined {formatDate(m.joined_at)}</p>
              </div>
              <select
                value={m.role}
                disabled={!canManageTeam}
                onChange={(e) => void handleRoleChange(m.id, e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-[#E2E8ED] bg-white font-semibold disabled:opacity-60"
              >
                {ORG_ROLES.map((r) => (
                  <option key={r} value={r}>{r.replace(/_/g, " ").toUpperCase()}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </div>

      {/* Pending Invitations */}
      {(data?.invitations || []).length > 0 && (
        <div className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card">
          <h3 className="text-sm font-bold text-[#14283D] mb-3">Pending Invitations</h3>
          <div className="space-y-2 text-xs">
            {data!.invitations.map((inv) => (
              <div key={inv.id} className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED] flex justify-between">
                <span><strong>{inv.email}</strong> ({inv.role})</span>
                <span className="font-mono text-[#738091]">Token: {inv.token}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
