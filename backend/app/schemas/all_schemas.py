from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, EmailStr, Field


# --- Auth & Users ---
class RegisterRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    organisation_name: str = Field(min_length=2, max_length=255)
    country: str = Field(default="India", max_length=100)
    iec_code: Optional[str] = Field(default=None, max_length=32)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class RefreshRequest(BaseModel):
    refresh_token: str


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)


class EmailVerifyRequest(BaseModel):
    token: str


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    job_title: Optional[str] = None
    is_super_admin: bool
    email_verified: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserOut
    organisations: List[Dict[str, Any]]
    email_verification_token_preview: Optional[str] = None


# --- Organisations & Team ---
class OrganisationCreate(BaseModel):
    name: str = Field(min_length=2, max_length=255)
    country: str = "India"
    iec_code: Optional[str] = None
    gstin: Optional[str] = None


class OrganisationOut(BaseModel):
    id: str
    name: str
    slug: str
    country: str
    iec_code: Optional[str] = None
    gstin: Optional[str] = None
    plan_tier: str
    role: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class InviteMemberRequest(BaseModel):
    email: EmailStr
    role: str = Field(default="doc_executive")


class UpdateMemberRoleRequest(BaseModel):
    role: str


# --- Transactions ---
class TransactionCreate(BaseModel):
    reference_code: Optional[str] = None
    title: str = Field(min_length=3, max_length=255)
    trade_direction: str = Field(default="export")
    buyer_name: str = Field(min_length=2, max_length=255)
    seller_name: str = Field(min_length=2, max_length=255)
    origin_country: str = Field(default="India", max_length=100)
    destination_country: str = Field(min_length=2, max_length=100)
    currency: str = Field(default="USD", max_length=12)
    declared_value: Optional[float] = None
    incoterms: Optional[str] = None
    port_of_loading: Optional[str] = None
    port_of_discharge: Optional[str] = None
    shipment_mode: str = "sea"


class TransactionUpdate(BaseModel):
    title: Optional[str] = None
    status: Optional[str] = None
    incoterms: Optional[str] = None
    port_of_loading: Optional[str] = None
    port_of_discharge: Optional[str] = None
    assigned_to: Optional[str] = None


class TransactionOut(BaseModel):
    id: str
    organisation_id: str
    reference_code: str
    title: str
    trade_direction: str
    buyer_name: str
    seller_name: str
    origin_country: str
    destination_country: str
    currency: str
    declared_value: Optional[float] = None
    incoterms: Optional[str] = None
    port_of_loading: Optional[str] = None
    port_of_discharge: Optional[str] = None
    shipment_mode: str
    status: str
    verification_status: str
    risk_level: str
    is_demo: bool
    document_count: int = 0
    open_discrepancies: int = 0
    created_at: datetime
    updated_at: datetime


# --- Documents & Extracted Fields ---
class DocumentCategoryOverride(BaseModel):
    category: str


class FieldCorrectionRequest(BaseModel):
    corrected_value: str
    reason: Optional[str] = None


# --- Correction Tasks & Discrepancies ---
class CorrectionStatusUpdate(BaseModel):
    status: str
    resolution_notes: Optional[str] = None
    assigned_to: Optional[str] = None
    owner_party: Optional[str] = None
    checklist: Optional[List[Dict[str, Any]]] = None


# --- Copilot ---
class CopilotQueryRequest(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    preferred_language: str = Field(default="auto", pattern="^(auto|en|hi|gu|hinglish|gujlish|mixed)$")


# --- Comments ---
class CommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    finding_id: Optional[str] = None
    comment_type: str = "note"


# --- Compliance Rules & Admin ---
class RuleCreateRequest(BaseModel):
    rule_code: str = Field(min_length=3, max_length=64)
    name: str = Field(min_length=3, max_length=255)
    category: str = "india_exim"
    authority: str
    jurisdiction: str = "India"
    description: str
    version_number: str = "1.0.0"
    effective_date: str
    last_verified_date: str
    source_reference: str
    verification_status: str = "verified_reference"
    severity_default: str = "HIGH"


class RuleVerifyUpdate(BaseModel):
    verification_status: str
    last_verified_date: str
    source_reference: Optional[str] = None


class DemoRequestCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=255)
    company_name: str = Field(min_length=2, max_length=255)
    work_email: EmailStr
    role_title: Optional[str] = None
    monthly_shipments: Optional[str] = None
    notes: Optional[str] = None
