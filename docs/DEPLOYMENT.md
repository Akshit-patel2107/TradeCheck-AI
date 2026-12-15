# Production Deployment Guide

## Recommended Topology

- **Frontend**: Vercel (root directory: `frontend`, build command: `npm run build`)
- **Backend**: Render / Fly.io / AWS ECS / Cloud Run (root directory: `backend`, start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`)
- **Database**: Supabase PostgreSQL (with `database/supabase_rls.sql` applied)
- **Storage**: Private Supabase Storage or AWS S3 bucket (`STORAGE_BACKEND=s3` / `supabase`) — never expose raw documents via public buckets.

## Required Production Environment Variables

- `SECRET_KEY` (64+ random bytes)
- `SIGNING_SECRET` (separate 64+ random bytes for signed document/report URLs)
- `DATABASE_URL` (PostgreSQL SSL connection string)
- `CORS_ORIGINS` (exact production frontend origin, e.g. `https://app.tradecheck.ai`)
- `NEXT_PUBLIC_API_URL` (backend `/api/v1` HTTPS URL)

## Pre-Launch Checklist

1. Replace all development secrets in `.env`.
2. Run `alembic upgrade head` against production PostgreSQL.
3. Apply `database/supabase_rls.sql`.
4. Verify `/health` returns `{"status": "ok"}`.
5. Run backend `pytest -v` and frontend `npm run build` in CI.
