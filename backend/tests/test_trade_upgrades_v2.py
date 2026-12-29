from datetime import date, timedelta
import io
from reportlab.pdfgen import canvas


def _make_pdf_bytes(lines: list[str]) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    y = 780
    for ln in lines:
        c.drawString(50, y, ln)
        y -= 18
    c.save()
    return buf.getvalue()


def _register(client, email: str, org_name: str):
    r = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "full_name": "Test Exporter",
            "password": "StrongPassword!123",
            "organisation_name": org_name,
            "country": "India",
            "iec_code": "AAACT1234F",
        },
    )
    assert r.status_code == 201, r.text
    d = r.json()
    return {
        "Authorization": f"Bearer {d['access_token']}",
        "X-Organisation-Id": d["organisations"][0]["id"],
    }


def test_upgrades_1_to_14_and_musafir_live_endpoints(client):
    hdr = _register(client, "v2_upgrade@tradecheck.in", "Bharat Precision Exports")

    # Create transaction
    tx_res = client.post(
        "/api/v1/transactions",
        headers=hdr,
        json={
            "title": "Germany Forgings LC Consignment",
            "trade_direction": "export",
            "buyer_name": "Rheinland Maschinen GmbH",
            "seller_name": "Bharat Precision Exports",
            "origin_country": "India",
            "destination_country": "Germany",
            "currency": "USD",
            "declared_value": 52000.0,
            "incoterms": "CIF",
            "port_of_loading": "Nhava Sheva",
            "port_of_discharge": "Hamburg",
        },
    )
    assert tx_res.status_code == 201
    tx_id = tx_res.json()["id"]

    # Upload LC + Commercial Invoice + Packing List + B/L with intentional discrepancy
    latest_ship = (date.today() + timedelta(days=5)).isoformat()
    expiry_dt = (date.today() + timedelta(days=12)).isoformat()
    actual_ship = (date.today() + timedelta(days=8)).isoformat()

    lc_pdf = _make_pdf_bytes([
        "IRREVOCABLE LETTER OF CREDIT",
        "LC Number: LC-DE-88912",
        "Issuing Bank: Deutsche Bank AG Frankfurt",
        "Advising Bank: HDFC Bank Mumbai",
        "Exporter: Bharat Precision Exports",
        "Importer: Rheinland Maschinen GmbH",
        "Currency: USD",
        "Total Amount: USD 50000.00",
        f"Latest Shipment Date: {latest_ship}",
        f"LC Expiry Date: {expiry_dt}",
        "Expiry Place: Frankfurt, Germany",
        "Presentation Period: 7 days",
        "Partial Shipments: Prohibited",
        "Transshipment: Not Allowed",
        "Port of Loading: Nhava Sheva",
        "Port of Discharge: Hamburg",
        "Required Documents: Commercial Invoice, Packing List, Bill of Lading, Inspection Certificate",
        "Special Conditions: All documents must cite PO-7721",
    ])
    inv_pdf = _make_pdf_bytes([
        "COMMERCIAL INVOICE INV-2026-01",
        "Exporter: Bharat Precision Exports",
        "Importer: Rheinland Maschinen GmbH",
        "Currency: USD",
        "Total Amount: USD 52000.00",
        "Quantity: 1000",
        "Package Count: 40",
        "HS Code: 73072100",
        "IEC: AAACT1234F",
        "Port of Loading: Nhava Sheva",
        "Port of Discharge: Hamburg",
    ])
    pl_pdf = _make_pdf_bytes([
        "PACKING LIST PL-2026-01",
        "Exporter: Bharat Precision Exports",
        "Importer: Rheinland Maschinen GmbH",
        "Quantity: 950",
        "Package Count: 40",
        "Gross Weight: 4800 kg",
        "HS Code: 73072100",
    ])
    bl_pdf = _make_pdf_bytes([
        "BILL OF LADING BL-99210",
        "Shipper: Bharat Precision Exports",
        "Consignee: Rheinland Maschinen GmbH",
        "Package Count: 40",
        "Port of Loading: Nhava Sheva",
        "Port of Discharge: Rotterdam",
        f"On-Board Date: {actual_ship}",
    ])

    up = client.post(
        f"/api/v1/transactions/{tx_id}/documents",
        headers=hdr,
        files=[
            ("files", ("lc_88912.pdf", lc_pdf, "application/pdf")),
            ("files", ("commercial_invoice.pdf", inv_pdf, "application/pdf")),
            ("files", ("packing_list.pdf", pl_pdf, "application/pdf")),
            ("files", ("bill_of_lading.pdf", bl_pdf, "application/pdf")),
        ],
    )
    assert up.status_code == 201, up.text
    assert len(up.json()["uploaded"]) == 4

    # Run verification
    ver = client.post(f"/api/v1/transactions/{tx_id}/verify", headers=hdr)
    assert ver.status_code == 200, ver.text
    assert ver.json()["summary"]["total_findings"] >= 3

    # Check Upgrade 1: Extended LC fields & Pre-shipment feasibility
    lc = client.get(f"/api/v1/transactions/{tx_id}/lc", headers=hdr)
    assert lc.status_code == 200
    rec = lc.json()["lc_record"]
    assert rec["advising_bank"]
    assert rec["presentation_period_days"] == 7
    assert len(rec["feasibility_findings"]) >= 3
    assert any(f["risk_kind"] == "pre_shipment_feasibility" for f in rec["feasibility_findings"])

    # Edit LC field & re-evaluate
    lc_patch = client.patch(
        f"/api/v1/transactions/{tx_id}/lc",
        headers=hdr,
        json={"expiry_place": "Mumbai Counter", "tolerance_pct": 10.0},
    )
    assert lc_patch.status_code == 200
    assert lc_patch.json()["lc_record"]["expiry_place"] == "Mumbai Counter"

    # Generate LC Amendment Draft (human-reviewed only)
    am_res = client.post(
        f"/api/v1/transactions/{tx_id}/lc/amendments",
        headers=hdr,
        json={"issues": [{"title": "Port of Discharge & Latest Shipment Extension", "reason": "Vessel routing via Rotterdam"}]},
    )
    assert am_res.status_code == 201
    am_id = am_res.json()[0]["id"]
    assert am_res.json()[0]["status"] == "draft"
    am_up = client.patch(f"/api/v1/lc/amendments/{am_id}", headers=hdr, json={"status": "approved"})
    assert am_up.status_code == 200
    assert am_up.json()["status"] == "approved"

    # Upgrade 2: Comparison matrix & finding codes
    findings = client.get(f"/api/v1/transactions/{tx_id}/findings", headers=hdr).json()
    assert any((f.get("discrepancy_code") or "").startswith("TC-DISC-") for f in findings)
    mat = client.get(f"/api/v1/transactions/{tx_id}/comparison-matrix", headers=hdr)
    assert mat.status_code == 200
    assert len(mat.json()["rows"]) >= 4

    # Upgrade 3 & 7: Dynamic risk score + Correction drafts update
    rs_before = client.get(f"/api/v1/transactions/{tx_id}/risk-score", headers=hdr).json()
    assert rs_before["overall_score"] > 0
    drafts = client.get(f"/api/v1/transactions/{tx_id}/correction-drafts", headers=hdr).json()
    assert len(drafts) >= 1
    draft_up = client.patch(
        f"/api/v1/correction-drafts/{drafts[0]['id']}",
        headers=hdr,
        json={"edited_value": "Hamburg", "status": "approved"},
    )
    assert draft_up.status_code == 200

    # Resolve one task and verify documentation risk drops
    task_id = findings[0]["correction_task"]["id"]
    client.patch(f"/api/v1/corrections/{task_id}", headers=hdr, json={"status": "resolved"})
    rs_after = client.get(f"/api/v1/transactions/{tx_id}/risk-score", headers=hdr).json()
    assert rs_after["dimensions"]["documentation_discrepancy_risk"]["score"] <= rs_before["dimensions"]["documentation_discrepancy_risk"]["score"]

    # Upgrade 4: Deadlines
    dls = client.get(f"/api/v1/transactions/{tx_id}/deadlines", headers=hdr).json()
    assert len(dls) >= 2
    cust_dl = client.post(
        f"/api/v1/transactions/{tx_id}/deadlines",
        headers=hdr,
        json={"deadline_type": "inspection", "title": "SGS Pre-Shipment Check", "due_date": (date.today() + timedelta(days=3)).isoformat()},
    )
    assert cust_dl.status_code == 201

    # Upgrade 6: Trade Communication Centre
    comm = client.post(
        "/api/v1/communications/generate",
        headers=hdr,
        json={
            "transaction_id": tx_id,
            "template_type": "bl_draft_correction",
            "recipient_role": "freight_forwarder",
            "tone": "formal",
            "language": "en",
        },
    )
    assert comm.status_code == 200
    assert "Hamburg" in comm.json()["body"] or "Rotterdam" in comm.json()["body"]

    # Upgrade 8 & 9: Archive / Reopen + 6 Report Types + Corrected Draft PDF
    arch = client.post(f"/api/v1/transactions/{tx_id}/archive", headers=hdr)
    assert arch.status_code == 200 and arch.json()["is_archived"] is True
    reopen = client.post(f"/api/v1/transactions/{tx_id}/reopen", headers=hdr)
    assert reopen.status_code == 200 and reopen.json()["is_archived"] is False

    for rtype in ["lc_feasibility", "pre_shipment_risk", "verification_report", "discrepancy_report", "shipment_readiness", "final_review", "corrected_draft"]:
        rep = client.post(f"/api/v1/transactions/{tx_id}/reports", headers=hdr, json={"report_type": rtype})
        assert rep.status_code == 201, rep.text
        assert rep.json()["report_type"] == rtype

    # Upgrade 10: Dashboard Intelligence Feed
    feed = client.get("/api/v1/analytics/intelligence-feed", headers=hdr)
    assert feed.status_code == 200
    assert feed.json()["counts"]["lcs_under_review"] >= 1
    assert len(feed.json()["attention_required"]) >= 1

    # MUSAFIR Ask Your Documents & Gemini Live Token contract (no secret leakage)
    ask = client.post(
        "/api/v1/musafir/ask-documents",
        headers=hdr,
        json={"question": "What discrepancies exist between LC and Bill of Lading?", "transaction_id": tx_id},
    )
    assert ask.status_code == 200
    assert "answer" in ask.json()

    tok = client.post("/api/v1/musafir/gemini-live/token", headers=hdr, json={"transaction_id": tx_id})
    assert tok.status_code == 200
    assert "GEMINI_API_KEY" not in str(tok.json())
    assert "ephemeral_token" in tok.json() or "live_available" in tok.json()
