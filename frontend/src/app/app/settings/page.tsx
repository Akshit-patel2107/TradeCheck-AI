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
              <Building2 className="w-4 h-4 text-[var(--tc-teal)]" />
              Organisation Identity
            </span>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="min-w-0 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3.5">
              <span className="text-[var(--tc-ink-muted)]">Organisation Name</span>
              <p title={org?.name || activeOrg?.name || ""} className="font-semibold text-[var(--tc-ink)] mt-1 truncate">
                {org?.name || activeOrg?.name}
              </p>
            </div>
            <div className="min-w-0 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3.5">
              <span className="text-[var(--tc-ink-muted)]">Jurisdiction</span>
              <p className="font-semibold text-[var(--tc-ink)] mt-1">{org?.country || "India"}</p>
            </div>
            <div className="min-w-0 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3.5">
              <span className="text-[var(--tc-ink-muted)]">DGFT IEC Code</span>
              <p className="font-mono font-semibold text-[var(--tc-ink)] mt-1 truncate">{org?.iec_code || "Not set"}</p>
            </div>
            <div className="min-w-0 rounded-[14px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] p-3.5">
              <span className="text-[var(--tc-ink-muted)]">Your Role</span>
              <p className="font-semibold text-[var(--tc-teal)] mt-1 uppercase truncate">
                {(org?.role || "").replace(/_/g, " ")}
              </p>
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[var(--tc-teal)]" />
              Subscription Tier &amp; Metering
            </span>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="min-w-0 p-3.5 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)]">
              <span className="text-[var(--tc-ink-muted)]">Plan Tier</span>
              <p className="font-semibold text-base text-[var(--tc-ink)] mt-1 truncate">
                {org?.subscription?.plan_tier || "FREE"}
              </p>
            </div>
            <div className="min-w-0 p-3.5 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)]">
              <span className="text-[var(--tc-ink-muted)]">Monthly Doc Limit</span>
              <p className="font-mono font-semibold text-base text-[var(--tc-ink)] mt-1 tabular-nums">
                {org?.subscription?.monthly_doc_limit ?? 25}
              </p>
            </div>
            <div className="min-w-0 p-3.5 rounded-[14px] bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)]">
              <span className="text-[var(--tc-ink-muted)]">Seat Limit</span>
              <p className="font-mono font-semibold text-base text-[var(--tc-ink)] mt-1 tabular-nums">
                {org?.subscription?.seats_limit ?? 3}
              </p>
            </div>
          </div>
        </SurfaceCard>
      </div>

      <SurfaceCard
        title={
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--tc-teal)]" />
            Active Security Guarantees
          </span>
        }
      >
        <p className="text-sm leading-relaxed text-[var(--tc-ink-body)]">
          All documents uploaded to this organisation are stored privately, accessed exclusively via short-lived HMAC signed URLs, sanitized against embedded prompt-injection patterns, and isolated at both the API dependency and PostgreSQL RLS layers.
        </p>
      </SurfaceCard>
    </div>
  );
}
