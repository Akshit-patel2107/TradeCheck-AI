from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import OrgContext, record_audit_log, require_permission
from app.services.demo_seeder import seed_demo_transaction

router = APIRouter(prefix="/demo", tags=["Demonstration Mode"])


@router.post("/seed")
def create_demo_workspace(ctx: OrgContext = Depends(require_permission("transaction:write")), db: Session = Depends(get_db)):
    tx = seed_demo_transaction(db, ctx.organisation, ctx.user)
    record_audit_log(
        db,
        organisation_id=ctx.organisation.id,
        user_id=ctx.user.id,
        action="demo.seeded",
        resource_type="transaction",
        resource_id=tx.id,
        details={"is_demo": True},
    )
    db.commit()
    return {
        "transaction_id": tx.id,
        "reference_code": tx.reference_code,
        "is_demo": True,
        "message": "Synthetic India-to-Germany demonstration transaction seeded and processed through the real extraction and verification pipeline.",
    }


@router.get("/public-showcase")
def public_interactive_showcase():
    """
    Explicitly labelled deterministic synthetic dataset for the landing page interactive product preview.
    """
    return {
        "is_synthetic_demo": True,
        "label": "SYNTHETIC DEMONSTRATION DATA — India to Germany Export Sample",
        "transaction": {
            "reference_code": "DEMO-IN-DE-8841",
            "seller": "Bharat Precision Exports Pvt. Ltd. (Pune, India)",
            "buyer": "RheinMetallik Antriebstechnik GmbH (Hamburg, Germany)",
            "corridor": "INNSA (Nhava Sheva) -> DEHAM (Hamburg)",
            "incoterms": "CIF Hamburg",
            "currency": "USD",
            "total_value": "48,500.00",
            "overall_status": "Action Required (3 Discrepancies)",
        },
        "documents": [
            {
                "id": "demo-inv",
                "filename": "Commercial_Invoice_BPE-2026-8841.pdf",
                "category": "Commercial Invoice",
                "page_count": 1,
                "fields": [
                    {"label": "Invoice Number", "value": "INV-BPE-2026-8841", "confidence": 0.94, "page": 1},
                    {"label": "Exporter IEC", "value": "AABCB1234E", "confidence": 0.92, "page": 1},
                    {"label": "Total Quantity", "value": "1,000 units", "confidence": 0.95, "page": 1, "flagged": True},
                    {"label": "Port of Discharge", "value": "Hamburg, Germany", "confidence": 0.91, "page": 1, "flagged": True},
                    {"label": "Total Amount", "value": "USD 48,500.00", "confidence": 0.94, "page": 1},
                    {"label": "HS Code", "value": "73072100", "confidence": 0.90, "page": 1},
                ],
            },
            {
                "id": "demo-pl",
                "filename": "Packing_List_BPE-2026-8841.pdf",
                "category": "Packing List",
                "page_count": 1,
                "fields": [
                    {"label": "Total Quantity", "value": "950 units", "confidence": 0.95, "page": 1, "flagged": True},
                    {"label": "Total Packages", "value": "38 cartons", "confidence": 0.92, "page": 1, "flagged": True},
                    {"label": "Gross Weight", "value": "4,120 kg", "confidence": 0.91, "page": 1},
                    {"label": "Port of Discharge", "value": "Hamburg, Germany", "confidence": 0.90, "page": 1},
                ],
            },
            {
                "id": "demo-bl",
                "filename": "Bill_of_Lading_MAEU-992014.pdf",
                "category": "Bill of Lading",
                "page_count": 1,
                "fields": [
                    {"label": "Vessel", "value": "MV NORDIC HORIZON V.264W", "confidence": 0.92, "page": 1},
                    {"label": "On-Board Date", "value": "2026-12-02", "confidence": 0.93, "page": 1, "flagged": True},
                    {"label": "Port of Loading", "value": "Nhava Sheva, Mumbai, India", "confidence": 0.92, "page": 1},
                    {"label": "Port of Discharge", "value": "Rotterdam, Netherlands", "confidence": 0.92, "page": 1, "flagged": True},
                ],
            },
            {
                "id": "demo-lc",
                "filename": "Letter_of_Credit_LC-DE-2026-7712.pdf",
                "category": "Letter of Credit",
                "page_count": 1,
                "fields": [
                    {"label": "LC Number", "value": "LC-DE-2026-7712", "confidence": 0.95, "page": 1},
                    {"label": "Issuing Bank", "value": "Deutsche Handelsbank AG", "confidence": 0.90, "page": 1},
                    {"label": "Latest Shipment Date", "value": "2026-11-25", "confidence": 0.94, "page": 1, "flagged": True},
                    {"label": "Max Amount", "value": "USD 50,000.00 (+5%)", "confidence": 0.93, "page": 1},
                ],
            },
        ],
        "findings": [
            {
                "id": "f-qty",
                "severity": "CRITICAL",
                "title": "Quantity Mismatch (Commercial Invoice vs Packing List)",
                "doc_a": "Commercial Invoice: 1,000 units",
                "doc_b": "Packing List: 950 units",
                "reason": "Normalized numeric quantities differ (1000 vs 950).",
                "action": "Verify physical dispatch count at Pune warehouse and align Invoice or Packing List before customs clearance.",
                "rule": "XDOC-QTY-001",
            },
            {
                "id": "f-pod",
                "severity": "CRITICAL",
                "title": "Port of Discharge Mismatch (Invoice vs Bill of Lading)",
                "doc_a": "Commercial Invoice: Hamburg, Germany",
                "doc_b": "Bill of Lading: Rotterdam, Netherlands",
                "reason": "Port mismatch detected between commercial contract and ocean transport document.",
                "action": "Confirm actual destination port with freight forwarder and issue B/L amendment or invoice correction.",
                "rule": "XDOC-PORT-003",
            },
            {
                "id": "f-lc",
                "severity": "CRITICAL",
                "title": "On-Board Shipment Date vs LC Latest Shipment Date",
                "doc_a": "LC Latest Shipment: 2026-11-25",
                "doc_b": "B/L On-Board Date: 2026-12-02",
                "reason": "Shipment date 2026-12-02 is 7 days after LC latest shipment date 2026-11-25.",
                "action": "Request LC latest-shipment extension amendment from Deutsche Handelsbank AG prior to presentation.",
                "rule": "LC-GEN-001 (General Consistency Check)",
            },
        ],
    }
