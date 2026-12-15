"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, CreditCard, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function SettingsPage() {
  const { activeOrg } = useAuth();
  const { data: org, isError, error } = useQuery<any>({
    queryKey: ["current-org", activeOrg?.id],
    queryFn: () => apiFetch("/organisations/current"),
    enabled: Boolean(activeOrg),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">Organisation Settings</h1>
        <p className="text-xs text-[#738091] mt-1">Organisation profile, subscription quota, and data isolation controls.</p>
      </div>

      {isError && (
        <div className="p-3.5 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">
          {error instanceof Error ? error.message : "Failed to load organisation settings."}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2E8ED] rounded-xl p-6 shadow-card space-y-3 text-xs">
          <div className="flex items-center gap-2 text-sm font-bold text-[#14283D]">
            <Building2 className="w-4 h-4 text-[#168C85]" />
            Organisation Identity
          </div>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <div><span className="text-[#738091]">Name</span><p className="font-bold text-[#14283D] mt-0.5">{org?.name || activeOrg?.name}</p></div>
            <div><span className="text-[#738091]">Country</span><p className="font-bold text-[#14283D] mt-0.5">{org?.country || "India"}</p></div>
            <div><span className="text-[#738091]">DGFT IEC Code</span><p className="font-mono font-bold text-[#14283D] mt-0.5">{org?.iec_code || "Not set"}</p></div>
            <div><span className="text-[#738091]">Your Role</span><p className="font-bold text-[#168C85] mt-0.5 uppercase">{(org?.role || "").replace(/_/g, " ")}</p></div>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8ED] rounded-xl p-6 shadow-card space-y-3 text-xs">
          <div className="flex items-center gap-2 text-sm font-bold text-[#14283D]">
            <CreditCard className="w-4 h-4 text-[#168C85]" />
            Subscription Tier &amp; Metering
          </div>
          <div className="grid grid-cols-3 gap-3 pt-2">
            <div className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED]">
              <span className="text-[#738091]">Plan</span>
              <p className="font-extrabold text-[#14283D] mt-0.5">{org?.subscription?.plan_tier || "FREE"}</p>
            </div>
            <div className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED]">
              <span className="text-[#738091]">Monthly Doc Limit</span>
              <p className="font-mono font-bold text-[#14283D] mt-0.5">{org?.subscription?.monthly_doc_limit ?? 25}</p>
            </div>
            <div className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED]">
              <span className="text-[#738091]">Seat Limit</span>
              <p className="font-mono font-bold text-[#14283D] mt-0.5">{org?.subscription?.seats_limit ?? 3}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#E2E8ED] rounded-xl p-6 shadow-card text-xs space-y-2">
        <div className="flex items-center gap-2 text-sm font-bold text-[#14283D]">
          <ShieldCheck className="w-4 h-4 text-[#168C85]" />
          Active Security Guarantees
        </div>
        <p className="text-[#738091]">
          All documents uploaded to this organisation are stored privately, accessed exclusively via short-lived HMAC signed URLs, sanitized against embedded prompt-injection patterns, and isolated at both the API dependency and PostgreSQL RLS layers.
        </p>
      </div>
    </div>
  );
}
