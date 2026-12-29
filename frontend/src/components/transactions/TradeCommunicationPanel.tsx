"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Copy,
  Languages,
  Loader2,
  Mail,
  MessageSquare,
  Send,
  Sparkles,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/utils";
import {
  accentBtnCls,
  BannerAlert,
  inputCls,
  secondaryBtnCls,
  selectCls,
  SurfaceCard,
} from "@/components/app/ui";

export function TradeCommunicationPanel({ defaultTransactionId = "" }: { defaultTransactionId?: string }) {
  const { activeOrg } = useAuth();
  const qc = useQueryClient();
  const [txId, setTxId] = useState(defaultTransactionId);
  const [templateType, setTemplateType] = useState("lc_amendment_request");
  const [recipientRole, setRecipientRole] = useState("buyer");
  const [recipientName, setRecipientName] = useState("");
  const [tone, setTone] = useState<"formal" | "friendly">("formal");
  const [language, setLanguage] = useState<"en" | "hi" | "gu">("en");
  const [channel, setChannel] = useState<"email" | "whatsapp_copy">("email");
  const [customContext, setCustomContext] = useState("");
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<any | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: meta } = useQuery<any>({
    queryKey: ["comm-meta", activeOrg?.id],
    queryFn: () => apiFetch("/communications/meta"),
    enabled: Boolean(activeOrg),
  });

  const { data: transactions = [] } = useQuery<any[]>({
    queryKey: ["tx-comm-list", activeOrg?.id],
    queryFn: () => apiFetch("/transactions"),
    enabled: Boolean(activeOrg),
  });

  const { data: logs = [] } = useQuery<any[]>({
    queryKey: ["comm-logs", activeOrg?.id, defaultTransactionId],
    queryFn: () =>
      apiFetch(
        defaultTransactionId
          ? `/communications/logs?transaction_id=${encodeURIComponent(defaultTransactionId)}`
          : "/communications/logs"
      ),
    enabled: Boolean(activeOrg),
  });

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError(null);
    try {
      const res = await apiFetch("/communications/generate", {
        method: "POST",
        body: JSON.stringify({
          transaction_id: txId || defaultTransactionId || null,
          template_type: templateType,
          recipient_role: recipientRole,
          recipient_name: recipientName.trim() || null,
          channel,
          tone,
          language,
          custom_context: customContext.trim() || null,
          save_log: true,
        }),
      });
      setGenerated(res);
      await qc.invalidateQueries({ queryKey: ["comm-logs"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate communication draft.");
    } finally {
      setGenerating(false);
    }
  };

  const copyText = (key: string, txt: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(txt);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    }
  };

  return (
    <div className="space-y-5">
      {error && <BannerAlert tone="error">{error}</BannerAlert>}

      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5">
          <SurfaceCard
            title="Compose Grounded Trade Message"
            subtitle="Generates drafts anchored to active transaction discrepancies & LC clauses. WhatsApp is copy-ready only."
          >
            <form onSubmit={handleGenerate} className="space-y-3 text-xs">
              {!defaultTransactionId && (
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Shipment / Transaction</label>
                  <select value={txId} onChange={(e) => setTxId(e.target.value)} className={`${selectCls} w-full`}>
                    <option value="">General Trade Message</option>
                    {transactions.map((t) => (
                      <option key={t.id} value={t.id}>{t.reference_code} â€” {t.title}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-600 mb-1">Template Type</label>
                <select value={templateType} onChange={(e) => setTemplateType(e.target.value)} className={`${selectCls} w-full`}>
                  {(meta?.template_types || [
                    { id: "lc_amendment_request", label: "LC Amendment Request" },
                    { id: "discrepancy_clarification", label: "Document Discrepancy Clarification" },
                    { id: "revised_invoice_request", label: "Revised Commercial Invoice Request" },
                    { id: "bl_draft_correction", label: "Draft B/L Correction Request" },
                    { id: "supplier_packing_list_fix", label: "Supplier Packing List Alignment" },
                    { id: "cha_customs_brief", label: "CHA / Customs Pre-Clearance Brief" },
                    { id: "inspection_certificate_request", label: "Inspection Certificate Scheduling" },
                  ]).map((t: any) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Recipient Party</label>
                  <select value={recipientRole} onChange={(e) => setRecipientRole(e.target.value)} className={`${selectCls} w-full`}>
                    {(meta?.recipient_roles || [
                      { id: "buyer", label: "Buyer / Importer" },
                      { id: "supplier", label: "Supplier" },
                      { id: "cha", label: "CHA (Customs Agent)" },
                      { id: "freight_forwarder", label: "Freight Forwarder" },
                      { id: "shipping_agent", label: "Shipping Agent" },
                      { id: "inspection_agency", label: "Inspection Agency" },
                    ]).map((r: any) => (
                      <option key={r.id} value={r.id}>{r.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Recipient Contact Name</label>
                  <input
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="e.g., Hans Weber"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Tone</label>
                  <select value={tone} onChange={(e) => setTone(e.target.value as any)} className={`${selectCls} w-full`}>
                    <option value="formal">Formal</option>
                    <option value="friendly">Friendly</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Language</label>
                  <select value={language} onChange={(e) => setLanguage(e.target.value as any)} className={`${selectCls} w-full`}>
                    <option value="en">English</option>
                    <option value="hi">Hindi (à¤¹à¤¿à¤¨à¥à¤¦à¥€)</option>
                    <option value="gu">Gujarati (àª—à«àªœàª°àª¾àª¤à«€)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Channel</label>
                  <select value={channel} onChange={(e) => setChannel(e.target.value as any)} className={`${selectCls} w-full`}>
                    <option value="email">Email Draft</option>
                    <option value="whatsapp_copy">WhatsApp Copy</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-600 mb-1">Specific Note / Instructions</label>
                <textarea
                  rows={3}
                  value={customContext}
                  onChange={(e) => setCustomContext(e.target.value)}
                  placeholder="Optional details (e.g., request revised B/L by Friday 5 PM IST)..."
                  className={`${inputCls} w-full`}
                />
              </div>

              <button type="submit" disabled={generating} className={`${accentBtnCls} w-full justify-center`}>
                {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Generate Grounded Message Draft
              </button>
            </form>
          </SurfaceCard>
        </div>

        <div className="lg:col-span-7 space-y-4">
          <SurfaceCard title="Generated Draft Preview" subtitle={generated?.channel_note || "Ready for human review & manual copy/send."}>
            {!generated ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Select template parameters on the left and click Generate Grounded Message Draft.
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <p className="font-semibold text-slate-900">Subject: {generated.subject}</p>
                  <button
                    type="button"
                    onClick={() => copyText("main", `Subject: ${generated.subject}\n\n${generated.body}`)}
                    className={secondaryBtnCls}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedKey === "main" ? "Copied!" : "Copy Message"}
                  </button>
                </div>
                <textarea
                  rows={9}
                  value={generated.body}
                  onChange={(e) => setGenerated((g: any) => ({ ...g, body: e.target.value }))}
                  className={`${inputCls} w-full font-mono text-[11px]`}
                />
                {generated.translated_body && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 font-semibold text-teal-900">
                        <Languages className="w-3.5 h-3.5" /> Translated Version
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText("trans", generated.translated_body)}
                        className="text-[11px] font-semibold text-teal-700 hover:underline"
                      >
                        {copiedKey === "trans" ? "Copied!" : "Copy Translation"}
                      </button>
                    </div>
                    {generated.translated_subject && <p className="font-semibold text-slate-900">{generated.translated_subject}</p>}
                    <p className="whitespace-pre-line text-slate-800">{generated.translated_body}</p>
                  </div>
                )}
              </div>
            )}
          </SurfaceCard>

          <SurfaceCard title={`Recent Communication Drafts (${logs.length})`}>
            {logs.length === 0 ? (
              <p className="text-xs text-slate-500">No drafts recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1 text-xs">
                {logs.map((l) => (
                  <div key={l.id} className="p-3 rounded-lg border border-slate-200/80 bg-slate-50/60 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{l.subject}</p>
                      <p className="text-[11px] text-slate-500">
                        {l.recipient_role} Â· {l.channel.replace(/_/g, " ")} Â· {l.language.toUpperCase()} Â· {formatDate(l.created_at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(l.id, `${l.subject}\n\n${l.body}`)}
                      className={secondaryBtnCls}
                    >
                      {copiedKey === l.id ? <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
}
