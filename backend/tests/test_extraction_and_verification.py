import io
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas


def _make_pdf(lines: list[str]) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    y = 780
    for line in lines:
        c.drawString(48, y, line)
        y -= 18
    c.save()
    return buf.getvalue()


def test_end_to_end_upload_extraction_verification_and_corrections(client):
    reg = client.post("/api/v1/auth/register", json={
        "email": "compliance@eximhouse.in",
        "full_name": "Vikram Rao",
        "password": "SecurePass!789",
        "organisation_name": "EximHouse Global Pvt Ltd",
        "country": "India",
        "iec_code": "AAACE9876K",
    })
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    org_id = reg.json()["organisations"][0]["id"]
    headers = {"Authorization": f"Bearer {token}", "X-Organisation-Id": org_id}

    # Seed synthetic demo workspace and verify real extraction & findings
    demo_res = client.post("/api/v1/demo/seed", headers=headers)
    assert demo_res.status_code == 200
    demo_tx_id = demo_res.json()["transaction_id"]

    findings_res = client.get(f"/api/v1/transactions/{demo_tx_id}/findings", headers=headers)
    assert findings_res.status_code == 200
    findings = findings_res.json()
    assert len(findings) >= 3
    titles = " | ".join(f["title"] for f in findings)
    assert "Quantity" in titles
    assert "Port of Discharge" in titles

    # Create real non-demo transaction and upload 2 PDFs with intentional discrepancy
    tx = client.post("/api/v1/transactions", headers=headers, json={
        "title": "Cotton Yarn Export — Surat to Antwerp",
        "trade_direction": "export",
        "buyer_name": "Flanders Textiles NV",
        "seller_name": "Surat Spinning Mills Ltd",
        "origin_country": "India",
        "destination_country": "Belgium",
        "currency": "USD",
        "declared_value": 32000.0,
        "incoterms": "FOB",
    }).json()
    tx_id = tx["id"]

    inv_pdf = _make_pdf([
        "COMMERCIAL INVOICE",
        "Invoice No: INV-SSM-2026-101",
        "Invoice Date: 2026-12-01",
        "Exporter: Surat Spinning Mills Ltd",
        "IEC Code: AAACS5512D",
        "Importer: Flanders Textiles NV",
        "Currency: USD",
        "Product Description: Combed Cotton Yarn 40s",
        "HS Code: 52052410",
        "Total Quantity: 2000 units",
        "Total Invoice Amount: USD 32000.00",
        "Total Packages: 80 cartons",
        "Port of Loading: Mundra, India",
        "Port of Discharge: Antwerp, Belgium",
        "Payment Terms: 60 days D/A",
    ])
    pl_pdf = _make_pdf([
        "PACKING LIST",
        "Exporter: Surat Spinning Mills Ltd",
        "Consignee: Flanders Textiles NV",
        "Product Description: Combed Cotton Yarn 40s",
        "HS Code: 52052410",
        "Total Quantity: 1920 units",
        "Total Packages: 76 cartons",
        "Gross Weight: 4800 kg",
    ])

    up = client.post(
        f"/api/v1/transactions/{tx_id}/documents",
        headers=headers,
        files=[
            ("files", ("invoice_101.pdf", inv_pdf, "application/pdf")),
            ("files", ("packing_list_101.pdf", pl_pdf, "application/pdf")),
        ],
    )
    assert up.status_code == 201, up.text
    uploaded = up.json()["uploaded"]
    assert len(uploaded) == 2
    inv_doc_id = uploaded[0]["document"]["id"]

    # Duplicate upload detection check
    dup = client.post(
        f"/api/v1/transactions/{tx_id}/documents",
        headers=headers,
        files=[("files", ("invoice_101_copy.pdf", inv_pdf, "application/pdf"))],
    )
    assert dup.status_code == 201
    assert dup.json()["uploaded"][0]["duplicate"] is True

    # Manual field correction preserves original_value
    details = client.get(f"/api/v1/documents/{inv_doc_id}/details", headers=headers).json()
    qty_field = next(f for f in details["fields"] if f["field_key"] == "quantity")
    corr = client.patch(
        f"/api/v1/extracted-fields/{qty_field['id']}",
        headers=headers,
        json={"corrected_value": "2000 units"},
    )
    assert corr.status_code == 200
    assert corr.json()["original_value"] != ""
    assert corr.json()["corrected_value"] == "2000 units"

    # Run verification & assert findings
    ver = client.post(f"/api/v1/transactions/{tx_id}/verify", headers=headers)
    assert ver.status_code == 200
    f_list = client.get(f"/api/v1/transactions/{tx_id}/findings", headers=headers).json()
    assert any("Quantity" in f["title"] for f in f_list)

    # Update correction task workflow status
    task_id = f_list[0]["correction_task"]["id"]
    upd_task = client.patch(
        f"/api/v1/corrections/{task_id}",
        headers=headers,
        json={"status": "under_review", "resolution_notes": "Checking warehouse dispatch tally."},
    )
    assert upd_task.status_code == 200
    assert upd_task.json()["status"] == "under_review"

    # EXIM compliance checks present
    exim = client.get(f"/api/v1/transactions/{tx_id}/compliance", headers=headers).json()
    assert len(exim) >= 4
    assert any(c["rule_code"] == "IN-DGFT-IEC-001" and c["status"] == "pass" for c in exim)
