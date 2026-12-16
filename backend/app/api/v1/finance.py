from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.models import (
    ApprovalRequest,
    Counterparty,
    CurrencyRateRecord,
    OperationalTask,
    PaymentRecord,
    ReceivableInvoice,
    RiskAlert,
    Shipment,
    Transaction,
    TransactionCost,
)

router = APIRouter(prefix="/finance", tags=["Financial Intelligence, Recovery & Costing"])
settings = get_settings()

ALLOWED_COST_CATEGORIES = {
    "manufacturing", "packaging", "inland_transport", "port_handling",
    "documentation", "customs_duty", "freight", "insurance",
    "bank_charges", "fx_conversion", "warehousing", "demurrage", "other",
}


class ReceivableCreate(BaseModel):
    transaction_id: Optional[str] = None
    shipment_id: Optional[str] = None
    counterparty_id: Optional[str] = None
    invoice_number: str = Field(min_length=2, max_length=80)
    buyer_name: str = Field(min_length=2, max_length=255)
    currency: str = Field(default="USD", max_length=12)
    total_amount: float = Field(gt=0)
    invoice_date: str = Field(min_length=8, max_length=32)
    due_date: str = Field(min_length=8, max_length=32)
    payment_terms: Optional[str] = None
    invoice_fx_rate: Optional[float] = Field(default=None, gt=0)
    invoice_fx_source: Optional[str] = None
    ad_bank_name: Optional[str] = None
    notes: Optional[str] = None


class PaymentCreate(BaseModel):
    amount: float = Field(gt=0)
    currency: Optional[str] = None
    payment_date: Optional[str] = None
    reference_number: Optional[str] = None
    actual_fx_rate: Optional[float] = Field(default=None, gt=0)
    bank_charges: float = Field(default=0.0, ge=0)
    notes: Optional[str] = None


class EBRCUpdate(BaseModel):
    ebrc_status: str = Field(pattern="^(pending|bank_advice_awaited|submitted_to_ad_bank|ebrc_issued_verified)$")
    ad_bank_name: Optional[str] = None
    firc_or_brc_ref: Optional[str] = None
    notes: Optional[str] = None


class RecoveryDraftRequest(BaseModel):
    recipient_email: str = Field(min_length=5, max_length=255)
    subject: Optional[str] = None
    custom_note: Optional[str] = None


class FXRateCreate(BaseModel):
    base_currency: str = Field(min_length=3, max_length=12)
    quote_currency: str = Field(default="INR", max_length=12)
    rate: float = Field(gt=0)
    rate_source: str = Field(min_length=2, max_length=120)
    as_of_date: Optional[str] = None
    is_indicative: bool = True


class CostCreate(BaseModel):
    transaction_id: str
    shipment_id: Optional[str] = None
    cost_category: str
    description: str = Field(min_length=2, max_length=255)
    amount: float = Field(ge=0)
    currency: str = Field(default="INR", max_length=12)
    fx_rate_to_inr: float = Field(gt=0)
    fx_source: str = Field(default="Direct INR / Manual Rate", max_length=120)
    quantity_basis: Optional[float] = Field(default=None, gt=0)
    is_actual: bool = True


def _parse_date(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(val.strip()[:10], fmt)
        except ValueError:
            continue
    return None


def _compute_overdue_days(inv: ReceivableInvoice) -> int:
    outstanding = max(0.0, round(inv.total_amount - inv.amount_received, 2))
    if outstanding <= 0.0:
        return 0
    due_dt = _parse_date(inv.due_date)
    if not due_dt:
        return 0
    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    return max(0, (now_dt - due_dt).days)


def _sync_invoice_status(inv: ReceivableInvoice) -> str:
    outstanding = max(0.0, round(inv.total_amount - inv.amount_received, 2))
    if outstanding <= 0.01:
        if inv.status != "reconciled":
            inv.status = "paid"
    elif _compute_overdue_days(inv) > 0:
        inv.status = "overdue"
    elif inv.amount_received > 0.0:
        inv.status = "partially_paid"
    else:
        inv.status = "issued"
    return inv.status


def _serialize_receivable(db: Session, inv: ReceivableInvoice) -> Dict[str, Any]:
    _sync_invoice_status(inv)
    outstanding = max(0.0, round(inv.total_amount - inv.amount_received, 2))
    overdue_days = _compute_overdue_days(inv)
    payments = (
        db.query(PaymentRecord)
        .filter(PaymentRecord.receivable_id == inv.id, PaymentRecord.organisation_id == inv.organisation_id)
        .order_by(PaymentRecord.created_at.asc())
        .all()
    )
    fx_gain_loss_inr: Optional[float] = None
    if inv.invoice_fx_rate:
        diff_total = 0.0
        any_fx = False
        for p in payments:
            if p.actual_fx_rate:
                any_fx = True
                diff_total += (p.actual_fx_rate - inv.invoice_fx_rate) * p.amount
        if any_fx:
            fx_gain_loss_inr = round(diff_total, 2)

    return {
        "id": inv.id, "transaction_id": inv.transaction_id, "shipment_id": inv.shipment_id,
        "counterparty_id": inv.counterparty_id, "invoice_number": inv.invoice_number,
        "buyer_name": inv.buyer_name, "currency": inv.currency, "total_amount": inv.total_amount,
        "amount_received": round(inv.amount_received, 2), "outstanding_amount": outstanding,
        "invoice_date": inv.invoice_date, "due_date": inv.due_date, "payment_terms": inv.payment_terms,
        "status": inv.status, "overdue_days": overdue_days,
        "invoice_fx_rate": inv.invoice_fx_rate, "invoice_fx_source": inv.invoice_fx_source,
        "fx_gain_loss_inr": fx_gain_loss_inr,
        "ebrc_status": inv.ebrc_status, "ad_bank_name": inv.ad_bank_name,
        "firc_or_brc_ref": inv.firc_or_brc_ref, "notes": inv.notes,
        "ebrc_checklist": [
            {"item": "Commercial Invoice & Shipping Bill Linked", "done": bool(inv.transaction_id)},
            {"item": "Full Export Proceeds Realised", "done": outstanding <= 0.01},
            {"item": "Bank Realisation / FIRC Reference Recorded", "done": bool(inv.firc_or_brc_ref)},
            {"item": "AD Bank EDPMS / eBRC Confirmed", "done": inv.ebrc_status == "ebrc_issued_verified"},
        ],
        "payments": [
            {
                "id": p.id, "amount": p.amount, "currency": p.currency, "payment_date": p.payment_date,
                "reference_number": p.reference_number, "actual_fx_rate": p.actual_fx_rate,
                "bank_charges": p.bank_charges, "notes": p.notes,
            }
            for p in payments
        ],
        "updated_at": inv.updated_at,
    }


@router.get("/summary")
def finance_summary(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    invoices = db.query(ReceivableInvoice).filter(ReceivableInvoice.organisation_id == ctx.organisation.id).all()
    by_currency: Dict[str, Dict[str, float]] = {}
    overdue_count = 0
    partial_count = 0
    paid_count = 0
    for inv in invoices:
        _sync_invoice_status(inv)
        cur = inv.currency.upper()
        bucket = by_currency.setdefault(cur, {"invoiced": 0.0, "received": 0.0, "outstanding": 0.0, "overdue": 0.0})
        outstanding = max(0.0, round(inv.total_amount - inv.amount_received, 2))
        bucket["invoiced"] = round(bucket["invoiced"] + inv.total_amount, 2)
        bucket["received"] = round(bucket["received"] + inv.amount_received, 2)
        bucket["outstanding"] = round(bucket["outstanding"] + outstanding, 2)
        if inv.status == "overdue":
            overdue_count += 1
            bucket["overdue"] = round(bucket["overdue"] + outstanding, 2)
        elif inv.status == "partially_paid":
            partial_count += 1
        elif inv.status in {"paid", "reconciled"}:
            paid_count += 1

    db.commit()
    return {
        "total_invoices": len(invoices),
        "overdue_invoices": overdue_count,
        "partially_paid_invoices": partial_count,
        "settled_invoices": paid_count,
        "currency_exposure": [
            {"currency": c, **vals} for c, vals in sorted(by_currency.items())
        ],
        "fx_adapter_status": "configured" if settings.EXCHANGE_RATE_API_URL else "manual_or_recorded_rates",
    }


@router.get("/receivables")
def list_receivables(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(ReceivableInvoice).filter(ReceivableInvoice.organisation_id == ctx.organisation.id).order_by(ReceivableInvoice.due_date.asc()).all()
    res = [_serialize_receivable(db, r) for r in rows]
    db.commit()
    return res


@router.post("/receivables", status_code=status.HTTP_201_CREATED)
def create_receivable(
    payload: ReceivableCreate,
    ctx: OrgContext = Depends(require_permission("finance:write")),
    db: Session = Depends(get_db),
):
    if payload.transaction_id:
        tx = db.query(Transaction).filter(Transaction.id == payload.transaction_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None)).first()
        if not tx:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Linked transaction not found.")
    if payload.counterparty_id:
        cp = db.query(Counterparty).filter(Counterparty.id == payload.counterparty_id, Counterparty.organisation_id == ctx.organisation.id).first()
        if not cp:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Linked counterparty not found.")
    if payload.shipment_id:
        sh = db.query(Shipment).filter(Shipment.id == payload.shipment_id, Shipment.organisation_id == ctx.organisation.id).first()
        if not sh:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Linked shipment not found.")

    inv = ReceivableInvoice(
        organisation_id=ctx.organisation.id,
        transaction_id=payload.transaction_id,
        shipment_id=payload.shipment_id,
        counterparty_id=payload.counterparty_id,
        invoice_number=payload.invoice_number.strip(),
        buyer_name=payload.buyer_name.strip(),
        currency=payload.currency.upper(),
        total_amount=payload.total_amount,
        amount_received=0.0,
        invoice_date=payload.invoice_date,
        due_date=payload.due_date,
        payment_terms=payload.payment_terms,
        invoice_fx_rate=payload.invoice_fx_rate,
        invoice_fx_source=payload.invoice_fx_source,
        ad_bank_name=payload.ad_bank_name,
        notes=payload.notes,
    )
    _sync_invoice_status(inv)
    db.add(inv)
    db.flush()
    if inv.status == "overdue":
        db.add(OperationalTask(
            organisation_id=ctx.organisation.id,
            title=f"Follow up overdue invoice {inv.invoice_number} ({inv.currency} {inv.total_amount:,.2f})",
            description=f"Buyer {inv.buyer_name} invoice passed due date {inv.due_date}. Prepare payment reminder.",
            category="payment_recovery",
            priority="HIGH",
            linked_entity_type="receivable",
            linked_entity_id=inv.id,
            due_date=inv.due_date,
            created_by=ctx.user.id,
        ))
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="receivable.created", resource_type="receivable", resource_id=inv.id)
    db.commit()
    db.refresh(inv)
    return _serialize_receivable(db, inv)


@router.post("/receivables/{receivable_id}/payments", status_code=status.HTTP_201_CREATED)
def record_payment(
    receivable_id: str,
    payload: PaymentCreate,
    ctx: OrgContext = Depends(require_permission("finance:write")),
    db: Session = Depends(get_db),
):
    inv = db.query(ReceivableInvoice).filter(ReceivableInvoice.id == receivable_id, ReceivableInvoice.organisation_id == ctx.organisation.id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receivable invoice not found.")
    pay_cur = (payload.currency or inv.currency).upper()
    if pay_cur != inv.currency.upper():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Payment currency ({pay_cur}) must match invoice currency ({inv.currency}).")
    outstanding = max(0.0, round(inv.total_amount - inv.amount_received, 2))
    if payload.amount > outstanding + 0.01:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Payment amount exceeds remaining outstanding balance ({inv.currency} {outstanding:,.2f}).")

    rec = PaymentRecord(
        organisation_id=ctx.organisation.id,
        receivable_id=inv.id,
        amount=payload.amount,
        currency=pay_cur,
        payment_date=payload.payment_date or datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        reference_number=payload.reference_number,
        actual_fx_rate=payload.actual_fx_rate,
        bank_charges=payload.bank_charges,
        confirmed_by_user_id=ctx.user.id,
        notes=payload.notes,
    )
    db.add(rec)
    inv.amount_received = round(inv.amount_received + payload.amount, 2)
    _sync_invoice_status(inv)
    if inv.status in {"paid", "reconciled"}:
        tasks = db.query(OperationalTask).filter(
            OperationalTask.organisation_id == ctx.organisation.id,
            OperationalTask.linked_entity_type == "receivable",
            OperationalTask.linked_entity_id == inv.id,
            OperationalTask.status != "resolved",
        ).all()
        for t in tasks:
            t.status = "resolved"
            t.resolution_notes = f"Full invoice proceeds confirmed received ({inv.currency} {inv.amount_received:,.2f})."
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="payment.recorded", resource_type="receivable", resource_id=inv.id, details={"amount": payload.amount, "reference": payload.reference_number})
    db.commit()
    db.refresh(inv)
    return _serialize_receivable(db, inv)


@router.patch("/receivables/{receivable_id}/ebrc")
def update_ebrc_tracking(
    receivable_id: str,
    payload: EBRCUpdate,
    ctx: OrgContext = Depends(require_permission("finance:write")),
    db: Session = Depends(get_db),
):
    inv = db.query(ReceivableInvoice).filter(ReceivableInvoice.id == receivable_id, ReceivableInvoice.organisation_id == ctx.organisation.id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receivable invoice not found.")
    inv.ebrc_status = payload.ebrc_status
    if payload.ad_bank_name is not None:
        inv.ad_bank_name = payload.ad_bank_name
    if payload.firc_or_brc_ref is not None:
        inv.firc_or_brc_ref = payload.firc_or_brc_ref
    if payload.notes is not None:
        inv.notes = payload.notes
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="ebrc.updated", resource_type="receivable", resource_id=inv.id, details={"ebrc_status": inv.ebrc_status})
    db.commit()
    db.refresh(inv)
    return _serialize_receivable(db, inv)


@router.post("/receivables/{receivable_id}/recovery-draft", status_code=status.HTTP_201_CREATED)
def prepare_payment_recovery_draft(
    receivable_id: str,
    payload: RecoveryDraftRequest,
    ctx: OrgContext = Depends(require_permission("finance:write")),
    db: Session = Depends(get_db),
):
    inv = db.query(ReceivableInvoice).filter(ReceivableInvoice.id == receivable_id, ReceivableInvoice.organisation_id == ctx.organisation.id).first()
    if not inv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Receivable invoice not found.")
    outstanding = max(0.0, round(inv.total_amount - inv.amount_received, 2))
    overdue_days = _compute_overdue_days(inv)

    subject = payload.subject or f"Payment Reminder: Invoice {inv.invoice_number} — Balance {inv.currency} {outstanding:,.2f}"
    body = (
        f"Dear {inv.buyer_name} Finance Team,\n\n"
        f"This is a polite payment follow-up regarding Commercial Invoice {inv.invoice_number} dated {inv.invoice_date}.\n"
        f"- Total Invoice Value: {inv.currency} {inv.total_amount:,.2f}\n"
        f"- Amount Received to Date: {inv.currency} {inv.amount_received:,.2f}\n"
        f"- Outstanding Balance: {inv.currency} {outstanding:,.2f}\n"
        f"- Due Date: {inv.due_date}" + (f" ({overdue_days} days overdue)" if overdue_days > 0 else "") + "\n\n"
        + (f"Note: {payload.custom_note}\n\n" if payload.custom_note else "")
        + f"Kindly share the SWIFT / remittance copy at your earliest convenience so we may complete AD Bank eBRC reconciliation.\n\n"
        f"Regards,\n{ctx.organisation.name}"
    )

    approval = ApprovalRequest(
        organisation_id=ctx.organisation.id,
        action_type="send_payment_reminder",
        title=f"Approve Payment Reminder for {inv.invoice_number}",
        target_entity_type="receivable",
        target_entity_id=inv.id,
        recipient=payload.recipient_email,
        draft_subject=subject,
        draft_body=body,
        payload={"outstanding_amount": outstanding, "currency": inv.currency, "overdue_days": overdue_days},
        status="pending",
        requested_by=ctx.user.id,
    )
    db.add(approval)
    db.flush()
    db.add(OperationalTask(
        organisation_id=ctx.organisation.id,
        title=f"Approve & Send Recovery Follow-up: {inv.invoice_number}",
        description=f"Outstanding {inv.currency} {outstanding:,.2f} to {payload.recipient_email}. Approval required before external delivery.",
        category="payment_recovery",
        priority="HIGH" if overdue_days > 0 else "MEDIUM",
        status="awaiting_approval",
        linked_entity_type="receivable",
        linked_entity_id=inv.id,
        due_date=inv.due_date,
        created_by=ctx.user.id,
    ))
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="recovery_draft.created", resource_type="approval_request", resource_id=approval.id)
    db.commit()
    return {
        "approval_request_id": approval.id, "status": approval.status,
        "recipient": approval.recipient, "subject": approval.draft_subject, "draft_body": approval.draft_body,
    }


@router.get("/fx-rates")
def list_fx_rates(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(CurrencyRateRecord).filter(CurrencyRateRecord.organisation_id == ctx.organisation.id).order_by(CurrencyRateRecord.created_at.desc()).all()
    return [
        {
            "id": r.id, "base_currency": r.base_currency, "quote_currency": r.quote_currency,
            "rate": r.rate, "rate_source": r.rate_source, "as_of_date": r.as_of_date,
            "is_indicative": r.is_indicative,
        }
        for r in rows
    ]


@router.post("/fx-rates", status_code=status.HTTP_201_CREATED)
def add_fx_rate(payload: FXRateCreate, ctx: OrgContext = Depends(require_permission("finance:write")), db: Session = Depends(get_db)):
    rec = CurrencyRateRecord(
        organisation_id=ctx.organisation.id,
        base_currency=payload.base_currency.upper(),
        quote_currency=payload.quote_currency.upper(),
        rate=payload.rate,
        rate_source=payload.rate_source,
        as_of_date=payload.as_of_date or datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        is_indicative=payload.is_indicative,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {"id": rec.id, "base_currency": rec.base_currency, "quote_currency": rec.quote_currency, "rate": rec.rate, "rate_source": rec.rate_source}


@router.post("/costs", status_code=status.HTTP_201_CREATED)
def add_transaction_cost(payload: CostCreate, ctx: OrgContext = Depends(require_permission("finance:write")), db: Session = Depends(get_db)):
    if payload.cost_category not in ALLOWED_COST_CATEGORIES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported cost category.")
    tx = db.query(Transaction).filter(Transaction.id == payload.transaction_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None)).first()
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")

    c = TransactionCost(
        organisation_id=ctx.organisation.id,
        transaction_id=tx.id,
        shipment_id=payload.shipment_id,
        cost_category=payload.cost_category,
        description=payload.description,
        amount=payload.amount,
        currency=payload.currency.upper(),
        fx_rate_to_inr=payload.fx_rate_to_inr,
        fx_source=payload.fx_source,
        quantity_basis=payload.quantity_basis,
        is_actual=payload.is_actual,
        created_by=ctx.user.id,
    )
    db.add(c)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="cost.recorded", resource_type="transaction", resource_id=tx.id, details={"category": c.cost_category, "amount": c.amount})
    db.commit()
    db.refresh(c)
    return {"id": c.id, "cost_category": c.cost_category, "inr_equivalent": round(c.amount * c.fx_rate_to_inr, 2)}


@router.get("/profitability/{tx_id}")
def get_transaction_profitability(
    tx_id: str,
    revenue_fx_rate: Optional[float] = Query(default=None, gt=0),
    units: Optional[float] = Query(default=None, gt=0),
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    tx = db.query(Transaction).filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None)).first()
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")

    costs = db.query(TransactionCost).filter(TransactionCost.transaction_id == tx.id, TransactionCost.organisation_id == ctx.organisation.id).all()
    receivables = db.query(ReceivableInvoice).filter(ReceivableInvoice.transaction_id == tx.id, ReceivableInvoice.organisation_id == ctx.organisation.id).all()

    total_cost_inr = 0.0
    category_breakdown: Dict[str, float] = {}
    cost_lines = []
    for c in costs:
        inr_amt = round(c.amount * c.fx_rate_to_inr, 2)
        total_cost_inr = round(total_cost_inr + inr_amt, 2)
        category_breakdown[c.cost_category] = round(category_breakdown.get(c.cost_category, 0.0) + inr_amt, 2)
        cost_lines.append({
            "id": c.id, "cost_category": c.cost_category, "description": c.description,
            "amount": c.amount, "currency": c.currency, "fx_rate_to_inr": c.fx_rate_to_inr,
            "fx_source": c.fx_source, "inr_equivalent": inr_amt, "is_actual": c.is_actual,
        })

    # Determine explicit FX rate to INR for revenue
    fx_used: Optional[float] = revenue_fx_rate
    fx_source_note = "User query override rate" if revenue_fx_rate else None
    if fx_used is None and tx.currency.upper() == "INR":
        fx_used = 1.0
        fx_source_note = "Direct INR"
    elif fx_used is None:
        latest_rate = (
            db.query(CurrencyRateRecord)
            .filter(CurrencyRateRecord.organisation_id == ctx.organisation.id, CurrencyRateRecord.base_currency == tx.currency.upper(), CurrencyRateRecord.quote_currency == "INR")
            .order_by(CurrencyRateRecord.created_at.desc())
            .first()
        )
        if latest_rate:
            fx_used = latest_rate.rate
            fx_source_note = f"{latest_rate.rate_source} ({latest_rate.as_of_date})"
        elif receivables and receivables[0].invoice_fx_rate:
            fx_used = receivables[0].invoice_fx_rate
            fx_source_note = receivables[0].invoice_fx_source or "Linked invoice recorded FX rate"

    expected_rev_orig = sum(r.total_amount for r in receivables) if receivables else (tx.declared_value or 0.0)
    actual_received_orig = sum(r.amount_received for r in receivables) if receivables else 0.0

    expected_rev_inr = round(expected_rev_orig * fx_used, 2) if fx_used is not None else None
    actual_rev_inr = round(actual_received_orig * fx_used, 2) if fx_used is not None else None
    expected_profit_inr = round(expected_rev_inr - total_cost_inr, 2) if expected_rev_inr is not None else None
    actual_profit_inr = round(actual_rev_inr - total_cost_inr, 2) if actual_rev_inr is not None and receivables else None
    gross_margin_pct = round((expected_profit_inr / expected_rev_inr) * 100.0, 2) if (expected_profit_inr is not None and expected_rev_inr and expected_rev_inr > 0) else None

    qty_basis = units or next((c.quantity_basis for c in costs if c.quantity_basis), None)
    unit_cost_inr = round(total_cost_inr / qty_basis, 2) if (qty_basis and qty_basis > 0) else None

    insights = []
    if fx_used is None and tx.currency.upper() != "INR":
        insights.append(f"No exchange rate to INR recorded for {tx.currency}. Record an FX rate or pass revenue_fx_rate to compute INR margin without guessing.")
    if category_breakdown.get("demurrage", 0) > 0:
        insights.append(f"Demurrage charges of INR {category_breakdown['demurrage']:,.2f} eroded margin — inspect shipment clearance timeline.")
    if expected_rev_inr and total_cost_inr > 0:
        logistics_share = ((category_breakdown.get("freight", 0) + category_breakdown.get("inland_transport", 0) + category_breakdown.get("port_handling", 0)) / total_cost_inr) * 100
        if logistics_share >= 35.0:
            insights.append(f"Logistics costs represent {logistics_share:.1f}% of total landed cost; compare forwarder quotes.")
    if gross_margin_pct is not None and gross_margin_pct < 0:
        insights.append(f"Negative projected gross margin ({gross_margin_pct}%) under current recorded costs and FX assumptions.")

    return {
        "transaction_id": tx.id, "reference_code": tx.reference_code, "title": tx.title,
        "currency": tx.currency, "expected_revenue_original": expected_rev_orig,
        "actual_received_original": actual_received_orig,
        "fx_rate_to_inr": fx_used, "fx_source": fx_source_note,
        "total_cost_inr": total_cost_inr, "unit_cost_inr": unit_cost_inr,
        "expected_revenue_inr": expected_rev_inr, "actual_revenue_inr": actual_rev_inr,
        "expected_profit_inr": expected_profit_inr, "actual_profit_inr": actual_profit_inr,
        "gross_margin_pct": gross_margin_pct,
        "category_breakdown_inr": category_breakdown,
        "cost_lines": cost_lines,
        "insights": insights,
    }
