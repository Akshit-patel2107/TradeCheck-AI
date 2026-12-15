from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.api.v1.analytics import _safe_csv_cell
from app.core.config import Settings
from app.core.database import SessionLocal
from app.models import DiscrepancyFinding, Document, ExtractedField, LCRecord, Organisation, Transaction, VerificationJob
from app.services import extraction as extraction_svc
from app.services.pdf_report import generate_verification_pdf_report
from app.services.storage import read_private_document, save_private_document
from app.services.verification import _compare_text, run_transaction_verification


@pytest.fixture
def db_session(client):
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def test_production_config_rejects_dev_secrets_and_sqlite():
    with pytest.raises(ValidationError):
        Settings(
            APP_ENV="production",
            DEBUG=False,
            SECRET_KEY="dev-secret-change-in-production-min-32-chars",
            SIGNING_SECRET="real-signing-secret-with-high-entropy-value-123456",
            DATABASE_URL="postgresql+psycopg://u:p@localhost:5432/tradecheck",
        )

    with pytest.raises(ValidationError):
        Settings(
            APP_ENV="production",
            DEBUG=False,
            SECRET_KEY="a-very-strong-random-production-secret-key-min-64-chars-xyz",
            SIGNING_SECRET="b-very-strong-random-production-signing-key-min-64-chars-xyz",
            DATABASE_URL="sqlite:///./tradecheck_prod.db",
        )

    prod_ok = Settings(
        APP_ENV="production",
        DEBUG=False,
        SECRET_KEY="a-very-strong-random-production-secret-key-min-64-chars-xyz",
        SIGNING_SECRET="b-very-strong-random-production-signing-key-min-64-chars-xyz",
        DATABASE_URL="postgresql+psycopg://u:p@db.example.com:5432/tradecheck",
    )
    assert prod_ok.allow_dev_token_previews is False


def test_dev_token_previews_hidden_in_production(client, monkeypatch):
    from app.api.v1 import auth as auth_api

    monkeypatch.setattr(auth_api.settings, "APP_ENV", "production")
    res = client.post(
        "/api/v1/auth/register",
        json={
            "email": "prod_hide@example.com",
            "password": "Password123!",
            "full_name": "Prod Tester",
            "organisation_name": "Prod Shield Exports",
            "country": "India",
        },
    )
    assert res.status_code == 201
    assert res.json()["email_verification_token_preview"] is None

    forgot = client.post("/api/v1/auth/password-reset/request", json={"email": "prod_hide@example.com"})
    assert forgot.status_code == 200
    assert forgot.json().get("dev_reset_token_preview") is None


def test_path_traversal_blocked(client):
    with pytest.raises(HTTPException) as exc:
        read_private_document("../outside_secret.txt")
    assert exc.value.status_code == 403

    with pytest.raises(HTTPException) as exc_abs:
        read_private_document("/etc/passwd")
    assert exc_abs.value.status_code == 403

    rel_key = save_private_document("org_123", "tx_1", "doc_1", "sample.pdf", b"%PDF-1.4\nOK")
    assert read_private_document(rel_key).startswith(b"%PDF-1.4")


def test_csv_formula_injection_neutralized():
    assert _safe_csv_cell("=CMD|'/C calc'!A0").startswith("'=CMD")
    assert _safe_csv_cell("+SUM(A1:A2)").startswith("'+SUM")
    assert _safe_csv_cell("-2+3").startswith("'-2")
    assert _safe_csv_cell("@HYPERLINK()").startswith("'@")
    assert _safe_csv_cell("TC-2026-001") == "TC-2026-001"


def test_pdf_report_handles_xml_special_chars(db_session):
    org = Organisation(name="Alpha & <Beta> Exports", slug="alpha-beta-exports-xml", country="India", plan_tier="FREE")
    db_session.add(org)
    db_session.flush()

    tx = Transaction(
        organisation_id=org.id,
        reference_code="TC-XML-001",
        title="Steel & <Pipe> Shipment",
        trade_direction="export",
        buyer_name="Buyer <One> & Co",
        seller_name="Seller & Co",
        origin_country="India",
        destination_country="Germany",
        currency="USD",
        verification_status="action_required",
        risk_level="CRITICAL",
    )
    db_session.add(tx)
    db_session.flush()

    vjob = VerificationJob(
        organisation_id=org.id,
        transaction_id=tx.id,
        status="completed",
    )
    db_session.add(vjob)
    db_session.flush()

    finding = DiscrepancyFinding(
        organisation_id=org.id,
        transaction_id=tx.id,
        verification_job_id=vjob.id,
        category="Documentation inconsistency",
        severity="CRITICAL",
        match_status="confirmed_mismatch",
        title="Amount <script>alert(1)</script> & Differs",
        field_name="Total Amount",
        doc_a_name="Commercial Invoice",
        doc_a_value="<USD> 10,000",
        doc_b_name="Packing List",
        doc_b_value="USD & 9,000",
        reason="Mismatch with <untrusted> markup & symbols",
        why_it_matters="Bank refusal & compliance hold",
        evidence_location="Invoice <Page 1>",
        recommended_action="Fix amount & re-upload",
        rule_reference="XDOC-VAL-002",
    )
    db_session.add(finding)
    db_session.commit()

    report = generate_verification_pdf_report(db_session, tx, org, user_id=None)
    raw_pdf = read_private_document(report.storage_key)
    assert raw_pdf.startswith(b"%PDF-")


def test_transactions_invalid_sort_by_returns_200(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "sort_tester@example.com",
            "password": "Password123!",
            "full_name": "Sort Tester",
            "organisation_name": "Sort Test Org",
            "country": "India",
        },
    ).json()
    headers = {
        "Authorization": f"Bearer {reg['access_token']}",
        "X-Organisation-Id": reg["organisations"][0]["id"],
    }
    res = client.get("/api/v1/transactions?sort_by=__class__", headers=headers)
    assert res.status_code == 200

    tx_res = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "title": "Comments Regression",
            "trade_direction": "export",
            "buyer_name": "Buyer Co",
            "seller_name": "Sort Test Org",
            "origin_country": "India",
            "destination_country": "Germany",
            "currency": "USD",
        },
    )
    assert tx_res.status_code == 201
    comm_res = client.get(f"/api/v1/transactions/{tx_res.json()['id']}/comments", headers=headers)
    assert comm_res.status_code == 200
    assert comm_res.json() == []


def test_corrupt_pdf_triggers_unverified_review_guard(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "corrupt_pdf@example.com",
            "password": "Password123!",
            "full_name": "Corrupt Tester",
            "organisation_name": "Scan Guard Exports",
            "country": "India",
        },
    ).json()
    headers = {
        "Authorization": f"Bearer {reg['access_token']}",
        "X-Organisation-Id": reg["organisations"][0]["id"],
    }
    tx = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "title": "Unreadable PDF Check",
            "trade_direction": "export",
            "buyer_name": "Importer AG",
            "seller_name": "Scan Guard Exports",
            "origin_country": "India",
            "destination_country": "Germany",
            "currency": "USD",
        },
    ).json()

    up = client.post(
        f"/api/v1/transactions/{tx['id']}/documents",
        headers=headers,
        files={"files": ("broken_scan.pdf", b"%PDF-1.4\nnot-a-valid-xref-stream", "application/pdf")},
    )
    assert up.status_code == 201
    doc_item = up.json()["uploaded"][0]["document"]
    assert doc_item["processing_status"] == "failed"

    ver = client.post(f"/api/v1/transactions/{tx['id']}/verify", headers=headers)
    assert ver.status_code == 200
    assert ver.json()["risk_level"] != "LOW"
    assert ver.json()["verification_status"] != "verified_ready"

    findings = client.get(f"/api/v1/transactions/{tx['id']}/findings", headers=headers).json()
    assert any(f["severity"] == "UNVERIFIED" for f in findings)


def test_llm_schema_validation_and_grounding_guard(monkeypatch):
    src = "Commercial Invoice\nExporter: Bharat Precision Engineering Pvt Ltd\nTotal Amount: USD 48,500.00"
    ok_grounded, pg_ok, _ = extraction_svc._ground_ai_value("Bharat Precision Engineering Pvt Ltd", [(1, src, {})])
    bad_grounded, _, _ = extraction_svc._ground_ai_value("HALLUCINATED-AMOUNT-999999", [(1, src, {})])
    assert ok_grounded is True
    assert pg_ok == 1
    assert bad_grounded is False

    monkeypatch.setattr(extraction_svc.settings, "AI_DEFAULT_PROVIDER", "gemini")
    monkeypatch.setattr(extraction_svc.settings, "GEMINI_API_KEY", "fake-test-key")

    def fake_post_valid(url, headers=None, json=None, timeout=15.0):
        assert headers and headers.get("x-goog-api-key") == "fake-test-key"
        assert "key=" not in url
        return SimpleNamespace(
            status_code=200,
            json=lambda: {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": '{"exporter_name": "Bharat Precision Engineering Pvt Ltd", "lc_number": "HALLUCINATED-LC-999"}'
                                }
                            ]
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr(extraction_svc.httpx, "post", fake_post_valid)
    fields_out, provider, warn = extraction_svc._optional_ai_enrichment(src, "Commercial Invoice")
    assert provider == "gemini"
    assert warn is None
    assert fields_out["exporter_name"] == "Bharat Precision Engineering Pvt Ltd"

    monkeypatch.setattr(
        extraction_svc.httpx,
        "post",
        lambda *a, **kw: SimpleNamespace(
            status_code=200,
            json=lambda: {"candidates": [{"content": {"parts": [{"text": "NOT VALID JSON {["}]}}]},
        ),
    )
    fields_bad, provider_bad, warn_bad = extraction_svc._optional_ai_enrichment(src, "Commercial Invoice")
    assert fields_bad == {}
    assert provider_bad == "deterministic"
    assert warn_bad is not None


def test_inr_symbol_and_lc_expiry_currency_checks(db_session):
    status, _ = _compare_text("currency", "₹", "INR", "", "")
    assert status == "exact_match"

    org = Organisation(name="LC Verify Org", slug="lc-verify-org", country="India", plan_tier="FREE")
    db_session.add(org)
    db_session.flush()

    tx = Transaction(
        organisation_id=org.id,
        reference_code="TC-LC-CHK",
        title="LC Expiry & Currency Mismatch Test",
        trade_direction="export",
        buyer_name="Global Buyer LLC",
        seller_name="LC Verify Org",
        origin_country="India",
        destination_country="UAE",
        currency="USD",
    )
    db_session.add(tx)
    db_session.flush()

    lc_doc = Document(
        organisation_id=org.id,
        transaction_id=tx.id,
        filename="lc.pdf",
        mime_type="application/pdf",
        file_size_bytes=1200,
        sha256_hash="a" * 64,
        storage_key="local/lc.pdf",
        category="Letter of Credit",
        processing_status="completed",
    )
    inv_doc = Document(
        organisation_id=org.id,
        transaction_id=tx.id,
        filename="inv.pdf",
        mime_type="application/pdf",
        file_size_bytes=1200,
        sha256_hash="b" * 64,
        storage_key="local/inv.pdf",
        category="Commercial Invoice",
        processing_status="completed",
    )
    db_session.add_all([lc_doc, inv_doc])
    db_session.flush()

    db_session.add_all([
        ExtractedField(organisation_id=org.id, transaction_id=tx.id, document_id=lc_doc.id, field_group="financial", field_key="currency", field_label="Currency", original_value="USD"),
        ExtractedField(organisation_id=org.id, transaction_id=tx.id, document_id=lc_doc.id, field_group="financial", field_key="total_amount", field_label="Total Amount", original_value="50000"),
        ExtractedField(organisation_id=org.id, transaction_id=tx.id, document_id=lc_doc.id, field_group="financial", field_key="lc_expiry_date", field_label="LC Expiry Date", original_value="2026-01-10"),
        ExtractedField(organisation_id=org.id, transaction_id=tx.id, document_id=inv_doc.id, field_group="financial", field_key="currency", field_label="Currency", original_value="EUR"),
        ExtractedField(organisation_id=org.id, transaction_id=tx.id, document_id=inv_doc.id, field_group="financial", field_key="total_amount", field_label="Total Amount", original_value="45000"),
        ExtractedField(organisation_id=org.id, transaction_id=tx.id, document_id=inv_doc.id, field_group="commercial", field_key="invoice_date", field_label="Invoice Date", original_value="2026-01-18"),
    ])
    db_session.commit()

    job = run_transaction_verification(db_session, tx, org)
    assert job.status == "completed"
    assert tx.risk_level == "CRITICAL"

    lc_rec = db_session.query(LCRecord).filter(LCRecord.transaction_id == tx.id).first()
    assert lc_rec is not None
    checks_by_id = {c["check_id"]: c for c in lc_rec.checklist_results}
    assert checks_by_id["LC-CHK-CURRENCY"]["status"] == "fail"
    assert checks_by_id["LC-CHK-EXPIRY"]["status"] == "fail"
