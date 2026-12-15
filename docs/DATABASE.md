# Database Setup & PostgreSQL / Supabase Migration Guide

## 1. Schema Overview

The schema is managed via SQLAlchemy 2.x models (`backend/app/models/models.py`) and Alembic migrations (`backend/alembic/versions/`).

Key tables:
- **Identity & Tenancy**: `users`, `organisations`, `organisation_members`, `invitations`
- **Trade & Documents**: `transactions`, `trade_parties`, `documents`, `document_pages`, `extracted_fields`, `extraction_jobs`
- **Verification & Compliance**: `verification_jobs`, `verification_rules`, `rule_versions`, `discrepancy_findings`, `correction_tasks`, `lc_records`, `compliance_checks`
- **Outputs & Governance**: `reports`, `comments`, `notifications`, `audit_logs`, `subscriptions`, `usage_records`, `integrations`, `feature_flags`, `demo_requests`

## 2. Applying to PostgreSQL / Supabase

1. Set `DATABASE_URL` in `backend/.env`:
   ```env
   DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@db.YOUR_REF.supabase.co:5432/postgres?sslmode=require"
   ```
2. Run Alembic migrations:
   ```powershell
   cd backend
   .\.venv\Scripts\alembic.exe upgrade head
   ```
3. Apply Row Level Security (RLS) policies in Supabase SQL Editor:
   - Execute `database/supabase_rls.sql`.
   - Every multi-tenant table enforces `public.is_org_member(organisation_id)` using `SECURITY INVOKER` and `TO authenticated`.
