"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Clock, RefreshCw, Search, Ship } from "lucide-react";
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
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

const STAGES = [
  "booking_created",
  "cargo_received",
  "departure",
  "in_transit",
  "transshipment",
  "arrival",
  "customs_processing",
  "cargo_release",
  "final_delivery",
];

export default function ShipmentsPage() {
  const { activeOrg, user } = useAuth();
  const canWrite = activeOrg?.role !== "viewer";
  const qc = useQueryClient();

  const [origin, setOrigin] = useState("Nhava Sheva, India");
  const [destination, setDestination] = useState("");
  const [mode, setMode] = useState("sea");
  const [carrier, setCarrier] = useState("");
  const [containerNo, setContainerNo] = useState("");
  const [eta, setEta] = useState("");
  const [txId, setTxId] = useState("");
  const [milestoneStage, setMilestoneStage] = useState("in_transit");
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusPill, setStatusPill] = useState("");
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);

  const { data: shipments = [], isLoading } = useQuery<any[]>({
    queryKey: ["shipments", activeOrg?.id],
    queryFn: () => apiFetch("/shipments"),
    enabled: Boolean(activeOrg),
  });

  const { data: transactions = [] } = useQuery<any[]>({
    queryKey: ["tx-for-ship", activeOrg?.id],
    queryFn: () => apiFetch("/transactions"),
    enabled: Boolean(activeOrg),
  });

  const filtered = shipments.filter((s) => {
    if (statusPill && s.status !== statusPill) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        (s.shipment_reference || "").toLowerCase().includes(q) ||
        (s.destination || "").toLowerCase().includes(q) ||
        (s.carrier || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const delayedCount = shipments.filter((s) => s.status === "delayed").length;
  const deliveredCount = shipments.filter((s) => s.status === "delivered").length;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/shipments", {
        method: "POST",
        body: JSON.stringify({
          transaction_id: txId || null,
          mode,
          origin,
          destination,
          carrier: carrier || null,
          container_number: containerNo || null,
          estimated_arrival: eta || null,
        }),
      });
      setDestination("");
      setCarrier("");
      setContainerNo("");
      setEta("");
      await qc.invalidateQueries({ queryKey: ["shipments", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create shipment.");
    }
  };

  const handleAddMilestone = async (shipmentId: string) => {
    setError(null);
    try {
      await apiFetch(`/shipments/${shipmentId}/milestones`, {
        method: "POST",
        body: JSON.stringify({
          stage_key: milestoneStage,
          title: milestoneTitle || milestoneStage.replace(/_/g, " ").toUpperCase(),
        }),
      });
      setMilestoneTitle("");
      await qc.invalidateQueries({ queryKey: ["shipments", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add milestone.");
    }
  };

  const handleMarkDelayed = async (shipmentId: string) => {
    setError(null);
    try {
      await apiFetch(`/shipments/${shipmentId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "delayed" }),
      });
      await qc.invalidateQueries({ queryKey: ["shipments", activeOrg?.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update shipment.");
    }
  };

  const handleSync = async (shipmentId: string) => {
    setSyncMsg(null);
    const res = await apiFetch<{ message?: string; status: string }>(`/shipments/${shipmentId}/sync-tracking`, {
      method: "POST",
    });
    setSyncMsg(res.message || `Tracking adapter status: ${res.status}`);
  };

  return (
    <div className="flex -mx-4 -mt-4 -mb-28 md:-mb-24 sm:-mx-6 sm:-mt-6 lg:-mx-8 lg:-mt-8 min-h-[calc(100dvh-6rem)] items-stretch">
      <div className="flex-1 min-w-0 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8 lg:pb-24 space-y-5">
        <ListPageHeader
          breadcrumb="Shipments"
          title="Shipments"
          description="Connected shipment timeline linked to orders and documents. TradeCheck never simulates carrier events."
          onOpenMobileInfo={() => setMobileInfoOpen(true)}
        />

        {error && <BannerAlert tone="error">{error}</BannerAlert>}
        {syncMsg && <BannerAlert tone="warning">{syncMsg}</BannerAlert>}

        {canWrite && (
          <SurfaceCard title="Register Shipment">
            <form onSubmit={handleCreate} className="grid sm:grid-cols-4 gap-3 text-xs">
              <select value={txId} onChange={(e) => setTxId(e.target.value)} className={selectCls}>
                <option value="">Link Transaction (Optional)</option>
                {transactions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.reference_code} — {t.title}
                  </option>
                ))}
              </select>
              <input required value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="Origin *" className={inputCls} />
              <input required value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Destination *" className={inputCls} />
              <select value={mode} onChange={(e) => setMode(e.target.value)} className={selectCls}>
                <option value="sea">Sea Freight</option>
                <option value="air">Air Cargo</option>
                <option value="road">Road / ICD</option>
              </select>
              <input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="Carrier / Line" className={inputCls} />
              <input value={containerNo} onChange={(e) => setContainerNo(e.target.value)} placeholder="Container / AWB #" className={`${inputCls} font-mono uppercase`} />
              <input type="date" value={eta} onChange={(e) => setEta(e.target.value)} className={inputCls} aria-label="Estimated Arrival" />
              <button type="submit" className={accentBtnCls}>
                <Ship className="w-3.5 h-3.5" /> Create Shipment
              </button>
            </form>
          </SurfaceCard>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[210px] max-w-md">
            <Search className="w-4 h-4 text-[var(--tc-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, destination, carrier..."
              className={`${inputCls} pl-10 text-xs`}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { key: "", label: "All" },
              { key: "in_transit", label: "In Transit" },
              { key: "delayed", label: "Delayed" },
              { key: "delivered", label: "Delivered" },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setStatusPill(p.key)}
                className={`tc-chip px-3.5 py-1.5 text-xs font-medium border transition-colors ${
                  statusPill === p.key
                    ? "bg-[var(--tc-navy)] text-white border-[var(--tc-navy)]"
                    : "bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] border-[var(--tc-border)] hover:text-[var(--tc-ink)]"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {isLoading ? (
            <SurfaceCard noPadding>
              <SkeletonRows rows={3} />
            </SurfaceCard>
          ) : filtered.length === 0 ? (
            <SurfaceCard>
              <EmptyState
                icon={Ship}
                title="No shipments recorded"
                description="Register a sea, air, or road shipment above to track milestones and demurrage risk."
              />
            </SurfaceCard>
          ) : (
            filtered.map((s) => (
              <SurfaceCard key={s.id}>
                <div className="space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-sm text-[var(--tc-ink)]">{s.shipment_reference}</span>
                        <span
                          className={`tc-chip px-2.5 py-0.5 border text-[10px] font-semibold uppercase ${statusBadgeClass(
                            s.status === "delayed" ? "fail" : s.status === "delivered" ? "pass" : "warning"
                          )}`}
                        >
                          {s.status.replace(/_/g, " ")}
                        </span>
                        <span className="tc-chip px-2.5 py-0.5 bg-[var(--tc-surface-subtle)] border border-[var(--tc-border)] text-[10px] font-mono text-[var(--tc-ink-muted)]">
                          Source: {s.tracking_source}
                        </span>
                      </div>
                      <p className="text-[var(--tc-ink-muted)] mt-1">
                        {s.origin} → {s.destination} · Carrier: {s.carrier || "—"} · Container:{" "}
                        <span className="font-mono">{s.container_number || "—"}</span> · ETA:{" "}
                        <span className="font-mono">{s.estimated_arrival || "—"}</span>
                      </p>
                    </div>
                    {canWrite && (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => void handleSync(s.id)} className={secondaryBtnCls}>
                          <RefreshCw className="w-3.5 h-3.5" /> Sync Carrier API
                        </button>
                        {s.status !== "delayed" && (
                          <button
                            type="button"
                            onClick={() => void handleMarkDelayed(s.id)}
                            className="tc-btn inline-flex items-center gap-1.5 px-3 py-1.5 border border-[var(--tc-red)]/30 bg-[var(--tc-red-soft)] text-[var(--tc-red)] font-semibold hover:opacity-90"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" /> Flag Delay
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {s.demurrage_assumption && (
                    <p className="p-3 rounded-xl bg-[var(--tc-amber-soft)] border border-[var(--tc-amber)]/35 text-[#8A5B0C]">
                      <strong>Demurrage Exposure:</strong> {s.demurrage_estimate} ({s.demurrage_assumption})
                    </p>
                  )}

                  <div className="space-y-2 border-l-2 border-[var(--tc-teal)]/45 pl-4">
                    {(s.milestones || []).map((m: any) => (
                      <div key={m.id} className="flex flex-wrap items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-[var(--tc-teal)]" />
                        <span className="font-semibold text-[var(--tc-ink)]">{m.title}</span>
                        <span className="font-mono text-[11px] text-[var(--tc-ink-muted)]">
                          ({m.location || "—"} · {m.event_timestamp} · {m.source})
                        </span>
                      </div>
                    ))}
                  </div>

                  {canWrite && (
                    <div className="flex flex-wrap gap-2 pt-3 border-t border-[var(--tc-border)]">
                      <select
                        value={milestoneStage}
                        onChange={(e) => setMilestoneStage(e.target.value)}
                        className={selectCls}
                      >
                        {STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st.replace(/_/g, " ").toUpperCase()}
                          </option>
                        ))}
                      </select>
                      <input
                        value={milestoneTitle}
                        onChange={(e) => setMilestoneTitle(e.target.value)}
                        placeholder="Milestone location/note (manual entry)"
                        className={`${inputCls} flex-1 min-w-0 sm:min-w-[200px]`}
                      />
                      <button type="button" onClick={() => void handleAddMilestone(s.id)} className={primaryBtnCls}>
                        Record Manual Milestone
                      </button>
                    </div>
                  )}
                </div>
              </SurfaceCard>
            ))
          )}
        </div>
      </div>

      <InfoPanel
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
        usageCards={[
          {
            label: "Delivered Shipments",
            value: `${deliveredCount} / ${shipments.length}`,
            progressPct: shipments.length > 0 ? Math.round((deliveredCount / shipments.length) * 100) : 0,
            tone: "green",
          },
          {
            label: "Delayed Alerts",
            value: `${delayedCount} shipments`,
            progressPct: shipments.length > 0 ? Math.round((delayedCount / shipments.length) * 100) : 0,
            tone: "red",
          },
        ]}
        properties={[
          { label: "Total Shipments", value: `${shipments.length}` },
          { label: "Owner", value: user?.full_name || activeOrg?.name || "Org Owner" },
        ]}
        tags={[
          { label: "Sea / Air / ICD", tone: "blue" },
          { label: delayedCount > 0 ? "Delays Flagged" : "On Schedule", tone: delayedCount > 0 ? "red" : "green" },
        ]}
        links={[
          { label: "Ask MUSAFIR About Delays", href: "/app/musafir", icon: "pin" },
          { label: "Risk & Operations", href: "/app/operations", icon: "activity" },
        ]}
      />
    </div>
  );
}
