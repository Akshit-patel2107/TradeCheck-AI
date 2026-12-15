import uuid
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import OrgContext, get_org_context, record_audit_log, require_permission
from app.core.security import sign_resource_url, verify_signed_resource
from app.models import Document, DocumentPage, ExtractedField, Subscription, Transaction, UsageRecord
from app.schemas.all_schemas import DocumentCategoryOverride, FieldCorrectionRequest
from app.services.extraction import DOCUMENT_CATEGORIES, run_document_extraction_pipeline
from app.services.storage import (
    compute_sha256,
    delete_private_document,
    read_limited_upload,
    read_private_document,
    save_private_document,
    validate_upload_bytes,
)

router = APIRouter(tags=["Documents"])
settings = get_settings()


def _serialize_doc(doc: Document) -> dict:
    signed_qs = sign_resource_url("document", doc.id, doc.organisation_id)
    return {
        "id": doc.id,
        "transaction_id": doc.transaction_id,
        "organisation_id": doc.organisation_id,
        "filename": doc.filename,
        "mime_type": doc.mime_type,
        "file_size_bytes": doc.file_size_bytes,
        "sha256_hash": doc.sha256_hash,
        "page_count": doc.page_count,
        "category": doc.category,
        "classification_confidence": doc.classification_confidence,
        "classification_overridden": doc.classification_overridden,
        "processing_status": doc.processing_status,
        "processing_error": doc.processing_error,
        "prompt_injection_flagged": doc.prompt_injection_flagged,
        "is_demo": doc.is_demo,
        "signed_preview_url": f"{settings.API_V1_PREFIX}/documents/signed/{doc.id}?{signed_qs}",
        "created_at": doc.created_at,
    }


@router.get("/documents")
def list_org_documents(ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    docs = (
        db.query(Document)
        .filter(Document.organisation_id == ctx.organisation.id, Document.deleted_at.is_(None))
        .order_by(Document.created_at.desc())
        .all()
    )
    return [_serialize_doc(d) for d in docs]


@router.get("/documents/categories")
def list_document_categories():
    return {"categories": DOCUMENT_CATEGORIES}


@router.get("/transactions/{tx_id}/documents")
def list_transaction_documents(
    tx_id: str,
    ctx: OrgContext = Depends(get_org_context),
    db: Session = Depends(get_db),
):
    tx = db.query(Transaction).filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None)).first()
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")
    docs = (
        db.query(Document)
        .filter(Document.transaction_id == tx.id, Document.organisation_id == ctx.organisation.id, Document.deleted_at.is_(None))
        .order_by(Document.created_at.asc())
        .all()
    )
    return [_serialize_doc(d) for d in docs]


@router.post("/transactions/{tx_id}/documents", status_code=status.HTTP_201_CREATED)
async def upload_documents(
    tx_id: str,
    files: List[UploadFile] = File(...),
    ctx: OrgContext = Depends(require_permission("document:upload")),
    db: Session = Depends(get_db),
):
    tx = db.query(Transaction).filter(Transaction.id == tx_id, Transaction.organisation_id == ctx.organisation.id, Transaction.deleted_at.is_(None)).first()
    if not tx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")

    results = []
    month_key = datetime.now(timezone.utc).strftime("%Y-%m")
    sub = db.query(Subscription).filter(Subscription.organisation_id == ctx.organisation.id).first()
    monthly_limit = sub.monthly_doc_limit if sub else 25
    used_docs = (
        db.query(UsageRecord)
        .filter(
            UsageRecord.organisation_id == ctx.organisation.id,
            UsageRecord.metric_key == "documents_uploaded",
            UsageRecord.period_month == month_key,
        )
        .count()
    )

    # Validate all files upfront before mutating DB or writing files
    validated_uploads: list[tuple[str, str, bytes, str]] = []
    for upload in files:
        raw = await read_limited_upload(upload)
        safe_name, mime = validate_upload_bytes(upload.filename or "upload.pdf", upload.content_type or "", raw)
        digest = compute_sha256(raw)
        validated_uploads.append((safe_name, mime, raw, digest))

    for safe_name, mime, raw, digest in validated_uploads:
        dup = (
            db.query(Document)
            .filter(
                Document.transaction_id == tx.id,
                Document.organisation_id == ctx.organisation.id,
                Document.sha256_hash == digest,
                Document.deleted_at.is_(None),
            )
            .first()
        )
        if dup:
            results.append({"duplicate": True, "existing_document_id": dup.id, "document": _serialize_doc(dup)})
            continue

        if used_docs >= monthly_limit:
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail=f"Monthly document limit ({monthly_limit}) reached for plan tier.",
            )

        doc_id = str(uuid.uuid4())
        storage_key = save_private_document(ctx.organisation.id, tx.id, doc_id, safe_name, raw)
        doc = Document(
            id=doc_id,
            organisation_id=ctx.organisation.id,
            transaction_id=tx.id,
            filename=safe_name,
            storage_key=storage_key,
            mime_type=mime,
            file_size_bytes=len(raw),
            sha256_hash=digest,
            processing_status="uploaded",
            is_demo=tx.is_demo,
            uploaded_by=ctx.user.id,
        )
        db.add(doc)
        db.commit()
        db.refresh(doc)

        job = run_document_extraction_pipeline(db, doc)
        if job.status != "failed":
            db.add(UsageRecord(organisation_id=ctx.organisation.id, metric_key="documents_uploaded", quantity=1, period_month=month_key))
            used_docs += 1
        record_audit_log(
            db,
            organisation_id=ctx.organisation.id,
            user_id=ctx.user.id,
            action="document.uploaded",
            resource_type="document",
            resource_id=doc.id,
            details={"filename": safe_name, "category": doc.category, "status": doc.processing_status},
        )
        db.commit()
        db.refresh(doc)
        results.append({"duplicate": False, "document": _serialize_doc(doc)})

    return {"uploaded": results}


@router.get("/documents/signed/{doc_id}")
def serve_signed_document(
    doc_id: str,
    expires: int = Query(...),
    org: str = Query(...),
    sig: str = Query(...),
    db: Session = Depends(get_db),
):
    if not verify_signed_resource("document", doc_id, org, expires, sig):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Signed URL is invalid or expired.")
    doc = db.query(Document).filter(Document.id == doc_id, Document.organisation_id == org, Document.deleted_at.is_(None)).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    data = read_private_document(doc.storage_key)
    return Response(
        content=data,
        media_type=doc.mime_type,
        headers={
            "Content-Disposition": f'inline; filename="{doc.filename}"',
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/documents/{doc_id}/details")
def get_document_details(doc_id: str, ctx: OrgContext = Depends(get_org_context), db: Session = Depends(get_db)):
    doc = db.query(Document).filter(Document.id == doc_id, Document.organisation_id == ctx.organisation.id, Document.deleted_at.is_(None)).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    pages = db.query(DocumentPage).filter(DocumentPage.document_id == doc.id).order_by(DocumentPage.page_number).all()
    fields = db.query(ExtractedField).filter(ExtractedField.document_id == doc.id).order_by(ExtractedField.field_group, ExtractedField.field_key).all()
    return {
        "document": _serialize_doc(doc),
        "pages": [
            {
                "page_number": p.page_number,
                "raw_text": p.raw_text,
                "extraction_method": p.extraction_method,
                "ocr_applied": p.ocr_applied,
            }
            for p in pages
        ],
        "fields": [
            {
                "id": f.id,
                "field_group": f.field_group,
                "field_key": f.field_key,
                "field_label": f.field_label,
                "original_value": f.original_value,
                "corrected_value": f.corrected_value,
                "active_value": f.corrected_value if f.corrected_value is not None else f.original_value,
                "normalized_value": f.normalized_value,
                "value_status": f.value_status,
                "confidence_score": f.confidence_score,
                "confidence_tier": f.confidence_tier,
                "extraction_source": f.extraction_source,
                "page_number": f.page_number,
                "evidence_snippet": f.evidence_snippet,
                "evidence_bbox": f.evidence_bbox,
                "corrected_at": f.corrected_at,
            }
            for f in fields
        ],
    }


@router.patch("/documents/{doc_id}/category")
def override_document_category(
    doc_id: str,
    payload: DocumentCategoryOverride,
    ctx: OrgContext = Depends(require_permission("field:correct")),
    db: Session = Depends(get_db),
):
    if payload.category not in DOCUMENT_CATEGORIES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported document category.")
    doc = db.query(Document).filter(Document.id == doc_id, Document.organisation_id == ctx.organisation.id, Document.deleted_at.is_(None)).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    doc.category = payload.category
    doc.classification_overridden = True
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="document.category_overridden", resource_type="document", resource_id=doc.id, details={"category": payload.category})
    db.commit()
    return _serialize_doc(doc)


@router.post("/documents/{doc_id}/retry")
def retry_document_extraction(
    doc_id: str,
    ctx: OrgContext = Depends(require_permission("document:upload")),
    db: Session = Depends(get_db),
):
    doc = db.query(Document).filter(Document.id == doc_id, Document.organisation_id == ctx.organisation.id, Document.deleted_at.is_(None)).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    job = run_document_extraction_pipeline(db, doc)
    return {"job_id": job.id, "status": job.status, "document": _serialize_doc(doc)}


@router.patch("/extracted-fields/{field_id}")
def correct_extracted_field(
    field_id: str,
    payload: FieldCorrectionRequest,
    ctx: OrgContext = Depends(require_permission("field:correct")),
    db: Session = Depends(get_db),
):
    field = db.query(ExtractedField).filter(ExtractedField.id == field_id, ExtractedField.organisation_id == ctx.organisation.id).first()
    if not field:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extracted field not found.")
    # Preserve original_value; store manual correction separately
    field.corrected_value = payload.corrected_value.strip()
    field.value_status = "corrected"
    field.corrected_by = ctx.user.id
    field.corrected_at = datetime.now(timezone.utc)
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="field.corrected",
        resource_type="extracted_field",
        resource_id=field.id,
        details={"field_key": field.field_key, "original_value": field.original_value, "corrected_value": field.corrected_value},
    )
    db.commit()
    db.refresh(field)
    return {
        "id": field.id,
        "field_key": field.field_key,
        "original_value": field.original_value,
        "corrected_value": field.corrected_value,
        "value_status": field.value_status,
        "corrected_at": field.corrected_at,
    }


@router.delete("/documents/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    doc_id: str,
    ctx: OrgContext = Depends(require_permission("document:delete")),
    db: Session = Depends(get_db),
):
    doc = db.query(Document).filter(Document.id == doc_id, Document.organisation_id == ctx.organisation.id, Document.deleted_at.is_(None)).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    doc.deleted_at = datetime.now(timezone.utc)
    delete_private_document(doc.storage_key)
    record_audit_log(db, organisation_id=ctx.organisation.id, user_id=ctx.user.id, action="document.deleted", resource_type="document", resource_id=doc.id)
    db.commit()
