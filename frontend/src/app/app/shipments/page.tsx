"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Clock, RefreshCw, Ship } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";

const STAGES = [
  "booking_created", "cargo_received", "departure", "in_transit",
  "transshipment", "arrival", "customs_processing", "cargo_release", "final_delivery",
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
      setDestination(""); setCarrier(""); setContainerNo(""); setEta("");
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
    const res = await apiFetch<{ message?: string; status: string }>(`/shipments/${shipmentId}/sync-tracking`, { method: "POST" });
    setSyncMsg(res.message || `Tracking adapter status: ${res.status}`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-[#14283D]">Shipment &amp; Logistics Intelligence</h1>
        <p className="text-xs text-[#738091] mt-1">
          Connected shipment timeline linked to orders and documents. TradeCheck never simulates carrier events — milestones entered here are labelled manual unless synced from a configured carrier API.
        </p>
      </div>

      {error && <div className="p-3 rounded-xl bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55]">{error}</div>}
      {syncMsg && <div className="p-3 rounded-xl bg-[#D69B36]/12 border border-[#D69B36]/35 text-xs text-[#8A5B0C]">{syncMsg}</div>}

      {canWrite && (
        <form onSubmit={handleCreate} className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card grid sm:grid-cols-4 gap-3 text-xs">
          <select value={txId} onChange={(e) => setTxId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E2E8ED] bg-white">
            <option value="">Link Transaction (Optional)</option>
            {transactions.map((t) => <option key={t.id} value={t.id}>{t.reference_code} — {t.title}</option>)}
          </select>
          <input required value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="Origin *" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
          <input required value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Destination *" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
          <select value={mode} onChange={(e) => setMode(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E2E8ED] bg-white">
            <option value="sea">Sea Freight</option>
            <option value="air">Air Cargo</option>
            <option value="road">Road / ICD</option>
          </select>
          <input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="Carrier / Line" className="px-3 py-2 rounded-lg border border-[#E2E8ED]" />
          <input value={containerNo} onChange={(e) => setContainerNo(e.target.value)} placeholder="Container / AWB #" className="px-3 py-2 rounded-lg border border-[#E2E8ED] font-mono uppercase" />
          <input type="date" value={eta} onChange={(e) => setEta(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E2E8ED]" aria-label="Estimated Arrival" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#168C85] text-white font-bold flex items-center justify-center gap-1.5">
            <Ship className="w-4 h-4" /> Create Shipment
          </button>
        </form>
      )}

      <div className="space-y-4">
        {isLoading ? (
          <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">Loading shipments...</div>
        ) : shipments.length === 0 ? (
          <div className="bg-white border border-[#E2E8ED] rounded-xl p-8 text-center text-xs text-[#738091]">No shipments created yet.</div>
        ) : (
          shipments.map((s) => (
            <div key={s.id} className="bg-white border border-[#E2E8ED] rounded-xl p-5 shadow-card space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-[#14283D]">{s.shipment_reference}</span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${statusBadgeClass(s.status === "delayed" ? "fail" : s.status === "delivered" ? "pass" : "warning")}`}>
                      {s.status.replace(/_/g, " ")}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#F5F7F8] border border-[#E2E8ED] text-[10px] font-mono">Source: {s.tracking_source}</span>
                  </div>
                  <p className="text-[#738091] mt-1">{s.origin} → {s.destination} · Carrier: {s.carrier || "—"} · Container: {s.container_number || "—"} · ETA: {s.estimated_arrival || "—"}</p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void handleSync(s.id)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2E8ED] font-semibold">
                      <RefreshCw className="w-3.5 h-3.5" /> Sync Carrier API
                    </button>
                    {s.status !== "delayed" && (
                      <button type="button" onClick={() => void handleMarkDelayed(s.id)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#C84F55]/40 text-[#C84F55] font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" /> Flag Delay
                      </button>
                    )}
                  </div>
                )}
              </div>

              {s.demurrage_assumption && (
                <p className="p-2.5 rounded-lg bg-[#D69B36]/10 text-[#8A5B0C]">
                  <strong>Demurrage Exposure:</strong> {s.demurrage_estimate} ({s.demurrage_assumption})
                </p>
              )}

              <div className="space-y-1.5 border-l-2 border-[#168C85]/40 pl-4">
                {(s.milestones || []).map((m: any) => (
                  <div key={m.id} className="flex flex-wrap items-center gap-2">
                    <Clock className="w-3 h-3 text-[#168C85]" />
                    <span className="font-bold text-[#14283D]">{m.title}</span>
                    <span className="text-[#738091]">({m.location || "—"} · {m.event_timestamp} · {m.source})</span>
                  </div>
                ))}
              </div>

              {canWrite && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E2E8ED]">
                  <select value={milestoneStage} onChange={(e) => setMilestoneStage(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-[#E2E8ED] bg-white">
                    {STAGES.map((st) => <option key={st} value={st}>{st.replace(/_/g, " ").toUpperCase()}</option>)}
                  </select>
                  <input value={milestoneTitle} onChange={(e) => setMilestoneTitle(e.target.value)} placeholder="Milestone location/note (manual entry)" className="flex-1 px-3 py-1.5 rounded-lg border border-[#E2E8ED]" />
                  <button type="button" onClick={() => void handleAddMilestone(s.id)} className="px-4 py-1.5 rounded-lg bg-[#14283D] text-white font-semibold">
                    Record Manual Milestone
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
