# TradeCheck AI — Production Deployment Guide

Recommended production topology:
- **Frontend:** Vercel (`frontend/` Next.js App Router)
- **Backend API & Document Engine:** Render (`backend/` FastAPI via `render.yaml`, or Railway / Cloud Run)
- **Database & Private Object Storage:** Supabase PostgreSQL + Supabase Storage (`STORAGE_BACKEND=supabase`) or AWS S3 (`STORAGE_BACKEND=s3`)

---

## 1. Database & Private Object Storage (Supabase)

1. Create a Supabase project and copy the **Transaction / Session Pooler or Direct Postgres connection string** (ensure SSL is enabled: `?sslmode=require`).
2. Format `DATABASE_URL` for SQLAlchemy:
   ```text
   postgresql+psycopg://postgres:<PASSWORD>@<HOST>:5432/postgres?sslmode=require
   ```
3. In Supabase Storage, create a **private bucket** named `trade-documents` (public access OFF).
4. Record `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the backend service. Never expose `SUPABASE_SERVICE_ROLE_KEY` to Vercel or `NEXT_PUBLIC_*` variables.

---

## 2. Backend Deployment (Render / `render.yaml`)

The repository root includes [`render.yaml`](./render.yaml), configured with:
- Build: `pip install -r requirements.txt`
- Pre-deploy migration: `alembic upgrade head`
- Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Healthcheck: `/health`

Set these **server-only** environment variables in Render:

| Variable | Value / Source |
|---|---|
| `APP_ENV` | `production` |
| `DEBUG` | `false` |
| `DATABASE_URL` | PostgreSQL SSL URI |
| `SECRET_KEY` | Auto-generated >= 64 chars random secret |
| `SIGNING_SECRET` | Auto-generated >= 64 chars HMAC secret |
| `STORAGE_BACKEND` | `supabase` (or `s3`) |
| `SUPABASE_URL` | Your Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase Service Role Key |
| `SUPABASE_STORAGE_BUCKET` | `trade-documents` |
| `AI_DEFAULT_PROVIDER` | `gemini` |
| `GEMINI_API_KEY` | Your live Gemini API key (server-side only) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `GEMINI_LIVE_MODEL` | `gemini-2.5-flash-native-audio-latest` |
| `CORS_ORIGINS` | `https://your-domain.com,https://your-app.vercel.app` |
| `FRONTEND_APP_URL` | `https://your-domain.com` |
| `AVATAR_PROVIDER` | `stork_live` |
| `STORK_DEFAULT_AVATAR` | `a` |
| `STORK_SITE_KEY` | Free site key from `stork.ai/dashboard/live` bound to your production domain |

---

## 3. Frontend Deployment (Vercel)

1. Import the repository in Vercel and set **Root Directory** to `frontend`.
2. [`frontend/vercel.json`](./frontend/vercel.json) is preconfigured (`npm install` / `npm run build`).
3. Configure Vercel Environment Variables:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://<your-render-backend>.onrender.com/api/v1` |
| `NEXT_PUBLIC_APP_URL` | `https://your-domain.com` |
| `NEXT_PUBLIC_AVATAR_PROVIDER` | `stork_live` |
| `NEXT_PUBLIC_STORK_AVATAR` | `a` |
| `NEXT_PUBLIC_STORK_SITE_KEY` | Domain-scoped Stork Live site key (`stork.ai/dashboard/live`) |

> Note: On `localhost`, `stork-live` works without a site key. For any public domain, register the domain at Stork Live (`stork.ai/live`) and supply `STORK_SITE_KEY` / `NEXT_PUBLIC_STORK_SITE_KEY` to remove the top site-key banner.

---

## 4. Security & Post-Deploy Checklist

- Confirm `GET https://<backend>/health` returns HTTP `200` and `"status": "ok"`.
- Confirm `/privacy` and `/terms` resolve publicly over HTTPS.
- Confirm `NEXT_PUBLIC_*` environment variables contain **zero** secret API keys (`GEMINI_API_KEY` stays strictly on the backend, which mints short-lived single-use ephemeral `auth_tokens` via `POST /api/v1/musafir/gemini-live/token`).
- Test uploading a sample PDF to verify end-to-end Supabase/S3 storage write + HMAC signed-URL preview + ReportLab PDF generation.
