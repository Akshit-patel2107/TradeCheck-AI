"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Clock, RefreshCw, Ship } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";
import {
  accentBtnCls,
  AppPageHeader,
  BannerAlert,
  EmptyState,
  inputCls,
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
  const { activeOrg } = useAuth();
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
    <div className="space-y-6">
      <AppPageHeader
        eyebrow="Logistics Tracking"
        title="Shipment & Logistics Intelligence"
        description="Connected shipment timeline linked to orders and documents. TradeCheck never simulates carrier events—manual milestones are clearly labelled unless synced via a carrier API."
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
            <input
              required
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="Destination *"
              className={inputCls}
            />
            <select value={mode} onChange={(e) => setMode(e.target.value)} className={selectCls}>
              <option value="sea">Sea Freight</option>
              <option value="air">Air Cargo</option>
              <option value="road">Road / ICD</option>
            </select>
            <input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="Carrier / Line" className={inputCls} />
            <input
              value={containerNo}
              onChange={(e) => setContainerNo(e.target.value)}
              placeholder="Container / AWB #"
              className={`${inputCls} font-mono uppercase`}
            />
            <input type="date" value={eta} onChange={(e) => setEta(e.target.value)} className={inputCls} aria-label="Estimated Arrival" />
            <button type="submit" className={accentBtnCls}>
              <Ship className="w-3.5 h-3.5" /> Create Shipment
            </button>
          </form>
        </SurfaceCard>
      )}

      <div className="space-y-4">
        {isLoading ? (
          <SurfaceCard noPadding>
            <SkeletonRows rows={3} />
          </SurfaceCard>
        ) : shipments.length === 0 ? (
          <SurfaceCard>
            <EmptyState
              icon={Ship}
              title="No shipments created yet"
              description="Register a sea, air, or road shipment above to track milestones and demurrage risk."
            />
          </SurfaceCard>
        ) : (
          shipments.map((s) => (
            <SurfaceCard key={s.id}>
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-sm text-slate-900">{s.shipment_reference}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase ${statusBadgeClass(
                          s.status === "delayed" ? "fail" : s.status === "delivered" ? "pass" : "warning"
                        )}`}
                      >
                        {s.status.replace(/_/g, " ")}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-700">
                        Source: {s.tracking_source}
                      </span>
                    </div>
                    <p className="text-slate-600 mt-1">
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold hover:bg-red-100 transition-colors"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" /> Flag Delay
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {s.demurrage_assumption && (
                  <p className="p-3 rounded-lg bg-amber-50 border border-amber-200/80 text-amber-900">
                    <strong>Demurrage Exposure:</strong> {s.demurrage_estimate} ({s.demurrage_assumption})
                  </p>
                )}

                <div className="space-y-2 border-l-2 border-teal-500/40 pl-4">
                  {(s.milestones || []).map((m: any) => (
                    <div key={m.id} className="flex flex-wrap items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-teal-600" />
                      <span className="font-semibold text-slate-900">{m.title}</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        ({m.location || "—"} · {m.event_timestamp} · {m.source})
                      </span>
                    </div>
                  ))}
                </div>

                {canWrite && (
                  <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100">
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
                      className={`${inputCls} flex-1 min-w-[200px]`}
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
  );
}
