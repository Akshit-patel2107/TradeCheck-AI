import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.models import DiscrepancyFinding, Document, OrganisationMember, Transaction
from app.schemas.all_schemas import TransactionCreate, TransactionUpdate

router = APIRouter(prefix="/transactions", tags=["Transactions"])


def _serialize_tx(db: Session, tx: Transaction) -> dict:
    doc_count = db.query(Document).filter(Document.transaction_id == tx.id, Document.deleted_at.is_(None)).count()
    open_disc = db.query(DiscrepancyFinding).filter(DiscrepancyFinding.transaction_id == tx.id).count()
    return {
        "id": tx.id,
        "organisation_id": tx.organisation_id,
        "reference_code": tx.reference_code,
        "title": tx.title,
        "trade_direction": tx.trade_direction,
        "buyer_name": tx.buyer_name,
        "seller_name": tx.seller_name,
        "origin_country": tx.origin_country,
        "destination_country": tx.destination_country,
        "currency": tx.currency,
        "declared_value": tx.declared_value,
        "incoterms": tx.incoterms,
        "port_of_loading": tx.port_of_loading,
        "port_of_discharge": tx.port_of_discharge,
        "shipment_mode": tx.shipment_mode,
        "status": tx.status,
        "verification_status": tx.verification_status,
        "risk_level": tx.risk_level,
        "assigned_to": tx.assigned_to,
        "is_demo": tx.is_demo,
        "is_archived": tx.is_archived,
        "archived_at": tx.archived_at,
        "document_count": doc_count,
        "open_discrepancies": open_disc,
        "created_at": tx.created_at,
        "updated_at": tx.updated_at,
    }


@router.get("")
def list_transactions(
    search: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    include_archived: bool = Query(default=False),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    sort_by: str = Query(default="updated_at"),
    sort_dir: str = Query(default="desc"),
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    q = db.query(Transaction).filter(
        Transaction.organisation_id == ctx.organisation.id,
        Transaction.deleted_at.is_(None),
    )
    if not include_archived:
        q = q.filter(Transaction.is_archived.is_(False))
    if search:
        like = f"%{search.strip()}%"
        q = q.filter(
            or_(
                Transaction.reference_code.ilike(like),
                Transaction.title.ilike(like),
                Transaction.buyer_name.ilike(like),
                Transaction.seller_name.ilike(like),
                Transaction.destination_country.ilike(like),
            )
        )
    if status_filter:
        q = q.filter(Transaction.verification_status == status_filter)
    if date_from:
        try:
            dt = datetime.fromisoformat(date_from)
            q = q.filter(Transaction.created_at >= dt)
        except ValueError:
            pass
    if date_to:
        try:
            dt = datetime.fromisoformat(date_to)
            q = q.filter(Transaction.created_at <= dt)
        except ValueError:
            pass

    ALLOWED_SORT_COLUMNS = {
        "updated_at": Transaction.updated_at,
        "created_at": Transaction.created_at,
        "reference_code": Transaction.reference_code,
        "title": Transaction.title,
        "declared_value": Transaction.declared_value,
        "verification_status": Transaction.verification_status,
        "risk_level": Transaction.risk_level,
    }
    col = ALLOWED_SORT_COLUMNS.get(sort_by, Transaction.updated_at)
    q = q.order_by(col.asc() if sort_dir == "asc" else col.desc())
    rows = q.all()
    return [_serialize_tx(db, tx) for tx in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_transaction(
    payload: TransactionCreate,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    ref = payload.reference_code or f"TC-{datetime.now(timezone.utc).strftime('%Y%m')}-{uuid.uuid4().hex[:5].upper()}"
    tx = Transaction(
        organisation_id=ctx.organisation.id,
        reference_code=ref,
        title=payload.title.strip(),
        trade_direction=payload.trade_direction,
        buyer_name=payload.buyer_name.strip(),
        seller_name=payload.seller_name.strip(),
        origin_country=payload.origin_country.strip(),
        destination_country=payload.destination_country.strip(),
        currency=payload.currency.upper(),
        declared_value=payload.declared_value,
        incoterms=payload.incoterms,
        port_of_loading=payload.port_of_loading,
        port_of_discharge=payload.port_of_discharge,
        shipment_mode=payload.shipment_mode,
        assigned_to=ctx.user.id,
        created_by=ctx.user.id,
    )
    db.add(tx)
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="transaction.created",
        resource_type="transaction",
        resource_id=tx.id,
        details={"reference_code": ref},
    )
    db.commit()
    db.refresh(tx)
    return _serialize_tx(db, tx)


@router.get("/{tx_id}")
def get_transaction(
    tx_id: str,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .first()
    )
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    return _serialize_tx(db, tx)


@router.patch("/{tx_id}")
def update_transaction(
    tx_id: str,
    payload: TransactionUpdate,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .first()
    )
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    updates = payload.model_dump(exclude_none=True)
    if "assigned_to" in updates:
        is_member = (
            db.query(OrganisationMember)
            .filter(
                OrganisationMember.organisation_id == ctx.organisation.id,
                OrganisationMember.user_id == updates["assigned_to"],
                OrganisationMember.status == "active",
            )
            .first()
        )
        if not is_member:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Assignee is not an active member of this organisation.")
    for k, v in updates.items():
        setattr(tx, k, v)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="transaction.updated", resource_type="transaction", resource_id=tx.id)
    db.commit()
    db.refresh(tx)
    return _serialize_tx(db, tx)


@router.post("/{tx_id}/archive")
def archive_transaction(
    tx_id: str,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .first()
    )
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    tx.is_archived = True
    tx.archived_at = datetime.now(timezone.utc)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="transaction.archived", resource_type="transaction", resource_id=tx.id)
    db.commit()
    db.refresh(tx)
    return _serialize_tx(db, tx)


@router.post("/{tx_id}/reopen")
def reopen_transaction(
    tx_id: str,
    ctx: OrgContext = Depends(require_permission("transaction:write")),
    db: Session = Depends(get_db),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .first()
    )
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    tx.is_archived = False
    tx.archived_at = None
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="transaction.reopened", resource_type="transaction", resource_id=tx.id)
    db.commit()
    db.refresh(tx)
    return _serialize_tx(db, tx)


@router.delete("/{tx_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(
    tx_id: str,
    ctx: OrgContext = Depends(require_permission("transaction:delete")),
    db: Session = Depends(get_db),
):
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None))
        .first()
    )
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    tx.deleted_at = datetime.now(timezone.utc)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="transaction.deleted", resource_type="transaction", resource_id=tx.id)
    db.commit()
