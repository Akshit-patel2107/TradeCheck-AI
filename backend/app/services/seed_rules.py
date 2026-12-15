from sqlalchemy.orm import Session

from app.models import FeatureFlag, IntegrationConfig, RuleVersion, VerificationRule

DEFAULT_RULES = [
    {
        "rule_code": "XDOC-QTY-001",
        "name": "Commercial Invoice vs Packing List Quantity Reconciliation",
        "category": "cross_document",
        "authority": "TradeCheck Cross-Document Standard",
        "jurisdiction": "International",
        "description": "Verifies that total invoiced unit quantities match packed unit quantities across Commercial Invoice and Packing List.",
        "version_number": "1.0.0",
        "effective_date": "2026-01-01",
        "last_verified_date": "2026-12-01",
        "source_reference": "ICC Trade Documentation Consistency Practice (General Check)",
        "verification_status": "verified_reference",
        "severity_default": "HIGH",
    },
    {
        "rule_code": "XDOC-VAL-002",
        "name": "Invoice vs Purchase Order Currency & Value Alignment",
        "category": "cross_document",
        "authority": "TradeCheck Cross-Document Standard",
        "jurisdiction": "International",
        "description": "Validates currency code and total invoice amount against Purchase Order within permissible tolerance.",
        "version_number": "1.0.0",
        "effective_date": "2026-01-01",
        "last_verified_date": "2026-12-01",
        "source_reference": "Commercial Contract & Purchase Order Reconciliation Check",
        "verification_status": "verified_reference",
        "severity_default": "CRITICAL",
    },
    {
        "rule_code": "XDOC-PORT-003",
        "name": "Port of Loading & Discharge Consistency",
        "category": "cross_document",
        "authority": "TradeCheck Cross-Document Standard",
        "jurisdiction": "International",
        "description": "Checks Port of Loading and Port of Discharge across Commercial Invoice, Bill of Lading, and Letter of Credit.",
        "version_number": "1.0.0",
        "effective_date": "2026-01-01",
        "last_verified_date": "2026-12-01",
        "source_reference": "Transport & Commercial Routing Alignment Check",
        "verification_status": "verified_reference",
        "severity_default": "CRITICAL",
    },
    {
        "rule_code": "XDOC-PARTY-004",
        "name": "Exporter / Shipper & Consignee / Buyer Alignment",
        "category": "cross_document",
        "authority": "TradeCheck Cross-Document Standard",
        "jurisdiction": "International",
        "description": "Confirms shipper/exporter and buyer/consignee identities align across Commercial Invoice, Packing List, and Transport Document.",
        "version_number": "1.0.0",
        "effective_date": "2026-01-01",
        "last_verified_date": "2026-12-01",
        "source_reference": "Trade Party Identity Verification Check",
        "verification_status": "verified_reference",
        "severity_default": "HIGH",
    },
    {
        "rule_code": "LC-GEN-001",
        "name": "LC Expiry, Latest Shipment Date & Amount Ceiling Check",
        "category": "lc_consistency",
        "authority": "TradeCheck LC Consistency Engine (UCP 600 / ISBP 821 Reference Categories)",
        "jurisdiction": "International",
        "description": "Checks invoice amount against LC maximum amount and shipment date against LC latest shipment date. Identified as a general document consistency check rather than official ICC certification.",
        "version_number": "1.0.0",
        "effective_date": "2026-01-01",
        "last_verified_date": "2026-12-01",
        "source_reference": "General LC Consistency Check (mapped to UCP 600 Art. 14 / 18 / 30 check categories; licensed ICC text not reproduced)",
        "verification_status": "verified_reference",
        "severity_default": "CRITICAL",
    },
    {
        "rule_code": "IN-DGFT-IEC-001",
        "name": "DGFT Importer-Exporter Code (IEC) Presence & 10-Char Format",
        "category": "india_exim",
        "authority": "DGFT (Directorate General of Foreign Trade)",
        "jurisdiction": "India",
        "description": "Verifies presence and valid 10-character alphanumeric PAN-aligned IEC format on Indian export/import documentation.",
        "version_number": "1.1.0",
        "effective_date": "2023-04-01",
        "last_verified_date": "2026-12-01",
        "source_reference": "DGFT Foreign Trade Policy (FTP 2023) Chapter 1 & Chapter 2 - PAN-based IEC Mandate",
        "verification_status": "verified_reference",
        "severity_default": "HIGH",
    },
    {
        "rule_code": "IN-CBIC-HS-002",
        "name": "CBIC / ITC-HS 8-Digit Tariff Code Format & Cross-Document Match",
        "category": "india_exim",
        "authority": "CBIC & Indian Customs",
        "jurisdiction": "India",
        "description": "Checks that HS codes follow standard 6-to-8 digit ITC-HS format and match across Invoice, Packing List, and Shipping Bill.",
        "version_number": "1.0.0",
        "effective_date": "2024-01-01",
        "last_verified_date": "2026-12-01",
        "source_reference": "CBIC Customs Tariff Act / ICEGATE Shipping Bill Filing Guidelines",
        "verification_status": "verified_reference",
        "severity_default": "HIGH",
    },
    {
        "rule_code": "IN-ICEGATE-SB-003",
        "name": "Shipping Bill & Commercial Invoice FOB/Currency Alignment",
        "category": "india_exim",
        "authority": "ICEGATE / Indian Customs",
        "jurisdiction": "India",
        "description": "Cross-checks Shipping Bill FOB value, currency, and port code against Commercial Invoice when Shipping Bill is present.",
        "version_number": "1.0.0",
        "effective_date": "2024-06-01",
        "last_verified_date": "2026-12-01",
        "source_reference": "ICEGATE Export General Manifest & Shipping Bill Schema Reference (Manual / Offline Verification)",
        "verification_status": "requires_admin_review",
        "severity_default": "MEDIUM",
    },
    {
        "rule_code": "IN-RBI-EDPMS-004",
        "name": "RBI FEMA Export Realisation & Document Completeness Check",
        "category": "india_exim",
        "authority": "Reserve Bank of India (RBI)",
        "jurisdiction": "India",
        "description": "Ensures invoice number, currency, buyer details, and export payment terms are present to support AD Bank EDPMS/e-BRC reconciliation.",
        "version_number": "1.0.0",
        "effective_date": "2023-01-01",
        "last_verified_date": "2026-12-01",
        "source_reference": "RBI Master Direction - Export of Goods and Services (FED Master Direction No. 16/2015-16)",
        "verification_status": "verified_reference",
        "severity_default": "MEDIUM",
    },
]

DEFAULT_INTEGRATIONS = [
    {
        "provider_key": "gemini",
        "display_name": "Google Gemini AI",
        "category": "ai_provider",
        "is_enabled": False,
        "status_message": "Standby — configure GEMINI_API_KEY in environment to enable LLM-assisted extraction and Copilot synthesis.",
    },
    {
        "provider_key": "openai",
        "display_name": "OpenAI API",
        "category": "ai_provider",
        "is_enabled": False,
        "status_message": "Standby — configure OPENAI_API_KEY in environment as secondary provider.",
    },
    {
        "provider_key": "dgft_reference",
        "display_name": "DGFT Regulatory Knowledge Feed",
        "category": "regulatory",
        "is_enabled": True,
        "status_message": "Manual administrator-verified rule store active (no automated scraping).",
    },
    {
        "provider_key": "icegate_gateway",
        "display_name": "ICEGATE Authorised Integration Interface",
        "category": "regulatory",
        "is_enabled": False,
        "status_message": "Requires authorised ICEGATE partner credentials; manual document workflow active.",
    },
]

DEFAULT_FLAGS = [
    ("ai_copilot_enabled", True, "Enable transaction-scoped TradeCheck AI Copilot workspace."),
    ("lc_intelligence_enabled", True, "Enable Letter of Credit structured extraction and checklist."),
    ("india_exim_compliance_enabled", True, "Enable India EXIM regulatory rule evaluation."),
    ("demo_workspace_enabled", True, "Allow creating clearly labelled synthetic India-Germany demo workspaces."),
]


def seed_initial_metadata(db: Session) -> None:
    for item in DEFAULT_RULES:
        existing = db.query(VerificationRule).filter(VerificationRule.rule_code == item["rule_code"]).first()
        if not existing:
            rule = VerificationRule(
                rule_code=item["rule_code"],
                name=item["name"],
                category=item["category"],
                authority=item["authority"],
                jurisdiction=item["jurisdiction"],
                description=item["description"],
                is_active=True,
            )
            db.add(rule)
            db.flush()
            ver = RuleVersion(
                rule_id=rule.id,
                version_number=item["version_number"],
                effective_date=item["effective_date"],
                last_verified_date=item["last_verified_date"],
                source_reference=item["source_reference"],
                verification_status=item["verification_status"],
                severity_default=item["severity_default"],
            )
            db.add(ver)

    for integ in DEFAULT_INTEGRATIONS:
        existing_i = db.query(IntegrationConfig).filter(IntegrationConfig.provider_key == integ["provider_key"]).first()
        if not existing_i:
            db.add(IntegrationConfig(**integ))

    for key, enabled, desc in DEFAULT_FLAGS:
        existing_f = db.query(FeatureFlag).filter(FeatureFlag.flag_key == key).first()
        if not existing_f:
            db.add(FeatureFlag(flag_key=key, enabled=enabled, description=desc))

    db.commit()
