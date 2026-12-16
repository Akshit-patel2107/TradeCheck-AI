from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.models import (
    Counterparty,
    Document,
    OperationalTask,
    RiskAlert,
    Shipment,
    ShipmentMilestone,
    Transaction,
)

router = APIRouter(prefix="/shipments", tags=["Shipment & Logistics Intelligence"])
settings = get_settings()


class ShipmentCreate(BaseModel):
    transaction_id: Optional[str] = None
    counterparty_id: Optional[str] = None
    shipment_reference: Optional[str] = None
    mode: str = Field(default="sea", pattern="^(sea|air|road)$")
    origin: str = Field(min_length=2, max_length=160)
    destination: str = Field(min_length=2, max_length=160)
    port_of_loading: Optional[str] = None
    port_of_discharge: Optional[str] = None
    carrier: Optional[str] = None
    container_number: Optional[str] = None
    bl_or_awb_number: Optional[str] = None
    booking_reference: Optional[str] = None
    shipment_date: Optional[str] = None
    estimated_arrival: Optional[str] = None
    demurrage_daily_rate: Optional[float] = Field(default=None, ge=0)
    free_days: Optional[int] = Field(default=None, ge=0)


class ShipmentUpdate(BaseModel):
    carrier: Optional[str] = None
    container_number: Optional[str] = None
    bl_or_awb_number: Optional[str] = None
    estimated_arrival: Optional[str] = None
    actual_arrival: Optional[str] = None
    status: Optional[str] = None
    demurrage_daily_rate: Optional[float] = Field(default=None, ge=0)
    free_days: Optional[int] = Field(default=None, ge=0)


class MilestoneCreate(BaseModel):
    stage_key: str = Field(min_length=2, max_length=40)
    title: str = Field(min_length=2, max_length=255)
    location: Optional[str] = None
    event_timestamp: Optional[str] = None
    notes: Optional[str] = None


def _parse_iso_date(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    for fmt in ("%Y-%m-%d", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            return datetime.strptime(val[:19], fmt)
        except ValueError:
            continue
    return None


def _serialize_shipment(db: Session, s: Shipment) -> Dict[str, Any]:
    milestones = (
        db.query(ShipmentMilestone)
        .filter(ShipmentMilestone.shipment_id == s.id)
        .order_by(ShipmentMilestone.created_at.asc())
        .all()
    )
    doc_count = (
        db.query(Document)
        .filter(Document.transaction_id == s.transaction_id, Document.deleted_at.is_(None))
        .count()
        if s.transaction_id
        else 0
    )

    demurrage_estimate = None
    demurrage_assumption = None
    eta_dt = _parse_iso_date(s.estimated_arrival)
    arr_dt = _parse_iso_date(s.actual_arrival)
    now_dt = datetime.now(timezone.utc).replace(tzinfo=None)
    if s.demurrage_daily_rate is not None and s.free_days is not None and (arr_dt or (eta_dt and eta_dt < now_dt)):
        ref_dt = arr_dt or eta_dt
        elapsed_days = max(0, (now_dt - ref_dt).days)
        chargeable_days = max(0, elapsed_days - s.free_days)
        demurrage_estimate = round(chargeable_days * s.demurrage_daily_rate, 2)
        demurrage_assumption = (
            f"Estimated using {elapsed_days} days since arrival/ETA minus {s.free_days} user-recorded free days "
            f"× {s.demurrage_daily_rate}/day."
        )

    return {
        "id": s.id, "shipment_reference": s.shipment_reference, "transaction_id": s.transaction_id,
        "counterparty_id": s.counterparty_id, "mode": s.mode, "origin": s.origin, "destination": s.destination,
        "port_of_loading": s.port_of_loading, "port_of_discharge": s.port_of_discharge,
        "carrier": s.carrier, "container_number": s.container_number, "bl_or_awb_number": s.bl_or_awb_number,
        "booking_reference": s.booking_reference, "shipment_date": s.shipment_date,
        "estimated_arrival": s.estimated_arrival, "actual_arrival": s.actual_arrival,
        "status": s.status, "tracking_source": s.tracking_source,
        "demurrage_daily_rate": s.demurrage_daily_rate, "free_days": s.free_days,
        "demurrage_estimate": demurrage_estimate, "demurrage_assumption": demurrage_assumption,
        "linked_documents_count": doc_count,
        "milestones": [
            {
                "id": m.id, "stage_key": m.stage_key, "title": m.title, "location": m.location,
                "event_timestamp": m.event_timestamp, "source": m.source, "notes": m.notes,
            }
            for m in milestones
        ],
        "updated_at": s.updated_at,
    }


@router.get("")
def list_shipments(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = db.query(Shipment).filter(Shipment.organisation_id == ctx.organisation.id).order_by(Shipment.updated_at.desc()).all()
    return [_serialize_shipment(db, s) for s in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_shipment(
    payload: ShipmentCreate,
    ctx: OrgContext = Depends(require_permission("logistics:write")),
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

    ref = payload.shipment_reference or f"SHP-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{ctx.organisation.id[:4].upper()}"
    s = Shipment(
        organisation_id=ctx.organisation.id,
        transaction_id=payload.transaction_id,
        counterparty_id=payload.counterparty_id,
        shipment_reference=ref,
        mode=payload.mode,
        origin=payload.origin.strip(),
        destination=payload.destination.strip(),
        port_of_loading=payload.port_of_loading,
        port_of_discharge=payload.port_of_discharge,
        carrier=payload.carrier,
        container_number=payload.container_number,
        bl_or_awb_number=payload.bl_or_awb_number,
        booking_reference=payload.booking_reference,
        shipment_date=payload.shipment_date,
        estimated_arrival=payload.estimated_arrival,
        demurrage_daily_rate=payload.demurrage_daily_rate,
        free_days=payload.free_days,
        owner_user_id=ctx.user.id,
        tracking_source="manual",
    )
    db.add(s)
    db.flush()
    db.add(ShipmentMilestone(
        organisation_id=ctx.organisation.id,
        shipment_id=s.id,
        stage_key="booking_created",
        title="Shipment Created in Workspace",
        location=payload.port_of_loading or payload.origin,
        event_timestamp=datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M"),
        source="manual_entry",
        created_by=ctx.user.id,
    ))
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="shipment.created", resource_type="shipment", resource_id=s.id, details={"reference": ref})
    db.commit()
    db.refresh(s)
    return _serialize_shipment(db, s)


@router.patch("/{shipment_id}")
def update_shipment(
    shipment_id: str,
    payload: ShipmentUpdate,
    ctx: OrgContext = Depends(require_permission("logistics:write")),
    db: Session = Depends(get_db),
):
    s = db.query(Shipment).filter(Shipment.id == shipment_id, Shipment.organisation_id == ctx.organisation.id).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment not found.")

    prev_eta = s.estimated_arrival
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(s, k, v)

    # Detect delay condition and automatically create problem-resolution task + risk alert
    if s.status == "delayed" or (payload.estimated_arrival and prev_eta and payload.estimated_arrival > prev_eta):
        if s.status != "delivered":
            s.status = "delayed"
        db.add(OperationalTask(
            organisation_id=ctx.organisation.id,
            title=f"Mitigate Delay on Shipment {s.shipment_reference}",
            description=f"ETA updated from {prev_eta or 'unset'} to {s.estimated_arrival or 'delayed'}. Notify buyer and check LC latest shipment/delivery exposure.",
            category="shipment_delay",
            priority="HIGH",
            linked_entity_type="shipment",
            linked_entity_id=s.id,
            assigned_to=s.owner_user_id or ctx.user.id,
            created_by=ctx.user.id,
        ))
        db.add(RiskAlert(
            organisation_id=ctx.organisation.id,
            risk_category="shipment_delay",
            severity="HIGH",
            claim_type="confirmed_fact",
            title=f"Shipment Delay Recorded: {s.shipment_reference}",
            description=f"Arrival schedule shifted ({prev_eta or 'N/A'} -> {s.estimated_arrival or s.status}).",
            evidence=f"Carrier: {s.carrier or 'Not set'}, Container/BL: {s.container_number or s.bl_or_awb_number or 'N/A'}",
            source_reference="Manual Shipment Timeline Update",
            methodology_note="Triggered deterministically when shipment ETA moves later than previous ETA or status is marked delayed.",
            recommended_action="Inform consignee, review LC expiry / port demurrage exposure, and attach revised carrier schedule.",
            linked_entity_type="shipment",
            linked_entity_id=s.id,
            owner_user_id=ctx.user.id,
        ))

    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="shipment.updated", resource_type="shipment", resource_id=s.id)
    db.commit()
    db.refresh(s)
    return _serialize_shipment(db, s)


@router.post("/{shipment_id}/milestones", status_code=status.HTTP_201_CREATED)
def add_shipment_milestone(
    shipment_id: str,
    payload: MilestoneCreate,
    ctx: OrgContext = Depends(require_permission("logistics:write")),
    db: Session = Depends(get_db),
):
    s = db.query(Shipment).filter(Shipment.id == shipment_id, Shipment.organisation_id == ctx.organisation.id).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment not found.")
    ts = payload.event_timestamp or datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M")
    m = ShipmentMilestone(
        organisation_id=ctx.organisation.id,
        shipment_id=s.id,
        stage_key=payload.stage_key,
        title=payload.title,
        location=payload.location,
        event_timestamp=ts,
        source="manual_entry",
        notes=payload.notes,
        created_by=ctx.user.id,
    )
    if payload.stage_key in {"cargo_received", "in_transit", "transshipment", "arrival", "final_delivery"}:
        status_map = {
            "cargo_received": "cargo_received",
            "in_transit": "in_transit",
            "transshipment": "transshipment",
            "arrival": "arrived",
            "final_delivery": "delivered",
        }
        s.status = status_map[payload.stage_key]
    db.add(m)
    db.commit()
    return _serialize_shipment(db, s)


@router.post("/{shipment_id}/sync-tracking")
def sync_carrier_tracking(
    shipment_id: str,
    ctx: OrgContext = Depends(require_permission("logistics:write")),
    db: Session = Depends(get_db),
):
    s = db.query(Shipment).filter(Shipment.id == shipment_id, Shipment.organisation_id == ctx.organisation.id).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shipment not found.")
    if not settings.CARRIER_TRACKING_API_URL or not settings.CARRIER_TRACKING_API_KEY:
        return {
            "status": "awaiting_api_credentials",
            "live_tracking_connected": False,
            "message": (
                "No live carrier or container tracking API (CARRIER_TRACKING_API_URL / CARRIER_TRACKING_API_KEY) is configured. "
                "TradeCheck does not simulate container events; use manual milestone entries or configure a live carrier webhook/API."
            ),
        }
    return {"status": "adapter_configured_unverified", "live_tracking_connected": False}
