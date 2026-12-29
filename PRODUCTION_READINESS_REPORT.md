# TradeCheck AI — Production & Vercel Deployment Readiness Report

**Status:** Verified Locally & Deployment Ready (`Vercel` + `Render` + `Supabase`)  
**Audited Commit Baseline:** [`6abed19`](https://github.com/Akshit-patel2107/TradeCheck-AI) + latest Vercel/Render production hardening fixes  
**Stack:** Next.js `15.5.29` (App Router, React 19, TypeScript, Tailwind) · FastAPI + SQLAlchemy 2 + Alembic (`postgresql+psycopg` / `pg8000` / SQLite dev) · Three.js + TopoJSON · ReportLab · Stork Live (`stork-live@0.2.4`) + Google Gemini Live (`BidiGenerateContentConstrained`)

---

## 1. Observed Automated Verification Results (Post-Final Edit)

| Verification Check | Command Executed | Observed Result |
|---|---|---|
| Full Backend Test Suite | `$env:AI_DEFAULT_PROVIDER="deterministic"; pytest -q` (`backend/`) | **143 passed, 0 failed** (`96.77s`), covering auth, verification, Trade Upgrades v2, multilingual Musafir, Opportunity Map, all 6 mandatory global corridors, customs cascading tax math, and persistent scenarios/alerts |
| TypeScript Typecheck | `npx.cmd tsc --noEmit` (`frontend/`) | **0 errors** |
| Next.js Production Build | `npm.cmd run build` (`frontend/`) | **Compiled cleanly (32/32 static/dynamic routes generated)** |
| Stork Live Asset & CDN Check | Live HTTP `GET` / `Range` probe | `/stork-live/` assets self-hosted in `frontend/public/stork-live/`; `cdn.jsdelivr.net/npm/stork-live-avatars@1/b.*` returned HTTP `200` with `Access-Control-Allow-Origin: *` |
| External Live Trade APIs | Live probe in `backend/` | World Bank WDI (`200`), GOV.UK Trade Tariff v2 (`200`), UN Comtrade Preview (`200`); WTO Timeseries returned `401` without `WTO_API_KEY` (documented honestly) |

> **Note:** Interactive `npm run lint` (`next lint`) prompts for initial `.eslintrc` creation in Next 15 when none exists; production type and syntax checks ran directly via `tsc --noEmit` and Next.js's built-in compiler validation inside `next build`.

---

## 2. Production & Vercel Hardening Fixes Implemented

1. **Vercel SSR & Bundle Optimization (`/app/opportunity-map`)**
   - Wrapped `PhotorealGlobe` (`Three.js` + `TopoJSON` Canvas textures) in `next/dynamic(..., { ssr: false })` alongside `SatelliteFallbackMap` (`Leaflet`), cutting `/app/opportunity-map` initial route JS from `176 kB` (`407 kB` First Load) down to **`28 kB` (`259 kB` First Load)** and preventing server-side WebGL/DOM reference issues.
2. **Production API URL Guard & CORS Hardening (`frontend/src/lib/api.ts`, `backend/app/core/config.py`, `backend/app/main.py`)**
   - Normalized trailing slashes on `API_BASE` and `CORS_ORIGINS`.
   - Added `isProductionApiMisconfigured()` so if a user deploys to an HTTPS domain without setting `NEXT_PUBLIC_API_URL`, API and WebSocket calls surface an actionable configuration message instead of silently calling `http://localhost:8000`.
   - Added `CORS_ORIGIN_REGEX` support in FastAPI `CORSMiddleware` (defaulting to `https://.*\.vercel\.app` in `render.yaml`) so Vercel preview URLs work out-of-the-box.
3. **Ephemeral Filesystem Elimination (`backend/app/api/v1/opportunity_map.py`, `backend/app/services/storage.py`)**
   - Migrated Opportunity Map `/scenarios` and `/alerts` persistence from local `./storage/*.json` files to SQL (`MarketResearchQuery` table) so saved scenarios and alerts survive Render container restarts and redeploys.
   - Configured `STORAGE_BACKEND=supabase` in [`render.yaml`](./render.yaml) (with S3 SigV4 adapter also supported) for persistent document storage.
4. **Cloud Memory & Boot Reliability (`backend/app/main.py`, `render.yaml`)**
   - Added `ENABLE_LOCAL_VOICE_WARMUP=false` by default in `APP_ENV=production` so Render starter instances (512 MB RAM) do not download/load ~145 MB+ local Whisper weights into memory at startup while Gemini Live native audio (`wss://generativelanguage.googleapis.com/...`) runs cleanly.
   - Standardized Stork Live identity (`STORK_DEFAULT_AVATAR=b`) across [`StorkLiveStage.tsx`](./frontend/src/components/musafir/StorkLiveStage.tsx), [`render.yaml`](./render.yaml), and [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md).
5. **Stork Asset Caching & Environment Documentation (`frontend/vercel.json`, `.env.example`, `frontend/.env.example`)**
   - Added `Cache-Control` and `Access-Control-Allow-Origin` headers for `/stork-live/*` workers/assets in `frontend/vercel.json`.
   - Updated both `.env.example` templates documenting every private vs public variable, origin URLs, and Render vs Vercel placement.

---

## 3. Architecture Summary & External Key Requirements

- **Frontend (`frontend/`) → Vercel** (`Root Directory: frontend`, Framework: `Next.js`).
- **Backend (`backend/`) → Render** (`render.yaml`, Python `uvicorn` + `alembic upgrade head`, persistent `PostgreSQL` + `Supabase Storage` or `AWS S3`). A separate host from Vercel is required for long-running FastAPI routes, PDF/OCR processing, and Musafir WebSockets (`/api/v1/musafir/ws`).
- **API Keys / Credentials Required for Full Live Features:**
  - `DATABASE_URL` + `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (PostgreSQL + persistent document uploads)
  - `GEMINI_API_KEY` (Gemini text reasoning, document verification assist, and backend-minted ephemeral tokens for Gemini Live audio)
  - `STORK_SITE_KEY` / `NEXT_PUBLIC_STORK_SITE_KEY` (authorized for your live Vercel/custom domain at `stork.ai/dashboard/live`)
  - Optional: `WTO_API_KEY` (unlocks live WTO Timeseries API; World Bank, GOV.UK Tariff v2, GDELT, and UN Comtrade preview work without keys) and `COMTRADE_API_KEY` / `OPENAI_API_KEY`.
