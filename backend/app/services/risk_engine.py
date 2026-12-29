from datetime import datetime, timezone
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.models import (
    CorrectionTask,
    DiscrepancyFinding,
    Document,
    LCRecord,
    OperationalTask,
    RiskAlert,
    Shipment,
    ShipmentDeadline,
    Transaction,
)


def _score_to_level(score: int) -> str:
    if score >= 75:
        return "CRITICAL"
    if score >= 50:
        return "HIGH"
    if score >= 25:
        return "MEDIUM"
    return "LOW"


def compute_trade_risk_score(db: Session, tx: Transaction) -> Dict[str, Any]:
    """
    Upgrade 3: Trade Risk Score Engine.
    Documented, deterministic 3-dimension risk model separating:
      1. LC Feasibility Risk (pre-shipment operational & clause complexity)
      2. Documentation Discrepancy Risk (actual verified mismatches & unresolved findings)
      3. Deadline & Operational Risk (countdowns, overdue milestones, shipment delays, open risk alerts)
    Updates dynamically whenever documents, findings, tasks, or deadlines are resolved.
    """
    lc_rec = db.query(LCRecord).filter(LCRecord.transaction_id == tx.id).first()
    findings = db.query(DiscrepancyFinding).filter(DiscrepancyFinding.transaction_id == tx.id).all()
    tasks = {t.finding_id: t for t in db.query(CorrectionTask).filter(CorrectionTask.transaction_id == tx.id).all()}
    docs = db.query(Document).filter(Document.transaction_id == tx.id, Document.deleted_at.is_(None)).all()
    deadlines = db.query(ShipmentDeadline).filter(ShipmentDeadline.transaction_id == tx.id).all()
    shipments = db.query(Shipment).filter(Shipment.transaction_id == tx.id).all()
    op_tasks = db.query(OperationalTask).filter(
        OperationalTask.organisation_id == tx.organisation_id,
        OperationalTask.linked_entity_id == tx.id,
        OperationalTask.status != "resolved",
    ).count()
    risk_alerts = db.query(RiskAlert).filter(
        RiskAlert.organisation_id == tx.organisation_id,
        RiskAlert.linked_entity_id == tx.id,
        RiskAlert.status == "open",
    ).all()

    # 1. LC Feasibility Risk (0-100)
    lc_points = 0
    lc_drivers: List[Dict[str, Any]] = []
    if not lc_rec:
        lc_points = 10
        lc_drivers.append({"label": "No Letter of Credit attached (open-account / non-LC trade assumed)", "points": 10, "kind": "estimated"})
    else:
        for f in (lc_rec.feasibility_findings or []):
            sev = str(f.get("severity", "LOW")).upper()
            pts = {"CRITICAL": 35, "HIGH": 20, "MEDIUM": 10, "LOW": 4}.get(sev, 5)
            lc_points += pts
            lc_drivers.append({"label": f.get("issue_title", "LC clause check"), "severity": sev, "points": pts, "kind": "pre_shipment_feasibility"})
        for chk in (lc_rec.checklist_results or []):
            if chk.get("status") == "fail":
                lc_points += 25
                lc_drivers.append({"label": f"Failed LC check: {chk.get('title')}", "severity": "CRITICAL", "points": 25, "kind": "verified_lc_conflict"})
            elif chk.get("status") == "warning":
                lc_points += 10
                lc_drivers.append({"label": f"Warning LC check: {chk.get('title')}", "severity": "MEDIUM", "points": 10, "kind": "estimated"})

    lc_score = min(100, lc_points)

    # 2. Documentation Discrepancy Risk (0-100) - reduces dynamically as tasks resolve
    doc_points = 0
    doc_drivers: List[Dict[str, Any]] = []
    unresolved_count = 0
    resolved_count = 0
    unverified_count = 0

    if not docs:
        doc_points = 40
        doc_drivers.append({"label": "No trade documents uploaded yet for cross-verification", "severity": "HIGH", "points": 40, "kind": "estimated"})
    else:
        for f in findings:
            t = tasks.get(f.id)
            if t and t.status in {"resolved", "rejected"}:
                resolved_count += 1
                continue
            unresolved_count += 1
            if f.severity == "UNVERIFIED" or f.match_status == "unable_to_verify":
                unverified_count += 1
                pts = 8
            else:
                pts = {"CRITICAL": 32, "HIGH": 18, "MEDIUM": 9, "LOW": 4}.get(f.severity, 6)
            doc_points += pts
            doc_drivers.append({
                "label": f.title,
                "code": f.discrepancy_code,
                "severity": f.severity,
                "points": pts,
                "kind": "unverified" if f.severity == "UNVERIFIED" else "verified_discrepancy",
            })

    doc_score = min(100, doc_points)

    # 3. Deadline & Operational Risk (0-100)
    ops_points = 0
    ops_drivers: List[Dict[str, Any]] = []
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    for dl in deadlines:
        if dl.status == "completed":
            continue
        try:
            due = datetime.strptime(dl.due_date[:10], "%Y-%m-%d")
            days_left = (due - now).days
            if days_left < 0:
                ops_points += 35
                ops_drivers.append({"label": f"Overdue deadline: {dl.title} ({abs(days_left)}d past)", "severity": "CRITICAL", "points": 35, "kind": "verified_deadline"})
            elif days_left <= 3:
                ops_points += 20
                ops_drivers.append({"label": f"Urgent deadline ({days_left}d): {dl.title}", "severity": "HIGH", "points": 20, "kind": "estimated"})
            elif days_left <= 7:
                ops_points += 10
                ops_drivers.append({"label": f"Upcoming deadline ({days_left}d): {dl.title}", "severity": "MEDIUM", "points": 10, "kind": "estimated"})
        except ValueError:
            pass
        if dl.requires_confirmation and not dl.confirmed_at:
            ops_points += 8
            ops_drivers.append({"label": f"Unconfirmed deadline calculation: {dl.title}", "severity": "MEDIUM", "points": 8, "kind": "estimated"})

    for s in shipments:
        if s.status == "delayed":
            ops_points += 25
            ops_drivers.append({"label": f"Shipment {s.shipment_reference} flagged delayed", "severity": "HIGH", "points": 25, "kind": "verified_operational"})

    for ra in risk_alerts:
        pts = {"CRITICAL": 25, "HIGH": 15, "MEDIUM": 8, "LOW": 3}.get(ra.severity, 8)
        ops_points += pts
        ops_drivers.append({"label": f"Open Risk Alert: {ra.title}", "severity": ra.severity, "points": pts, "kind": ra.claim_type})

    if op_tasks > 0:
        pts = min(20, op_tasks * 6)
        ops_points += pts
        ops_drivers.append({"label": f"{op_tasks} open operational task(s)", "severity": "MEDIUM", "points": pts, "kind": "verified_operational"})

    ops_score = min(100, ops_points)

    # Weighted composite (Documentation 45%, LC Feasibility 30%, Deadline & Operational 25%)
    overall_score = round(doc_score * 0.45 + lc_score * 0.30 + ops_score * 0.25)

    return {
        "transaction_id": tx.id,
        "overall_score": overall_score,
        "overall_level": _score_to_level(overall_score),
        "dimensions": {
            "lc_feasibility_risk": {
                "score": lc_score,
                "level": _score_to_level(lc_score),
                "weight_pct": 30,
                "basis": "Pre-shipment LC complexity clauses, buffer days, certificate lead times, and LC ceiling checks.",
                "drivers": lc_drivers,
            },
            "documentation_discrepancy_risk": {
                "score": doc_score,
                "level": _score_to_level(doc_score),
                "weight_pct": 45,
                "basis": f"{unresolved_count} active unresolved finding(s) ({unverified_count} unverified), {resolved_count} resolved.",
                "drivers": doc_drivers,
            },
            "deadline_operational_risk": {
                "score": ops_score,
                "level": _score_to_level(ops_score),
                "weight_pct": 25,
                "basis": "Active shipment timelines, LC presentation/expiry proximity, carrier delays, and open operational alerts.",
                "drivers": ops_drivers,
            },
        },
        "summary": {
            "documents_count": len(docs),
            "unresolved_findings": unresolved_count,
            "resolved_findings": resolved_count,
            "unverified_findings": unverified_count,
        },
        "methodology_note": (
            "Weighted deterministic score: 45% Unresolved Discrepancy Risk + 30% LC Pre-Shipment Feasibility + 25% Deadline/Operational Exposure. "
            "Scores drop dynamically as findings and deadlines are marked resolved; estimated risks are explicitly separated from confirmed document discrepancies."
        ),
    }
