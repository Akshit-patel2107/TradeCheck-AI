import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

JSONType = JSON().with_variant(JSONB(), "postgresql")


def gen_uuid() -> str:
    return str(uuid.uuid4())


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    job_title: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_super_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    email_verification_token: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    password_reset_token: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    password_reset_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    memberships: Mapped[List["OrganisationMember"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class Organisation(Base):
    __tablename__ = "organisations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True, nullable=False)
    country: Mapped[str] = mapped_column(String(100), default="India", nullable=False)
    iec_code: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    gstin: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    plan_tier: Mapped[str] = mapped_column(String(40), default="FREE", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    members: Mapped[List["OrganisationMember"]] = relationship(back_populates="organisation", cascade="all, delete-orphan")


class OrganisationMember(Base):
    __tablename__ = "organisation_members"
    __table_args__ = (
        UniqueConstraint("organisation_id", "user_id", name="uq_org_user"),
        Index("ix_org_members_org_user", "organisation_id", "user_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    role: Mapped[str] = mapped_column(String(40), default="doc_executive", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    organisation: Mapped["Organisation"] = relationship(back_populates="members")
    user: Mapped["User"] = relationship(back_populates="memberships")


class Invitation(Base):
    __tablename__ = "invitations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(40), default="doc_executive", nullable=False)
    token: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    invited_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Transaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (
        Index("ix_transactions_org_updated", "organisation_id", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    reference_code: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    trade_direction: Mapped[str] = mapped_column(String(24), default="export", nullable=False)  # export | import
    buyer_name: Mapped[str] = mapped_column(String(255), nullable=False)
    seller_name: Mapped[str] = mapped_column(String(255), nullable=False)
    origin_country: Mapped[str] = mapped_column(String(100), default="India", nullable=False)
    destination_country: Mapped[str] = mapped_column(String(100), nullable=False)
    currency: Mapped[str] = mapped_column(String(12), default="USD", nullable=False)
    declared_value: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    incoterms: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    port_of_loading: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    port_of_discharge: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    shipment_mode: Mapped[str] = mapped_column(String(32), default="sea", nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="draft", nullable=False)
    verification_status: Mapped[str] = mapped_column(String(40), default="pending", nullable=False)
    risk_level: Mapped[str] = mapped_column(String(24), default="UNVERIFIED", nullable=False)
    assigned_to: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    archived_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    documents: Mapped[List["Document"]] = relationship(back_populates="transaction", cascade="all, delete-orphan")


class TradeParty(Base):
    __tablename__ = "trade_parties"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    party_role: Mapped[str] = mapped_column(String(40), nullable=False)  # exporter, importer, consignee, notify_party, issuing_bank
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    country: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    tax_identifier: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (
        Index("ix_documents_org_tx", "organisation_id", "transaction_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(512), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(120), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256_hash: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    page_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    category: Mapped[str] = mapped_column(String(80), default="Other Supporting Documents", nullable=False)
    classification_confidence: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    classification_overridden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    processing_status: Mapped[str] = mapped_column(String(40), default="uploaded", nullable=False)
    processing_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    prompt_injection_flagged: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    uploaded_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    deleted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    transaction: Mapped["Transaction"] = relationship(back_populates="documents")
    pages: Mapped[List["DocumentPage"]] = relationship(back_populates="document", cascade="all, delete-orphan")
    extracted_fields: Mapped[List["ExtractedField"]] = relationship(back_populates="document", cascade="all, delete-orphan")


class DocumentPage(Base):
    __tablename__ = "document_pages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    document_id: Mapped[str] = mapped_column(String(36), ForeignKey("documents.id", ondelete="CASCADE"), index=True, nullable=False)
    page_number: Mapped[int] = mapped_column(Integer, nullable=False)
    raw_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    extraction_method: Mapped[str] = mapped_column(String(40), default="native_pdf", nullable=False)
    ocr_applied: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    layout_metadata: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONType, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    document: Mapped["Document"] = relationship(back_populates="pages")


class ExtractedField(Base):
    __tablename__ = "extracted_fields"
    __table_args__ = (
        Index("ix_extracted_fields_doc_key", "document_id", "field_key"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    document_id: Mapped[str] = mapped_column(String(36), ForeignKey("documents.id", ondelete="CASCADE"), index=True, nullable=False)
    field_group: Mapped[str] = mapped_column(String(40), nullable=False)  # parties | commercial | product | shipment | financial
    field_key: Mapped[str] = mapped_column(String(80), nullable=False)
    field_label: Mapped[str] = mapped_column(String(120), nullable=False)
    original_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    corrected_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    normalized_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    value_status: Mapped[str] = mapped_column(String(32), default="extracted", nullable=False)  # extracted | missing | ambiguous | unreadable | corrected
    confidence_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    confidence_tier: Mapped[str] = mapped_column(String(20), default="LOW", nullable=False)  # HIGH | MEDIUM | LOW
    extraction_source: Mapped[str] = mapped_column(String(40), default="deterministic_parser", nullable=False)
    page_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    evidence_snippet: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    evidence_bbox: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONType, nullable=True)
    corrected_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    corrected_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    document: Mapped["Document"] = relationship(back_populates="extracted_fields")


class ExtractionJob(Base):
    __tablename__ = "extraction_jobs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    document_id: Mapped[str] = mapped_column(String(36), ForeignKey("documents.id", ondelete="CASCADE"), index=True, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="queued", nullable=False)  # queued | running | completed | failed
    provider_used: Mapped[str] = mapped_column(String(40), default="deterministic", nullable=False)
    duration_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class VerificationRule(Base):
    __tablename__ = "verification_rules"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    rule_code: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False)  # cross_document | lc_consistency | india_exim
    authority: Mapped[str] = mapped_column(String(120), nullable=False)  # e.g., DGFT, CBIC, RBI, TradeCheck Standard
    jurisdiction: Mapped[str] = mapped_column(String(80), default="India", nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    versions: Mapped[List["RuleVersion"]] = relationship(back_populates="rule", cascade="all, delete-orphan")


class RuleVersion(Base):
    __tablename__ = "rule_versions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    rule_id: Mapped[str] = mapped_column(String(36), ForeignKey("verification_rules.id", ondelete="CASCADE"), index=True, nullable=False)
    version_number: Mapped[str] = mapped_column(String(24), default="1.0.0", nullable=False)
    effective_date: Mapped[str] = mapped_column(String(32), nullable=False)
    supersession_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    last_verified_date: Mapped[str] = mapped_column(String(32), nullable=False)
    source_reference: Mapped[str] = mapped_column(Text, nullable=False)
    verification_status: Mapped[str] = mapped_column(String(40), default="verified_reference", nullable=False)  # verified_reference | requires_admin_review | deprecated
    applicability_conditions: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONType, nullable=True)
    severity_default: Mapped[str] = mapped_column(String(24), default="HIGH", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    rule: Mapped["VerificationRule"] = relationship(back_populates="versions")


class VerificationJob(Base):
    __tablename__ = "verification_jobs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="completed", nullable=False)
    summary_payload: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONType, nullable=True)
    duration_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    triggered_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class DiscrepancyFinding(Base):
    __tablename__ = "discrepancy_findings"
    __table_args__ = (
        Index("ix_findings_tx_severity", "transaction_id", "severity"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    verification_job_id: Mapped[str] = mapped_column(String(36), ForeignKey("verification_jobs.id", ondelete="CASCADE"), index=True, nullable=False)
    rule_version_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("rule_versions.id", ondelete="SET NULL"), nullable=True)
    discrepancy_code: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    category: Mapped[str] = mapped_column(String(64), nullable=False)
    severity: Mapped[str] = mapped_column(String(24), nullable=False)  # CRITICAL | HIGH | MEDIUM | LOW | UNVERIFIED
    match_status: Mapped[str] = mapped_column(String(32), nullable=False)  # exact_match | acceptable_variation | potential_mismatch | confirmed_mismatch | unable_to_verify
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    field_name: Mapped[str] = mapped_column(String(120), nullable=False)
    doc_a_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    doc_a_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    doc_a_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    doc_b_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    doc_b_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    doc_b_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    why_it_matters: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_location: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    rule_reference: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    requires_human_review: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    correction_task: Mapped[Optional["CorrectionTask"]] = relationship(back_populates="finding", uselist=False, cascade="all, delete-orphan")


class CorrectionTask(Base):
    __tablename__ = "correction_tasks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    finding_id: Mapped[str] = mapped_column(String(36), ForeignKey("discrepancy_findings.id", ondelete="CASCADE"), unique=True, nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="open", nullable=False)  # open | under_review | correction_suggested | awaiting_confirmation | resolved | rejected | escalated
    owner_party: Mapped[str] = mapped_column(String(120), default="Exporter Documentation Team", nullable=False)
    assigned_to: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    suggested_resolution: Mapped[str] = mapped_column(Text, nullable=False)
    checklist: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    resolution_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    resolved_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    finding: Mapped["DiscrepancyFinding"] = relationship(back_populates="correction_task")


class LCRecord(Base):
    __tablename__ = "lc_records"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    document_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    lc_number: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    issuing_bank: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    advising_bank: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    applicant: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    beneficiary: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    expiry_date: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    expiry_place: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    latest_shipment_date: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    presentation_period_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    currency: Mapped[Optional[str]] = mapped_column(String(12), nullable=True)
    max_amount: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    tolerance_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    partial_shipment: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    transshipment: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    port_of_loading: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    port_of_discharge: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    goods_description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    required_documents: Mapped[Optional[List[str]]] = mapped_column(JSONType, nullable=True)
    required_certificates: Mapped[Optional[List[str]]] = mapped_column(JSONType, nullable=True)
    shipping_conditions: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    insurance_requirements: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    special_conditions: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    applicable_rules: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    checklist_results: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    feasibility_findings: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    rule_standard_note: Mapped[str] = mapped_column(
        Text,
        default="General LC document consistency checks mapped to publicly referenced UCP 600 / ISBP 821 check categories. Does not constitute official ICC certification.",
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ComplianceCheck(Base):
    __tablename__ = "compliance_checks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    rule_version_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("rule_versions.id", ondelete="SET NULL"), nullable=True)
    rule_code: Mapped[str] = mapped_column(String(64), nullable=False)
    rule_name: Mapped[str] = mapped_column(String(255), nullable=False)
    authority: Mapped[str] = mapped_column(String(120), nullable=False)
    jurisdiction: Mapped[str] = mapped_column(String(80), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)  # pass | warning | fail | unverified
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    evidence: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    last_verified_date: Mapped[str] = mapped_column(String(32), nullable=False)
    source_reference: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    audit_reference: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    report_type: Mapped[str] = mapped_column(String(40), default="verification_report", nullable=False)
    storage_key: Mapped[str] = mapped_column(String(512), nullable=False)
    overall_status: Mapped[str] = mapped_column(String(40), nullable=False)
    summary_payload: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONType, nullable=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Comment(Base):
    __tablename__ = "comments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    finding_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("discrepancy_findings.id", ondelete="CASCADE"), nullable=True)
    author_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    comment_type: Mapped[str] = mapped_column(String(32), default="note", nullable=False)  # note | review_request | approval
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    link: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_org_created", "organisation_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="SET NULL"), index=True, nullable=True)
    user_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(64), nullable=False)
    resource_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    details: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONType, nullable=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Subscription(Base):
    __tablename__ = "subscriptions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), unique=True, nullable=False)
    plan_tier: Mapped[str] = mapped_column(String(40), default="FREE", nullable=False)
    monthly_doc_limit: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    seats_limit: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)
    custom_config: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONType, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class UsageRecord(Base):
    __tablename__ = "usage_records"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    metric_key: Mapped[str] = mapped_column(String(64), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    period_month: Mapped[str] = mapped_column(String(7), nullable=False)  # YYYY-MM
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class IntegrationConfig(Base):
    __tablename__ = "integrations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    provider_key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False)  # ai_provider | regulatory | storage
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    config_payload: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONType, nullable=True)
    status_message: Mapped[str] = mapped_column(String(255), default="Not configured", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class FeatureFlag(Base):
    __tablename__ = "feature_flags"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    flag_key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class DemoRequest(Base):
    __tablename__ = "demo_requests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    company_name: Mapped[str] = mapped_column(String(255), nullable=False)
    work_email: Mapped[str] = mapped_column(String(255), nullable=False)
    role_title: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    monthly_shipments: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


# ==============================================================================
# CONNECTED TRADE OPERATING SYSTEM MODELS (Modules 1, 2, 4, 5, 6, 7, 8, 9, 10, 11)
# ==============================================================================


class Counterparty(Base):
    """Unified Buyer, Supplier & Prospect CRM + Business Risk Profile."""
    __tablename__ = "counterparties"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    party_type: Mapped[str] = mapped_column(String(24), default="buyer", nullable=False)  # buyer | supplier | prospect
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    country: Mapped[str] = mapped_column(String(100), nullable=False)
    industry: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    products_of_interest: Mapped[Optional[List[str]]] = mapped_column(JSONType, nullable=True)
    website: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    contact_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    contact_email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    contact_phone: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    registration_number: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    verification_status: Mapped[str] = mapped_column(String(40), default="unverified", nullable=False)
    risk_level: Mapped[str] = mapped_column(String(24), default="UNVERIFIED", nullable=False)
    verification_methodology: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    risk_signals: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    missing_information: Mapped[Optional[List[str]]] = mapped_column(JSONType, nullable=True)
    outreach_status: Mapped[str] = mapped_column(String(32), default="none", nullable=False)
    next_follow_up_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class CounterpartyQuote(Base):
    __tablename__ = "counterparty_quotes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    counterparty_id: Mapped[str] = mapped_column(String(36), ForeignKey("counterparties.id", ondelete="CASCADE"), index=True, nullable=False)
    product_name: Mapped[str] = mapped_column(String(255), nullable=False)
    hs_code: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    currency: Mapped[str] = mapped_column(String(12), default="USD", nullable=False)
    unit_price: Mapped[float] = mapped_column(Float, nullable=False)
    moq: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    incoterms: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    lead_time_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    payment_terms: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ProductCatalog(Base):
    __tablename__ = "product_catalog"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    sku: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    material: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    usage: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    hs_code_candidate: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    hs_verification_status: Mapped[str] = mapped_column(String(32), default="unverified_candidate", nullable=False)
    hs_reasoning: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    default_currency: Mapped[str] = mapped_column(String(12), default="INR", nullable=False)
    default_unit_cost: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class MarketResearchNote(Base):
    __tablename__ = "market_research_notes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    product_name: Mapped[str] = mapped_column(String(255), nullable=False)
    hs_code: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    origin_country: Mapped[str] = mapped_column(String(100), default="India", nullable=False)
    target_country: Mapped[str] = mapped_column(String(100), nullable=False)
    trade_direction: Mapped[str] = mapped_column(String(24), default="export", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="requires_verification", nullable=False)
    hs_candidates: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    requirements_checklist: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    risk_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    data_limitations: Mapped[str] = mapped_column(Text, nullable=False)
    source_references: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class TradeOpportunity(Base):
    __tablename__ = "trade_opportunities"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    counterparty_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("counterparties.id", ondelete="SET NULL"), nullable=True)
    product_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("product_catalog.id", ondelete="SET NULL"), nullable=True)
    linked_transaction_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    origin_country: Mapped[str] = mapped_column(String(100), default="India", nullable=False)
    target_country: Mapped[str] = mapped_column(String(100), nullable=False)
    estimated_value: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    currency: Mapped[str] = mapped_column(String(12), default="USD", nullable=False)
    stage: Mapped[str] = mapped_column(String(32), default="discovered", nullable=False)
    next_follow_up_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Shipment(Base):
    __tablename__ = "shipments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="SET NULL"), index=True, nullable=True)
    counterparty_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("counterparties.id", ondelete="SET NULL"), nullable=True)
    shipment_reference: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    mode: Mapped[str] = mapped_column(String(24), default="sea", nullable=False)
    origin: Mapped[str] = mapped_column(String(160), nullable=False)
    destination: Mapped[str] = mapped_column(String(160), nullable=False)
    port_of_loading: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    port_of_discharge: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    carrier: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    container_number: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    bl_or_awb_number: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    booking_reference: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    shipment_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    estimated_arrival: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    actual_arrival: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="booking_created", nullable=False)
    tracking_source: Mapped[str] = mapped_column(String(32), default="manual", nullable=False)
    owner_user_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    demurrage_daily_rate: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    free_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ShipmentMilestone(Base):
    __tablename__ = "shipment_milestones"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    shipment_id: Mapped[str] = mapped_column(String(36), ForeignKey("shipments.id", ondelete="CASCADE"), index=True, nullable=False)
    stage_key: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    location: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    event_timestamp: Mapped[str] = mapped_column(String(40), nullable=False)
    source: Mapped[str] = mapped_column(String(32), default="manual_entry", nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ReceivableInvoice(Base):
    __tablename__ = "receivable_invoices"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="SET NULL"), index=True, nullable=True)
    shipment_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("shipments.id", ondelete="SET NULL"), nullable=True)
    counterparty_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("counterparties.id", ondelete="SET NULL"), nullable=True)
    invoice_number: Mapped[str] = mapped_column(String(80), index=True, nullable=False)
    buyer_name: Mapped[str] = mapped_column(String(255), nullable=False)
    currency: Mapped[str] = mapped_column(String(12), default="USD", nullable=False)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False)
    amount_received: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    invoice_date: Mapped[str] = mapped_column(String(32), nullable=False)
    due_date: Mapped[str] = mapped_column(String(32), nullable=False)
    payment_terms: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="issued", nullable=False)
    expected_payment_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    invoice_fx_rate: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    invoice_fx_source: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    ebrc_status: Mapped[str] = mapped_column(String(40), default="pending", nullable=False)
    ad_bank_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    firc_or_brc_ref: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class PaymentRecord(Base):
    __tablename__ = "payment_records"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    receivable_id: Mapped[str] = mapped_column(String(36), ForeignKey("receivable_invoices.id", ondelete="CASCADE"), index=True, nullable=False)
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    currency: Mapped[str] = mapped_column(String(12), nullable=False)
    payment_date: Mapped[str] = mapped_column(String(32), nullable=False)
    reference_number: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    actual_fx_rate: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    bank_charges: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    confirmed_by_user_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class CurrencyRateRecord(Base):
    __tablename__ = "currency_rates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    base_currency: Mapped[str] = mapped_column(String(12), nullable=False)
    quote_currency: Mapped[str] = mapped_column(String(12), default="INR", nullable=False)
    rate: Mapped[float] = mapped_column(Float, nullable=False)
    rate_source: Mapped[str] = mapped_column(String(120), nullable=False)
    as_of_date: Mapped[str] = mapped_column(String(32), nullable=False)
    is_indicative: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class TransactionCost(Base):
    __tablename__ = "transaction_costs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=True)
    shipment_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("shipments.id", ondelete="SET NULL"), nullable=True)
    cost_category: Mapped[str] = mapped_column(String(48), nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    currency: Mapped[str] = mapped_column(String(12), default="INR", nullable=False)
    fx_rate_to_inr: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    fx_source: Mapped[str] = mapped_column(String(120), default="Direct INR", nullable=False)
    quantity_basis: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_actual: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class OperationalTask(Base):
    __tablename__ = "operational_tasks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Text] = mapped_column(Text, default="", nullable=False)
    category: Mapped[str] = mapped_column(String(48), default="general", nullable=False)
    priority: Mapped[str] = mapped_column(String(24), default="HIGH", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="open", nullable=False)
    linked_entity_type: Mapped[Optional[str]] = mapped_column(String(48), nullable=True)
    linked_entity_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    assigned_to: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    due_date: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    resolution_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ApprovalRequest(Base):
    __tablename__ = "approval_requests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    action_type: Mapped[str] = mapped_column(String(48), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    target_entity_type: Mapped[Optional[str]] = mapped_column(String(48), nullable=True)
    target_entity_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    recipient: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    draft_subject: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    draft_body: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    payload: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONType, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    execution_result: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    requested_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    decided_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    decision_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    decided_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class RiskAlert(Base):
    __tablename__ = "risk_alerts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    risk_category: Mapped[str] = mapped_column(String(48), nullable=False)
    severity: Mapped[str] = mapped_column(String(24), default="HIGH", nullable=False)
    claim_type: Mapped[str] = mapped_column(String(32), default="data_inconsistency", nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    evidence: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source_reference: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    methodology_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    linked_entity_type: Mapped[Optional[str]] = mapped_column(String(48), nullable=True)
    linked_entity_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="open", nullable=False)
    owner_user_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class InsurancePolicy(Base):
    __tablename__ = "insurance_policies"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    policy_number: Mapped[str] = mapped_column(String(80), nullable=False)
    insurer_name: Mapped[str] = mapped_column(String(160), nullable=False)
    coverage_type: Mapped[str] = mapped_column(String(80), default="Marine Cargo All-Risk", nullable=False)
    currency: Mapped[str] = mapped_column(String(12), default="USD", nullable=False)
    insured_amount: Mapped[float] = mapped_column(Float, nullable=False)
    valid_from: Mapped[str] = mapped_column(String(32), nullable=False)
    valid_to: Mapped[str] = mapped_column(String(32), nullable=False)
    linked_shipment_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("shipments.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class InsuranceClaim(Base):
    __tablename__ = "insurance_claims"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    policy_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("insurance_policies.id", ondelete="SET NULL"), nullable=True)
    shipment_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("shipments.id", ondelete="SET NULL"), nullable=True)
    claim_type: Mapped[str] = mapped_column(String(40), default="damage", nullable=False)
    incident_date: Mapped[str] = mapped_column(String(32), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    estimated_loss_amount: Mapped[float] = mapped_column(Float, nullable=False)
    currency: Mapped[str] = mapped_column(String(12), default="USD", nullable=False)
    return_logistics_cost: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    evidence_checklist: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    draft_claim_letter: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)
    settlement_amount: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class MusafirConversation(Base):
    __tablename__ = "musafir_conversations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(255), default="New MUSAFIR Session", nullable=False)
    preferred_language: Mapped[str] = mapped_column(String(12), default="en", nullable=False)  # en | hi | gu
    context_transaction_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class MusafirMessage(Base):
    __tablename__ = "musafir_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    conversation_id: Mapped[str] = mapped_column(String(36), ForeignKey("musafir_conversations.id", ondelete="CASCADE"), index=True, nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)  # user | assistant
    language: Mapped[str] = mapped_column(String(12), default="en", nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    input_mode: Mapped[str] = mapped_column(String(16), default="text", nullable=False)  # text | voice
    tool_calls_log: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    citations: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSONType, nullable=True)
    pending_approval_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("approval_requests.id", ondelete="SET NULL"), nullable=True)
    provider_used: Mapped[str] = mapped_column(String(48), default="deterministic_tools", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class LCAmendmentDraft(Base):
    __tablename__ = "lc_amendment_drafts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    lc_record_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("lc_records.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    discrepancy_source: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    proposed_wording: Mapped[str] = mapped_column(Text, nullable=False)
    alternative_wording: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    amendment_reason: Mapped[str] = mapped_column(Text, nullable=False)
    business_justification: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    buyer_communication: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)  # draft | approved | exported | rejected
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    approved_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ShipmentDeadline(Base):
    __tablename__ = "shipment_deadlines"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    deadline_type: Mapped[str] = mapped_column(String(48), nullable=False)  # latest_shipment | lc_expiry | presentation | cargo_readiness | inspection | certificate_prep | customs_cutoff | custom
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    due_date: Mapped[str] = mapped_column(String(32), nullable=False)
    calculated_from_lc: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    requires_confirmation: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    confirmation_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    confirmed_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    confirmed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    reminder_days_before: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="upcoming", nullable=False)  # upcoming | due_soon | overdue | completed
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class CommunicationTemplate(Base):
    __tablename__ = "communication_templates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    template_type: Mapped[str] = mapped_column(String(48), nullable=False)
    recipient_role: Mapped[str] = mapped_column(String(48), nullable=False)
    tone: Mapped[str] = mapped_column(String(24), default="formal", nullable=False)
    subject_template: Mapped[str] = mapped_column(String(255), nullable=False)
    body_template: Mapped[str] = mapped_column(Text, nullable=False)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class CommunicationLog(Base):
    __tablename__ = "communication_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=True)
    template_type: Mapped[str] = mapped_column(String(48), nullable=False)
    recipient_role: Mapped[str] = mapped_column(String(48), nullable=False)
    recipient_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    recipient_contact: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    channel: Mapped[str] = mapped_column(String(32), default="email", nullable=False)  # email | whatsapp_copy | internal_draft
    tone: Mapped[str] = mapped_column(String(24), default="formal", nullable=False)
    language: Mapped[str] = mapped_column(String(16), default="en", nullable=False)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    translated_subject: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    translated_body: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="draft", nullable=False)
    created_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class CorrectionDraft(Base):
    __tablename__ = "correction_drafts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    organisation_id: Mapped[str] = mapped_column(String(36), ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    transaction_id: Mapped[str] = mapped_column(String(36), ForeignKey("transactions.id", ondelete="CASCADE"), index=True, nullable=False)
    document_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("documents.id", ondelete="SET NULL"), nullable=True)
    finding_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("discrepancy_findings.id", ondelete="SET NULL"), nullable=True)
    field_key: Mapped[str] = mapped_column(String(80), nullable=False)
    field_label: Mapped[str] = mapped_column(String(160), nullable=False)
    original_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    expected_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    suggested_value: Mapped[str] = mapped_column(Text, nullable=False)
    edited_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)  # pending | approved | rejected | applied_to_draft
    reviewed_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
