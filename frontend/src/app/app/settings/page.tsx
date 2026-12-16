"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, CreditCard, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AppPageHeader, BannerAlert, SurfaceCard } from "@/components/app/ui";

export default function SettingsPage() {
  const { activeOrg } = useAuth();
  const { data: org, isError, error } = useQuery<any>({
    queryKey: ["current-org", activeOrg?.id],
    queryFn: () => apiFetch("/organisations/current"),
    enabled: Boolean(activeOrg),
  });

  return (
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Workspace Configuration"
        title="Organisation Settings"
        description="Organisation profile, subscription quota, and multi-tenant data isolation controls."
      />

      {isError && (
        <BannerAlert tone="error">
          {error instanceof Error ? error.message : "Failed to load organisation settings."}
        </BannerAlert>
      )}

      <div className="grid lg:grid-cols-2 gap-5">
        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-600" />
              Organisation Identity
            </span>
          }
        >
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
              <span className="text-slate-500">Organisation Name</span>
              <p className="font-semibold text-slate-900 mt-1">{org?.name || activeOrg?.name}</p>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
              <span className="text-slate-500">Jurisdiction</span>
              <p className="font-semibold text-slate-900 mt-1">{org?.country || "India"}</p>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
              <span className="text-slate-500">DGFT IEC Code</span>
              <p className="font-mono font-semibold text-slate-900 mt-1">{org?.iec_code || "Not set"}</p>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
              <span className="text-slate-500">Your Role</span>
              <p className="font-semibold text-teal-700 mt-1 uppercase">{(org?.role || "").replace(/_/g, " ")}</p>
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-teal-600" />
              Subscription Tier &amp; Metering
            </span>
          }
        >
          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <span className="text-slate-500">Plan Tier</span>
              <p className="font-semibold text-base text-slate-900 mt-1">{org?.subscription?.plan_tier || "FREE"}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <span className="text-slate-500">Monthly Doc Limit</span>
              <p className="font-mono font-semibold text-base text-slate-900 mt-1 tabular-nums">
                {org?.subscription?.monthly_doc_limit ?? 25}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <span className="text-slate-500">Seat Limit</span>
              <p className="font-mono font-semibold text-base text-slate-900 mt-1 tabular-nums">
                {org?.subscription?.seats_limit ?? 3}
              </p>
            </div>
          </div>
        </SurfaceCard>
      </div>

      <SurfaceCard
        title={
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-600" />
            Active Security Guarantees
          </span>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          All documents uploaded to this organisation are stored privately, accessed exclusively via short-lived HMAC signed URLs, sanitized against embedded prompt-injection patterns, and isolated at both the API dependency and PostgreSQL RLS layers.
        </p>
      </SurfaceCard>
    </div>
  );
}
