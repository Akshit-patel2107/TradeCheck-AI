# TradeCheck AI — REST API Reference

Base URL: `/api/v1` (Interactive Swagger UI served at `/docs` on the FastAPI backend).

All protected endpoints require:
- `Authorization: Bearer <access_token>`
- Optional `X-Organisation-Id: <org_uuid>` (defaults to user's primary active organisation; membership is verified on every call).

## Endpoint Groups

| Group | Endpoints | Purpose |
|---|---|---|
| **Auth** | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me`, `POST /auth/verify-email`, `POST /auth/password-reset/request`, `POST /auth/password-reset/confirm`, `POST /auth/demo-request` | Account lifecycle, JWT tokens, public demo requests |
| **Organisations** | `GET /organisations`, `POST /organisations`, `GET /organisations/current`, `GET /organisations/members`, `POST /organisations/invite`, `POST /organisations/invitations/{token}/accept`, `PATCH /organisations/members/{member_id}/role` | Multi-tenant org management & 6-role RBAC |
| **Transactions** | `GET /transactions`, `POST /transactions`, `GET /transactions/{id}`, `PATCH /transactions/{id}`, `DELETE /transactions/{id}` | Searchable/sortable trade transaction workspaces |
| **Documents & Extraction** | `GET /documents`, `GET /transactions/{id}/documents`, `POST /transactions/{id}/documents`, `GET /documents/signed/{id}`, `GET /documents/{id}/details`, `PATCH /documents/{id}/category`, `POST /documents/{id}/retry`, `PATCH /extracted-fields/{id}`, `DELETE /documents/{id}` | Multi-file upload, magic-byte check, signed URL preview, extraction details, immutable field correction |
| **Verification, LC & EXIM** | `POST /transactions/{id}/verify`, `GET /transactions/{id}/findings`, `GET /transactions/{id}/lc`, `GET /lc-records`, `GET /transactions/{id}/compliance`, `GET /compliance/checks` | Cross-doc comparator, LC consistency checklist, India EXIM compliance checks |
| **Discrepancies & Corrections** | `GET /discrepancies`, `PATCH /corrections/{task_id}` | 7-state human review & resolution workflow |
| **AI Copilot** | `POST /transactions/{id}/copilot` | Transaction-scoped RAG assistant |
| **Reports** | `GET /reports`, `POST /transactions/{id}/reports`, `GET /reports/{id}/download` | ReportLab PDF generation & signed download |
| **Analytics** | `GET /analytics/overview`, `GET /analytics/export.csv`, `GET /analytics/export.pdf` | Real DB aggregations & exports |
| **Collaboration** | `GET /transactions/{id}/comments`, `POST /transactions/{id}/comments`, `GET /notifications`, `PATCH /notifications/{id}/read` | Internal notes & review notifications |
| **Admin** | `GET /admin/rules`, `POST /admin/rules`, `PATCH /admin/rules/{version_id}/verify`, `GET /admin/overview` | Regulatory rule governance, integrations, jobs, audit logs |
| **Demo** | `POST /demo/seed`, `GET /demo/public-showcase` | Clearly labelled synthetic India→Germany demonstration workspace |
