"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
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
import {
  accentBtnCls,
  AppPageHeader,
  BannerAlert,
  EmptyState,
  inputCls,
  MetricTile,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SkeletonRows,
  SurfaceCard,
} from "@/components/app/ui";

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

  const [invoiceNo, setInvoiceNo] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [totalAmount, setTotalAmount] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState("");
  const [invoiceFxRate, setInvoiceFxRate] = useState("84.50");
  const [adBankName, setAdBankName] = useState("");
  const [txId, setTxId] = useState("");

  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payFxRates, setPayFxRates] = useState<Record<string, string>>({});
  const [payRefs, setPayRefs] = useState<Record<string, string>>({});
  const [recoveryEmails, setRecoveryEmails] = useState<Record<string, string>>({});
  const [ebrcRefs, setEbrcRefs] = useState<Record<string, string>>({});

  const [fxBase, setFxBase] = useState("USD");
  const [fxValue, setFxValue] = useState("84.75");
  const [fxSource, setFxSource] = useState("RBI FBIL Reference / Manual Entry");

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
      <AppPageHeader
        eyebrow="Receivables, FX & Margins"
        title="Finance, Realisation & Margin Control"
        description="Track export receivables, partial payments, FX gain/loss, DGFT eBRC readiness, and true INR net margins per transaction."
        actions={
          <Link href="/app/operations" className={secondaryBtnCls}>
            <MailCheck className="h-3.5 w-3.5 text-teal-600" />
            Review Staged Approvals
          </Link>
        }
      />

      {error && <BannerAlert tone="error">{error}</BannerAlert>}
      {notice && <BannerAlert tone="success">{notice}</BannerAlert>}

      {/* Multi-currency exposure strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricTile label="Total Invoices" value={summary?.total_invoices ?? 0} icon={CreditCard} />
        <MetricTile
          label="Overdue Receivables"
          value={summary?.overdue_invoices ?? 0}
          icon={AlertTriangle}
          tone={summary?.overdue_invoices > 0 ? "crimson" : "default"}
        />
        <MetricTile
          label="Partially Paid"
          value={summary?.partially_paid_invoices ?? 0}
          icon={BadgeIndianRupee}
          tone="amber"
        />
        <MetricTile
          label="FX Feed Status"
          value={summary?.fx_adapter_status?.configured ? "Live FX" : "Manual"}
          icon={RefreshCw}
          tone="teal"
          hint={
            summary?.currency_exposure?.length
              ? summary.currency_exposure
                  .map((c: any) => `${c.currency} ${Number(c.outstanding).toLocaleString()} out`)
                  .join(" · ")
              : "No open exposure yet"
          }
        />
      </div>

      {/* Create Receivable + FX Reference */}
      <div className="grid gap-5 lg:grid-cols-3">
        <SurfaceCard
          className="lg:col-span-2"
          title={
            <span className="inline-flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-teal-600" />
              Record Export Receivable Invoice
            </span>
          }
        >
          <form onSubmit={handleCreateReceivable} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                required
                value={invoiceNo}
                onChange={(e) => setInvoiceNo(e.target.value)}
                placeholder="Invoice No (e.g. EXP/26/001)"
                className={`${inputCls} font-mono`}
              />
              <input
                required
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Buyer legal name"
                className={inputCls}
              />
              <select value={txId} onChange={(e) => setTxId(e.target.value)} className={selectCls}>
                <option value="">Optional: Link Transaction</option>
                {transactions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.reference_code} — {t.title}
                  </option>
                ))}
              </select>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={selectCls}>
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
                className={`${inputCls} font-mono`}
              />
              <input
                type="number"
                step="0.01"
                value={invoiceFxRate}
                onChange={(e) => setInvoiceFxRate(e.target.value)}
                placeholder="Booked FX Rate to INR"
                className={`${inputCls} font-mono`}
              />
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Invoice Date</label>
                <input
                  required
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Payment Due Date</label>
                <input
                  required
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">AD Bank Name</label>
                <input
                  value={adBankName}
                  onChange={(e) => setAdBankName(e.target.value)}
                  placeholder="e.g. HDFC Trade Desk"
                  className={inputCls}
                />
              </div>
            </div>
            {canWrite && (
              <button type="submit" className={primaryBtnCls}>
                Save Export Receivable
              </button>
            )}
          </form>
        </SurfaceCard>

        <SurfaceCard
          title={
            <span className="inline-flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-teal-600" />
              FX Rate Ledger (INR)
            </span>
          }
        >
          <form onSubmit={handleAddFxRate} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <select value={fxBase} onChange={(e) => setFxBase(e.target.value)} className={selectCls}>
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
                className={`${inputCls} font-mono`}
              />
            </div>
            <input
              required
              value={fxSource}
              onChange={(e) => setFxSource(e.target.value)}
              placeholder="Source attribution (e.g. RBI FBIL)"
              className={inputCls}
            />
            {canWrite && (
              <button type="submit" className={`${secondaryBtnCls} w-full`}>
                Record Timestamped FX Rate
              </button>
            )}
            <div className="max-h-28 space-y-1.5 overflow-y-auto pt-1 text-xs">
              {fxRates.slice(0, 4).map((fx) => (
                <div
                  key={fx.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200/75 bg-slate-50/70 px-2.5 py-1.5"
                >
                  <span className="font-mono font-semibold text-slate-900">
                    {fx.base_currency}/INR {fx.rate}
                  </span>
                  <span className="truncate pl-2 text-[11px] text-slate-500">{fx.rate_source}</span>
                </div>
              ))}
            </div>
          </form>
        </SurfaceCard>
      </div>

      {/* Receivables Ledger */}
      <SurfaceCard title="Receivables, Realisation & eBRC Ledger" noPadding>
        {recLoading ? (
          <SkeletonRows rows={3} />
        ) : receivables.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="No receivable invoices recorded"
            description="Record an export invoice above to track payment realisation, FX delta, and eBRC compliance."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {receivables.map((rec) => (
              <div key={rec.id} className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900">{rec.invoice_number}</span>
                      <span className="text-sm font-medium text-slate-700">{rec.buyer_name}</span>
                      <span className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold capitalize ${statusBadgeClass(rec.status)}`}>
                        {rec.status.replace(/_/g, " ")}
                      </span>
                      {rec.overdue_days > 0 && (
                        <span className="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                          {rec.overdue_days}d overdue
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-4 text-xs text-slate-600 font-mono tabular-nums">
                      <span>
                        Total: {rec.currency} {Number(rec.total_amount).toLocaleString()}
                      </span>
                      <span>
                        Received: {rec.currency} {Number(rec.amount_received).toLocaleString()}
                      </span>
                      <span className="font-semibold text-slate-900">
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
                    <div className="font-semibold text-slate-800">eBRC: {rec.ebrc_status.replace(/_/g, " ")}</div>
                    <div className="text-[11px] text-slate-500">{rec.ad_bank_name || "AD Bank not set"}</div>
                  </div>
                </div>

                {canWrite && (
                  <div className="grid gap-3 border-t border-slate-100 pt-3 lg:grid-cols-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        step="0.01"
                        value={payAmounts[rec.id] || ""}
                        onChange={(e) => setPayAmounts((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder={`Pay (${rec.currency})`}
                        className={`${inputCls} w-24 py-1.5 font-mono text-xs`}
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={payFxRates[rec.id] || ""}
                        onChange={(e) => setPayFxRates((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder="FX"
                        className={`${inputCls} w-20 py-1.5 font-mono text-xs`}
                      />
                      <input
                        value={payRefs[rec.id] || ""}
                        onChange={(e) => setPayRefs((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder="SWIFT / FIRC"
                        className={`${inputCls} w-28 py-1.5 font-mono text-xs`}
                      />
                      <button type="button" onClick={() => handleRecordPayment(rec)} className={accentBtnCls}>
                        Record Pay
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="email"
                        value={recoveryEmails[rec.id] || ""}
                        onChange={(e) => setRecoveryEmails((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder="Buyer email for reminder"
                        className={`${inputCls} flex-1 py-1.5 text-xs`}
                      />
                      <button type="button" onClick={() => handleStageRecovery(rec)} className={secondaryBtnCls}>
                        Stage Recovery
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={ebrcRefs[rec.id] || ""}
                        onChange={(e) => setEbrcRefs((p) => ({ ...p, [rec.id]: e.target.value }))}
                        placeholder="eBRC / IRM Ref"
                        className={`${inputCls} w-28 py-1.5 font-mono text-xs`}
                      />
                      <select
                        value={rec.ebrc_status}
                        onChange={(e) => handleUpdateEbrc(rec.id, e.target.value)}
                        className={`${selectCls} flex-1 py-1.5 text-xs`}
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
                  <div className="flex flex-wrap gap-2">
                    {rec.ebrc_checklist.map((item: any, idx: number) => (
                      <span
                        key={idx}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${
                          item.done
                            ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                            : "bg-slate-50 border-slate-200 text-slate-600"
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
      </SurfaceCard>

      {/* 13-Category Landed Cost & Real Profit Calculator */}
      <SurfaceCard
        title={
          <span className="inline-flex items-center gap-2">
            <Calculator className="h-4 w-4 text-teal-600" />
            13-Category Landed Cost &amp; True Net Profit Engine
          </span>
        }
        subtitle="Combines linked export invoice revenue, actual FX conversion, freight, CHA, bank charges, duty, and demurrage"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={profitTxId}
              onChange={(e) => setProfitTxId(e.target.value)}
              className={`${selectCls} text-xs`}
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
              className={`${inputCls} w-24 font-mono`}
            />
          </div>
        }
      >
        {profitability ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-5">
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                <div className="text-[11px] text-slate-500">Expected Revenue (INR)</div>
                <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                  {formatInr(profitability.expected_revenue_inr)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                <div className="text-[11px] text-slate-500">Total Landed Costs</div>
                <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                  {formatInr(profitability.total_cost_inr)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                <div className="text-[11px] text-slate-500">Expected Net Profit</div>
                <div
                  className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                    profitability.expected_profit_inr >= 0 ? "text-emerald-700" : "text-red-600"
                  }`}
                >
                  {formatInr(profitability.expected_profit_inr)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                <div className="text-[11px] text-slate-500">Gross Margin</div>
                <div className="mt-1 font-mono text-lg font-semibold text-teal-700 tabular-nums">
                  {profitability.gross_margin_pct !== null ? `${profitability.gross_margin_pct}%` : "N/A"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                <div className="text-[11px] text-slate-500">Unit Cost (INR)</div>
                <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                  {profitability.unit_cost_inr !== null ? formatInr(profitability.unit_cost_inr) : "Set units"}
                </div>
              </div>
            </div>

            {canWrite && (
              <form
                onSubmit={handleAddCost}
                className="grid gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 sm:grid-cols-6"
              >
                <select
                  value={costCategory}
                  onChange={(e) => setCostCategory(e.target.value)}
                  className={`${selectCls} sm:col-span-2 text-xs`}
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
                  className={`${inputCls} text-xs`}
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  value={costAmount}
                  onChange={(e) => setCostAmount(e.target.value)}
                  placeholder="Amount"
                  className={`${inputCls} font-mono text-xs`}
                />
                <div className="flex gap-1.5">
                  <select
                    value={costCurrency}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCostCurrency(val);
                      if (val === "INR") setCostFxRate("1");
                      else if (val === "USD") setCostFxRate("84.50");
                    }}
                    className={`${selectCls} w-20 text-xs`}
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
                    className={`${inputCls} w-20 font-mono text-xs`}
                  />
                </div>
                <button type="submit" className={primaryBtnCls}>
                  Add Cost Line
                </button>
              </form>
            )}

            {profitability.insights?.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900">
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
                    <tr className="border-b border-slate-200 text-slate-500 font-medium">
                      <th className="py-2.5 pr-4">Category</th>
                      <th className="py-2.5 pr-4">Description</th>
                      <th className="py-2.5 pr-4">Original</th>
                      <th className="py-2.5 pr-4">FX Source</th>
                      <th className="py-2.5 text-right">Amount (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {profitability.cost_lines.map((line: any) => (
                      <tr key={line.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 pr-4 font-medium capitalize text-slate-900">
                          {line.cost_category.replace(/_/g, " ")}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-600">{line.description}</td>
                        <td className="py-2.5 pr-4 font-mono tabular-nums">
                          {line.currency} {Number(line.amount).toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-500">{line.fx_source}</td>
                        <td className="py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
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
          <EmptyState
            icon={Calculator}
            title="Select a transaction"
            description="Create or select a trade transaction above to compute multi-currency landed costs and net profit."
          />
        )}
      </SurfaceCard>
    </div>
  );
}
