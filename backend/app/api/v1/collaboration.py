from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log
from app.models import Comment, DiscrepancyFinding, Notification, Transaction, User
from app.schemas.all_schemas import CommentCreate

router = APIRouter(tags=["Collaboration & Notifications"])


@router.get("/transactions/{tx_id}/comments")
def list_comments(tx_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    tx = db.query(Transaction).filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None)).first()
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    rows = (
        db.query(Comment, User)
        .join(User, User.id == Comment.author_id)
        .filter(Comment.transaction_id == tx.id, Comment.organisation_id == ctx.organisation.id)
        .order_by(Comment.created_at.asc())
        .all()
    )
    return [
        {
            "id": c.id,
            "author_id": c.author_id,
            "author_name": u.full_name,
            "comment_type": c.comment_type,
            "finding_id": c.finding_id,
            "body": c.body,
            "created_at": c.created_at,
        }
        for c, u in rows
    ]


@router.post("/transactions/{tx_id}/comments", status_code=status.HTTP_201_CREATED)
def add_comment(
    tx_id: str,
    payload: CommentCreate,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    tx = db.query(Transaction).filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None)).first()
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    if payload.finding_id is not None:
        finding = (
            db.query(DiscrepancyFinding)
            .filter(
                DiscrepancyFinding.id == payload.finding_id,
                DiscrepancyFinding.transaction_id == tx.id,
                DiscrepancyFinding.organisation_id == ctx.organisation.id,
            )
            .first()
        )
        if not finding:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Referenced finding does not belong to this transaction.")
    c = Comment(
        organisation_id=ctx.organisation.id,
        transaction_id=tx.id,
        finding_id=payload.finding_id,
        author_id=ctx.user.id,
        comment_type=payload.comment_type,
        body=payload.body.strip(),
    )
    db.add(c)
    if tx.assigned_to and tx.assigned_to != ctx.user.id:
        db.add(Notification(
            organisation_id=ctx.organisation.id,
            user_id=tx.assigned_to,
            title=f"New {payload.comment_type} on {tx.reference_code}",
            message=payload.body.strip()[:160],
            link=f"/app/transactions/{tx.id}",
        ))
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="comment.added", resource_type="transaction", resource_id=tx.id)
    db.commit()
    db.refresh(c)
    return {"id": c.id, "author_name": ctx.user.full_name, "comment_type": c.comment_type, "body": c.body, "created_at": c.created_at}


@router.get("/notifications")
def list_notifications(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    rows = (
        db.query(Notification)
        .filter(Notification.organisation_id == ctx.organisation.id, Notification.user_id == ctx.user.id)
        .order_by(Notification.created_at.desc())
        .limit(25)
        .all()
    )
    return [
        {
            "id": n.id,
            "title": n.title,
            "message": n.message,
            "link": n.link,
            "is_read": n.is_read,
            "created_at": n.created_at,
        }
        for n in rows
    ]


@router.patch("/notifications/{notif_id}/read")
def mark_notification_read(notif_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == ctx.user.id, Notification.organisation_id == ctx.organisation.id).first()
    if not n:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    n.is_read = True
    db.commit()
    return {"id": n.id, "is_read": True}
