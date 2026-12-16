from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log
from app.models import Transaction
from app.schemas.all_schemas import CopilotQueryRequest
from app.services.copilot import query_transaction_copilot

router = APIRouter(tags=["TradeCheck AI Copilot"])


@router.post("/transactions/{tx_id}/copilot")
def ask_copilot(
    tx_id: str,
    payload: CopilotQueryRequest,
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

    result = query_transaction_copilot(db, tx, payload.question, preferred_language=payload.preferred_language)
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="copilot.queried",
        resource_type="transaction",
        resource_id=tx.id,
        details={"question": payload.question[:120], "provider": result["provider_used"]},
    )
    db.commit()
    return result
