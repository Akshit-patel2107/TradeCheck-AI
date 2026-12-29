from fastapi import APIRouter

from app.api.v1 import (
    admin,
    analytics,
    auth,
    collaboration,
    copilot,
    counterparties,
    demo,
    discrepancies,
    documents,
    finance,
    logistics,
    musafir,
    operations,
    opportunity_map,
    organisations,
    reports,
    trade_intel,
    trade_workspace,
    transactions,
    verification,
)

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(organisations.router)
api_router.include_router(transactions.router)
api_router.include_router(documents.router)
api_router.include_router(verification.router)
api_router.include_router(discrepancies.router)
api_router.include_router(copilot.router)
api_router.include_router(reports.router)
api_router.include_router(analytics.router)
api_router.include_router(collaboration.router)
api_router.include_router(admin.router)
api_router.include_router(demo.router)
api_router.include_router(trade_intel.router)
api_router.include_router(counterparties.router)
api_router.include_router(logistics.router)
api_router.include_router(finance.router)
api_router.include_router(operations.router)
api_router.include_router(musafir.router)
api_router.include_router(opportunity_map.router)
api_router.include_router(trade_workspace.router)
