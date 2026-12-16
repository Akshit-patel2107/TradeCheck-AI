"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeIndianRupee,
  Calculator,
  CheckCircle2,
  CreditCard,
  MailCheck,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusBadgeClass } from "@/lib/utils";

const COST_CATEGORIES = [
  "manufacturing",
  "packaging",
  "inland_transport",
  "port_handling",
  "documentation",
  "customs_duty",
  "freight",
  "insurance",
  "bank_charges",
  "fx_conversion",
  "warehousing",
  "demurrage",
  "other",
];

const EBRC_STATUSES = [
  "pending",
  "bank_advice_awaited",
  "submitted_to_ad_bank",
  "ebrc_issued_verified",
];

function formatInr(value: number | string | null | undefined) {
  const num = Number(value ?? 0);
  return `₹${num.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export default function FinancePage() {
  const { activeOrg } = useAuth();
  const canWrite = activeOrg?.role !== "viewer";
  const qc = useQueryClient();

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create receivable form
  const [invoiceNo, setInvoiceNo] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [totalAmount, setTotalAmount] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState("");
  const [invoiceFxRate, setInvoiceFxRate] = useState("84.50");
  const [adBankName, setAdBankName] = useState("");
  const [txId, setTxId] = useState("");

  // Inline payment / recovery / eBRC state keyed by receivable id
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payFxRates, setPayFxRates] = useState<Record<string, string>>({});
  const [payRefs, setPayRefs] = useState<Record<string, string>>({});
  const [recoveryEmails, setRecoveryEmails] = useState<Record<string, string>>({});
  const [ebrcRefs, setEbrcRefs] = useState<Record<string, string>>({});

  // FX Rate form
  const [fxBase, setFxBase] = useState("USD");
  const [fxValue, setFxValue] = useState("84.75");
  const [fxSource, setFxSource] = useState("RBI FBIL Reference / Manual Entry");

  // Profitability & 13-category cost state
  const [profitTxId, setProfitTxId] = useState("");
  const [costCategory, setCostCategory] = useState("freight");
  const [costDesc, setCostDesc] = useState("");
  const [costAmount, setCostAmount] = useState("");
  const [costCurrency, setCostCurrency] = useState("USD");
  const [costFxRate, setCostFxRate] = useState("84.50");
  const [unitsInput, setUnitsInput] = useState("1000");

  const { data: summary } = useQuery<any>({
    queryKey: ["finance-summary", activeOrg?.id],
    queryFn: () => apiFetch("/finance/summary"),
    enabled: Boolean(activeOrg),
  });

  const { data: receivables = [], isLoading: recLoading } = useQuery<any[]>({
    queryKey: ["receivables", activeOrg?.id],
    queryFn: () => apiFetch("/finance/receivables"),
    enabled: Boolean(activeOrg),
  });

  const { data: fxRates = [] } = useQuery<any[]>({
    queryKey: ["fx-rates", activeOrg?.id],
    queryFn: () => apiFetch("/finance/fx-rates"),
    enabled: Boolean(activeOrg),
  });

  const { data: transactions = [] } = useQuery<any[]>({
    queryKey: ["tx-finance", activeOrg?.id],
    queryFn: () => apiFetch("/transactions"),
    enabled: Boolean(activeOrg),
  });

  useEffect(() => {
    if (!profitTxId && transactions.length > 0) {
      setProfitTxId(transactions[0].id);
    }
  }, [transactions, profitTxId]);

  const { data: profitability } = useQuery<any>({
    queryKey: ["profitability", activeOrg?.id, profitTxId, unitsInput],
    queryFn: () => {
      const units = Number(unitsInput) > 0 ? `&units=${Number(unitsInput)}` : "";
      return apiFetch(`/finance/profitability/${profitTxId}?${units.replace(/^&/, "")}`);
    },
    enabled: Boolean(activeOrg && profitTxId),
  });

  const invalidateFinance = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["finance-summary", activeOrg?.id] }),
      qc.invalidateQueries({ queryKey: ["receivables", activeOrg?.id] }),
      qc.invalidateQueries({ queryKey: ["fx-rates", activeOrg?.id] }),
      qc.invalidateQueries({ queryKey: ["profitability", activeOrg?.id] }),
    ]);
  };

  const handleCreateReceivable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/finance/receivables", {
        method: "POST",
        body: JSON.stringify({
          transaction_id: txId || null,
          invoice_number: invoiceNo,
          buyer_name: buyerName,
          currency,
          total_amount: Number(totalAmount),
          invoice_date: invoiceDate,
          due_date: dueDate,
          invoice_fx_rate: invoiceFxRate ? Number(invoiceFxRate) : null,
          invoice_fx_source: invoiceFxRate ? "Manual booking rate" : null,
          ad_bank_name: adBankName || null,
        }),
      });
      setInvoiceNo("");
      setBuyerName("");
      setTotalAmount("");
      setDueDate("");
      setNotice("Receivable invoice recorded and overdue/FX tracking initialized.");
      await invalidateFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record receivable.");
    }
  };

  const handleRecordPayment = async (rec: any) => {
    const amt = Number(payAmounts[rec.id] || 0);
    if (amt <= 0) {
      setError("Enter a positive payment amount.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/finance/receivables/${rec.id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          amount: amt,
          currency: rec.currency,
          actual_fx_rate: payFxRates[rec.id] ? Number(payFxRates[rec.id]) : null,
          reference_number: payRefs[rec.id] || null,
        }),
      });
      setPayAmounts((prev) => ({ ...prev, [rec.id]: "" }));
      setPayRefs((prev) => ({ ...prev, [rec.id]: "" }));
      setNotice(`Payment recorded for ${rec.invoice_number}. FX gain/loss and status updated.`);
      await invalidateFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record payment.");
    }
  };

  const handleUpdateEbrc = async (recId: string, ebrcStatus: string) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/finance/receivables/${recId}/ebrc`, {
        method: "PATCH",
        body: JSON.stringify({
          ebrc_status: ebrcStatus,
          firc_or_brc_ref: ebrcRefs[recId] || null,
        }),
      });
      setNotice("eBRC compliance status updated.");
      await invalidateFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update eBRC status.");
    }
  };

  const handleStageRecovery = async (rec: any) => {
    const email = (recoveryEmails[rec.id] || "").trim();
    if (!email) {
      setError("Enter recipient buyer email to stage a recovery reminder draft.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<any>(`/finance/receivables/${rec.id}/recovery-draft`, {
        method: "POST",
        body: JSON.stringify({ recipient_email: email }),
      });
      setNotice(
        `Recovery email staged for approval (${res.approval_request_id.slice(0, 8)}). Nothing is sent without approval.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stage recovery draft.");
    }
  };

  const handleAddFxRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/finance/fx-rates", {
        method: "POST",
        body: JSON.stringify({
          base_currency: fxBase.toUpperCase(),
          quote_currency: "INR",
          rate: Number(fxValue),
          rate_source: fxSource,
          is_indicative: true,
        }),
      });
      setNotice(`Recorded ${fxBase.toUpperCase()}/INR = ${fxValue} (${fxSource}).`);
      await invalidateFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save FX rate.");
    }
  };

  const handleAddCost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profitTxId) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/finance/costs", {
        method: "POST",
        body: JSON.stringify({
          transaction_id: profitTxId,
          cost_category: costCategory,
          description: costDesc || costCategory.replace(/_/g, " "),
          amount: Number(costAmount),
          currency: costCurrency.toUpperCase(),
          fx_rate_to_inr: Number(costFxRate || 1),
          fx_source: costCurrency === "INR" ? "Domestic INR" : "Manual conversion rate",
          is_actual: true,
        }),
      });
      setCostDesc("");
      setCostAmount("");
      setNotice("Cost line added and real profitability recalculated.");
      await invalidateFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save transaction cost.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-teal-600">
            Receivables, FX &amp; True Landed Profitability
          </p>
          <h1 className="mt-1 text-2xl font-bold text-[#0A1A3A]">
            Finance, Realisation &amp; Margin Control
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track export receivables, partial payments, FX gain/loss, DGFT eBRC readiness, and true INR net margins per transaction.
          </p>
        </div>
        <Link
          href="/app/operations"
          className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <MailCheck className="h-3.5 w-3.5 text-teal-600" />
          Review Staged Approvals
        </Link>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800">
          {notice}
        </div>
      )}

      {/* Multi-currency exposure strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">Total Invoices</div>
          <div className="mt-1 text-2xl font-bold text-[#0A1A3A]">{summary?.total_invoices ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">Overdue Receivables</div>
          <div className="mt-1 text-2xl font-bold text-red-600">{summary?.overdue_invoices ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">Partially Paid</div>
          <div className="mt-1 text-2xl font-bold text-amber-600">{summary?.partially_paid_invoices ?? 0}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs text-slate-500">FX Feed Status</div>
          <div className="mt-1 text-xs font-semibold text-slate-700">
            {summary?.fx_adapter_status?.configured ? "Live FX Feed" : "Manual / RBI Ref Entry"}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {summary?.currency_exposure?.length
              ? summary.currency_exposure
                  .map((c: any) => `${c.currency} ${Number(c.outstanding).toLocaleString()} out`)
                  .join(" | ")
              : "No open exposure yet"}
          </div>
        </div>
      </div>

      {/* Create Receivable + FX Reference */}
      <div className="grid gap-6 lg:grid-cols-3">
        <form onSubmit={handleCreateReceivable} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#0A1A3A]">
            <CreditCard className="h-4 w-4 text-teal-600" />
            Record Export Receivable Invoice
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              required
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
              placeholder="Invoice No (e.g. EXP/26/001)"
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              required
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              placeholder="Buyer legal name"
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <select
              value={txId}
              onChange={(e) => setTxId(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">Optional: Link Transaction</option>
              {transactions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.reference_code} — {t.title}
                </option>
              ))}
            </select>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
              <option value="AED">AED</option>
              <option value="INR">INR</option>
            </select>
            <input
              required
              type="number"
              step="0.01"
              value={totalAmount}
              onChange={(e) => setTotalAmount(e.target.value)}
              placeholder="Invoice Amount"
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="number"
              step="0.01"
              value={invoiceFxRate}
              onChange={(e) => setInvoiceFxRate(e.target.value)}
              placeholder="Booked FX Rate to INR"
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
            <div>
              <label className="text-[11px] text-slate-500">Invoice Date</label>
              <input
                required
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-500">Payment Due Date</label>
              <input
                required
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-500">AD Bank Name</label>
              <input
                value={adBankName}
                onChange={(e) => setAdBankName(e.target.value)}
                placeholder="e.g. HDFC Trade Desk"
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>
          </div>
          {canWrite && (
            <button className="rounded-full bg-[#0A1A3A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#17306B]">
              Save Export Receivable
            </button>
          )}
        </form>

        {/* Currency FX Rate Manager */}
        <form onSubmit={handleAddFxRate} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-bold text-[#0A1A3A]">
            <RefreshCw className="h-4 w-4 text-teal-600" />
            FX Rate Ledger (INR)
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={fxBase}
              onChange={(e) => setFxBase(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="USD">USD / INR</option>
              <option value="EUR">EUR / INR</option>
              <option value="GBP">GBP / INR</option>
              <option value="AED">AED / INR</option>
            </select>
            <input
              required
              type="number"
              step="0.0001"
              value={fxValue}
              onChange={(e) => setFxValue(e.target.value)}
              placeholder="Rate"
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <input
            required
            value={fxSource}
            onChange={(e) => setFxSource(e.target.value)}
            placeholder="Source attribution (e.g. RBI FBIL)"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          {canWrite && (
            <button className="w-full rounded-full border border-[#0A1A3A] px-4 py-2 text-xs font-semibold text-[#0A1A3A] hover:bg-slate-50">
              Record Timestamped FX Rate
            </button>
          )}
          <div className="max-h-28 space-y-1 overflow-y-auto pt-1 text-xs">
            {fxRates.slice(0, 4).map((fx) => (
              <div key={fx.id} className="flex items-center justify-between rounded border border-slate-100 px-2.5 py-1.5">
                <span className="font-mono font-semibold text-[#0A1A3A]">
                  {fx.base_currency}/INR {fx.rate}
                </span>
                <span className="truncate pl-2 text-[11px] text-slate-500">{fx.rate_source}</span>
              </div>
            ))}
          </div>
        </form>
      </div>

      {/* Receivables Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-bold text-[#0A1A3A]">Receivables, Realisation &amp; eBRC Ledger</h2>
        {recLoading ? (
          <p className="mt-3 text-sm text-slate-500">Loading export receivables...</p>
        ) : receivables.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No receivable invoices recorded yet.</p>
        ) : (
          <div className="mt-4 space-y-4">
            {receivables.map((rec) => (
              <div key={rec.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#0A1A3A]">{rec.invoice_number}</span>
                      <span className="text-sm font-semibold text-slate-800">{rec.buyer_name}</span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(rec.status)}`}>
                        {rec.status.replace(/_/g, " ")}
                      </span>
                      {rec.overdue_days > 0 && (
                        <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700">
                          {rec.overdue_days}d overdue
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-4 text-xs text-slate-600">
                      <span>Total: {rec.currency} {Number(rec.total_amount).toLocaleString()}</span>
                      <span>Received: {rec.currency} {Number(rec.amount_received).toLocaleString()}</span>
                      <span className="font-semibold text-[#0A1A3A]">
                        Outstanding: {rec.currency} {Number(rec.outstanding_amount).toLocaleString()}
                      </span>
                      <span>Due: {rec.due_date}</span>
                      {rec.fx_gain_loss_inr !== null && rec.fx_gain_loss_inr !== undefined && (
                        <span className={Number(rec.fx_gain_loss_inr) >= 0 ? "font-semibold text-emerald-700" : "font-semibold text-red-600"}>
                          FX Realisation Diff: {formatInr(rec.fx_gain_loss_inr)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-semibold text-slate-700">eBRC: {rec.ebrc_status.replace(/_/g, " ")}</div>
                    <div className="text-[11px] text-slate-500">{rec.ad_bank_name || "AD Bank not set"}</div>
                  </div>
                </div>

                {/* Actions: Partial payment + Recovery Draft + eBRC */}
                {canWrite && (
                  <div className="mt-4 grid gap-3 border-t border-slate-100 pt-3 lg:grid-cols-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        step="0.01"
                        value={payAmounts[rec.id] || ""}
                        onChange={(e) => setPayAmounts((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder={`Payment (${rec.currency})`}
                        className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={payFxRates[rec.id] || ""}
                        onChange={(e) => setPayFxRates((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder="Actual FX"
                        className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        value={payRefs[rec.id] || ""}
                        onChange={(e) => setPayRefs((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder="SWIFT / FIRC Ref"
                        className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleRecordPayment(rec)}
                        className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                      >
                        Record Payment
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="email"
                        value={recoveryEmails[rec.id] || ""}
                        onChange={(e) => setRecoveryEmails((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder="Buyer email for reminder"
                        className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleStageRecovery(rec)}
                        className="rounded-lg border border-[#0A1A3A] px-3 py-1.5 text-xs font-semibold text-[#0A1A3A] hover:bg-slate-50"
                      >
                        Stage Recovery Email
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={ebrcRefs[rec.id] || ""}
                        onChange={(e) => setEbrcRefs((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder="eBRC / IRM Ref"
                        className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <select
                        value={rec.ebrc_status}
                        onChange={(e) => handleUpdateEbrc(rec.id, e.target.value)}
                        className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      >
                        {EBRC_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st.replace(/_/g, " ")}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {rec.ebrc_checklist?.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {rec.ebrc_checklist.map((item: any, idx: number) => (
                      <span
                        key={idx}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] ${
                          item.done ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {item.item}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 13-Category Landed Cost & Real Profit Calculator */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-[#0A1A3A]">
              <Calculator className="h-4 w-4 text-teal-600" />
              13-Category Landed Cost &amp; True Net Profit Engine
            </div>
            <p className="text-xs text-slate-500">
              Combines linked export invoice revenue, actual FX conversion, freight, CHA, bank charges, duty, and demurrage.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={profitTxId}
              onChange={(e) => setProfitTxId(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="">Select transaction...</option>
              {transactions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.reference_code} — {t.title}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              value={unitsInput}
              onChange={(e) => setUnitsInput(e.target.value)}
              placeholder="Units"
              className="w-24 rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {profitability ? (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">Expected Revenue (INR)</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0A1A3A]">
                  {formatInr(profitability.expected_revenue_inr)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">Total Landed Costs</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0A1A3A]">
                  {formatInr(profitability.total_cost_inr)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">Expected Net Profit</div>
                <div
                  className={`mt-1 font-mono text-lg font-bold ${
                    profitability.expected_profit_inr >= 0 ? "text-emerald-700" : "text-red-600"
                  }`}
                >
                  {formatInr(profitability.expected_profit_inr)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">Gross Margin</div>
                <div className="mt-1 font-mono text-lg font-bold text-teal-700">
                  {profitability.gross_margin_pct !== null ? `${profitability.gross_margin_pct}%` : "N/A"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">Unit Cost (INR)</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0A1A3A]">
                  {profitability.unit_cost_inr !== null ? formatInr(profitability.unit_cost_inr) : "Set units"}
                </div>
              </div>
            </div>

            {canWrite && (
              <form onSubmit={handleAddCost} className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/50 p-4 sm:grid-cols-6">
                <select
                  value={costCategory}
                  onChange={(e) => setCostCategory(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs sm:col-span-2"
                >
                  {COST_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
                <input
                  value={costDesc}
                  onChange={(e) => setCostDesc(e.target.value)}
                  placeholder="Cost note / vendor"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  value={costAmount}
                  onChange={(e) => setCostAmount(e.target.value)}
                  placeholder="Amount"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                />
                <div className="flex gap-1">
                  <select
                    value={costCurrency}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCostCurrency(val);
                      if (val === "INR") setCostFxRate("1");
                      else if (val === "USD") setCostFxRate("84.50");
                    }}
                    className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs"
                  >
                    <option value="INR">INR</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                  </select>
                  <input
                    required
                    type="number"
                    step="0.01"
                    value={costFxRate}
                    onChange={(e) => setCostFxRate(e.target.value)}
                    placeholder="FX"
                    className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs"
                  />
                </div>
                <button className="rounded-lg bg-[#0A1A3A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#17306B]">
                  Add Cost Line
                </button>
              </form>
            )}

            {profitability.insights?.length > 0 && (
              <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <TrendingUp className="h-3.5 w-3.5" />
                  Automated Margin Diagnostics
                </div>
                {profitability.insights.map((ins: string, idx: number) => (
                  <div key={idx}>• {ins}</div>
                ))}
              </div>
            )}

            {profitability.cost_lines?.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Category</th>
                      <th className="py-2 pr-4">Description</th>
                      <th className="py-2 pr-4">Original</th>
                      <th className="py-2 pr-4">FX Source</th>
                      <th className="py-2 text-right">Amount (INR)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profitability.cost_lines.map((line: any) => (
                      <tr key={line.id} className="border-b border-slate-100">
                        <td className="py-2 pr-4 font-medium capitalize text-slate-800">
                          {line.cost_category.replace(/_/g, " ")}
                        </td>
                        <td className="py-2 pr-4 text-slate-600">{line.description}</td>
                        <td className="py-2 pr-4 font-mono">
                          {line.currency} {Number(line.amount).toLocaleString()}
                        </td>
                        <td className="py-2 pr-4 text-slate-500">{line.fx_source}</td>
                        <td className="py-2 text-right font-mono font-semibold text-[#0A1A3A]">
                          {formatInr(line.inr_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-500">
            Create or select a trade transaction to compute multi-currency landed costs and net profit.
          </p>
        )}
      </div>
    </div>
  );
}
