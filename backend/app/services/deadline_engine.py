from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.models import Document, ExtractedField, LCRecord, ShipmentDeadline, Transaction


def _parse_date(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%d %b %Y", "%d %B %Y"):
        try:
            return datetime.strptime(val.strip()[:20], fmt)
        except ValueError:
            continue
    return None


def compute_deadline_status(due_date_str: str, current_status: str, reminder_days: int = 3) -> Dict[str, Any]:
    if current_status == "completed":
        return {"status": "completed", "days_remaining": None}
    dt = _parse_date(due_date_str)
    if not dt:
        return {"status": current_status or "upcoming", "days_remaining": None}
    today = datetime.now(timezone.utc).replace(tzinfo=None, hour=0, minute=0, second=0, microsecond=0)
    days_left = (dt - today).days
    if days_left < 0:
        calc_status = "overdue"
    elif days_left <= max(3, reminder_days):
        calc_status = "due_soon"
    else:
        calc_status = "upcoming"
    return {"status": calc_status, "days_remaining": days_left}


def sync_transaction_deadlines(db: Session, tx: Transaction, user_id: Optional[str] = None) -> List[ShipmentDeadline]:
    """
    Upgrade 4: Intelligent Deadline Management.
    Synchronizes system-derived LC & transport deadlines without overwriting user confirmations
    or inventing ambiguous presentation periods.
    """
    lc_rec = db.query(LCRecord).filter(LCRecord.transaction_id == tx.id).first()
    docs = db.query(Document).filter(Document.transaction_id == tx.id, Document.deleted_at.is_(None)).all()
    bl_doc = next((d for d in docs if d.category in {"Bill of Lading", "Air Waybill"}), None)
    bl_fields = (
        {f.field_key: f for f in db.query(ExtractedField).filter(ExtractedField.document_id == bl_doc.id).all()}
        if bl_doc
        else {}
    )
    bl_ship_raw = None
    if "shipment_date" in bl_fields:
        bl_ship_raw = bl_fields["shipment_date"].corrected_value or bl_fields["shipment_date"].original_value

    existing = db.query(ShipmentDeadline).filter(ShipmentDeadline.transaction_id == tx.id).all()
    by_type = {d.deadline_type: d for d in existing if d.calculated_from_lc}

    def upsert_auto(
        deadline_type: str,
        title: str,
        due_date: Optional[str],
        requires_conf: bool = False,
        conf_note: Optional[str] = None,
        notes: Optional[str] = None,
    ) -> None:
        if not due_date:
            return
        cur = by_type.get(deadline_type)
        if cur:
            if cur.confirmed_at is None:
                cur.due_date = due_date
                cur.requires_confirmation = requires_conf
                cur.confirmation_note = conf_note
                if notes:
                    cur.notes = notes
            st = compute_deadline_status(cur.due_date, cur.status, cur.reminder_days_before)
            if cur.status != "completed":
                cur.status = st["status"]
        else:
            st = compute_deadline_status(due_date, "upcoming", 5)
            dl = ShipmentDeadline(
                organisation_id=tx.organisation_id,
                transaction_id=tx.id,
                deadline_type=deadline_type,
                title=title,
                due_date=due_date,
                calculated_from_lc=True,
                requires_confirmation=requires_conf,
                confirmation_note=conf_note,
                reminder_days_before=5,
                status=st["status"],
                notes=notes,
                is_demo=tx.is_demo,
                created_by=user_id,
            )
            db.add(dl)

    if lc_rec:
        if lc_rec.latest_shipment_date:
            dt = _parse_date(lc_rec.latest_shipment_date)
            iso = dt.strftime("%Y-%m-%d") if dt else lc_rec.latest_shipment_date
            upsert_auto(
                "latest_shipment",
                f"LC Latest Shipment Cutoff ({lc_rec.lc_number or tx.reference_code})",
                iso,
                requires_conf=False,
                notes="On-board transport date must be on or before this date.",
            )
            if dt and "cargo_readiness" not in by_type:
                prep_iso = (dt - timedelta(days=5)).strftime("%Y-%m-%d")
                upsert_auto(
                    "cargo_readiness",
                    "Target Factory Dispatch & Container Stuffing Readiness",
                    prep_iso,
                    requires_conf=True,
                    conf_note="Auto-suggested 5 days prior to LC Latest Shipment Date; confirm against carrier gate-in schedule.",
                )

        if lc_rec.expiry_date:
            dt = _parse_date(lc_rec.expiry_date)
            iso = dt.strftime("%Y-%m-%d") if dt else lc_rec.expiry_date
            upsert_auto(
                "lc_expiry",
                f"LC Credit Expiry Date ({lc_rec.lc_number or tx.reference_code})",
                iso,
                requires_conf=False,
                notes=f"Expiry place: {lc_rec.expiry_place or 'Per SWIFT 31D'}.",
            )

        # Presentation deadline calculation strictly follows LC + shipment rules, flagging ambiguity instead of guessing
        ship_dt = _parse_date(bl_ship_raw)
        pres_days = lc_rec.presentation_period_days
        exp_dt = _parse_date(lc_rec.expiry_date)

        if ship_dt and pres_days:
            raw_pres = ship_dt + timedelta(days=pres_days)
            capped = exp_dt and raw_pres > exp_dt
            final_pres = min(raw_pres, exp_dt) if exp_dt else raw_pres
            upsert_auto(
                "presentation",
                f"Bank Presentation Deadline ({pres_days}d post-shipment)",
                final_pres.strftime("%Y-%m-%d"),
                requires_conf=bool(capped),
                conf_note=(
                    f"Calculated as {ship_dt.strftime('%Y-%m-%d')} + {pres_days} days, capped at LC Expiry {exp_dt.strftime('%Y-%m-%d')}."
                    if capped
                    else None
                ),
                notes=f"Based on B/L shipment date {ship_dt.strftime('%Y-%m-%d')} + {pres_days} days presentation window.",
            )
        elif ship_dt and not pres_days:
            default_pres = min(ship_dt + timedelta(days=21), exp_dt) if exp_dt else (ship_dt + timedelta(days=21))
            upsert_auto(
                "presentation",
                "Bank Presentation Deadline (Provisional 21d UCP 600 Default — Confirm LC Field 48)",
                default_pres.strftime("%Y-%m-%d"),
                requires_conf=True,
                conf_note="LC Field 48 presentation days not extracted. Showing provisional UCP 600 Art. 14(c) 21-day default; verify actual LC wording and confirm.",
            )

    db.flush()
    rows = (
        db.query(ShipmentDeadline)
        .filter(ShipmentDeadline.transaction_id == tx.id)
        .order_by(ShipmentDeadline.due_date.asc())
        .all()
    )
    return rows


def serialize_deadline(d: ShipmentDeadline, tx_ref: str = "") -> Dict[str, Any]:
    st = compute_deadline_status(d.due_date, d.status, d.reminder_days_before)
    return {
        "id": d.id,
        "transaction_id": d.transaction_id,
        "reference_code": tx_ref,
        "deadline_type": d.deadline_type,
        "title": d.title,
        "due_date": d.due_date,
        "calculated_from_lc": d.calculated_from_lc,
        "requires_confirmation": d.requires_confirmation,
        "confirmation_note": d.confirmation_note,
        "confirmed_at": d.confirmed_at,
        "reminder_days_before": d.reminder_days_before,
        "status": st["status"],
        "days_remaining": st["days_remaining"],
        "notes": d.notes,
        "is_demo": d.is_demo,
        "created_at": d.created_at,
    }
