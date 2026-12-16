# TradeCheck AI

**From Document Verification to Trade Readiness.**  
*Every Document Checked. Every Discrepancy Explained. Every Correction Guided.*

TradeCheck AI is an AI-powered international trade documentation, compliance, and operations intelligence SaaS platform engineered with an India-first EXIM foundation (DGFT, CBIC / Indian Customs, ICEGATE, RBI / eBRC) and extensible global trade-corridor support. It unifies cross-document verification, Letter of Credit consistency checking, shipment and payment recovery tracking, regulatory intelligence, and **MUSAFIR AI** — a voice-first, multilingual digital human trade consultant.

---

## Core Capabilities & Platform Modules

### 1. Public Brand Experience (`/`) & Auth (`/signin`, `/signup`, `/verify-email`, `/forgot-password`)
- **Cinematic Marketing Homepage (`/`)**: Scroll-driven maritime & global logistics storytelling powered by GSAP + ScrollTrigger + Lenis, featuring bespoke logistics imagery, synthetic interactive workflow preview, and capability highlights.
- **Multi-Tenant Authentication & RBAC**: JWT access/refresh authentication, organisation workspaces (`X-Organisation-Id`), email verification, password reset flows, and 6 granular roles (`super_admin`, `org_owner`, `org_admin`, `compliance_manager`, `doc_executive`, `viewer`).

### 2. Command Centre (`/app`)
- **Executive Overview**: Live transaction count, documents processed, completed verifications, and semicircular compliance readiness gauge computed directly from persisted organisation database records.
- **Bento Operations Snapshot**: Finance & Recovery overdue tracking, Shipment progress bars (delivered / in-transit / delayed), Risk & Approvals alerts, Recharts monthly processing trends (`documents` vs `findings`), Recent Audit Activity stream, and critical/correction summary cards.
- **Global Productivity Tools**: Quick-search (`Ctrl+K`) across transactions/buyers/LC refs, instant organisation switcher + modal creator, activity & alert notifications popover, and one-click **Synthetic India → Germany Demo Workspace** seeder (`/demo/seed`).

### 3. MUSAFIR AI — Multilingual Digital Human & Voice Trade Consultant (`/app/musafir`)
- **Embodied Real-Time Avatar Stage**: Integrates **Tavus CVI** via custom **Daily SDK (`@daily-co/daily-js`) WebRTC** video/audio tracks for a standalone human consultant interface (with server-side proxy routes `/api/musafir/tavus` & `/api/musafir/tavus/end`, configurable persona via `prompts/musafir.system.md`, and fallback to an acoustic waveform **Voice-Only Mode** when live avatar credentials are absent or paused).
- **Deep Indian Multilingual Intelligence (`multilingual_nlp.py`)**: Automatic language detection, code-switching awareness, and natural responses across **English**, **Hindi (Devanagari / हिंदी)**, **Gujarati (ગુજરાતી)**, **Hinglish** (Romanized Hindi), and **Gujlish** (Romanized Gujarati) — with persistent user language preferences (`/musafir/preferences`).
- **Real-Time Voice & Speech Pipeline**: Server-side neural TTS (`/musafir/tts`) with Edge-TTS / Kokoro-ONNX / Sarvam / ElevenLabs / Cartesia / OpenAI provider adapters, local speech-to-text (`/musafir/stt` via `faster-whisper`), WebSocket streaming (`/musafir/ws`), audio barge-in interruption, and viseme alignment (`viseme_aligner.py`).
- **Grounded Intelligence & Human-in-the-Loop Approvals**: Live workspace context drawer (`Info · Intelligence`) showing Document Checklists, Discrepancy Findings, Shipments, Risk Alerts & Tasks, Charts, and Audit Activity — plus inline confirmation cards before any external action or outreach is executed.

### 4. Trade Transactions & Smart Document Workspace (`/app/transactions`, `/app/transactions/[id]`, `/app/documents`)
- **Transaction Library & Folder Grid**: Interactive 3×2 Folder Grid (with peeking document previews and status badges) plus sticky-header Table View and collapsible right-hand `InfoPanel` metadata drawer.
- **Smart Upload & AI Extraction (`extraction.py`, `storage.py`)**: Multi-file upload (PDF, JPG, JPEG, PNG, TIFF up to configurable `MAX_UPLOAD_SIZE_MB`), magic-byte MIME verification, SHA-256 duplicate detection, private storage with short-lived HMAC signed URLs, automatic 12-category classification, prompt-injection sanitization, snippet/page provenance, and immutable original-vs-corrected field audit trail.
- **7-Tab Transaction Workspace (`/app/transactions/[id]`)**: Inspect Overview, Documents, Extracted Fields, Discrepancies, LC & Compliance Checks, Audit Reports, and transaction-scoped **TradeCheck AI Copilot**.

### 5. Deterministic Verification, LC Intelligence & India EXIM Compliance (`/app/verification`, `/app/lc`, `/app/compliance`)
- **Cross-Document Verification Engine (`verification.py`)**: Deterministically cross-checks Commercial Invoices, Packing Lists, Bills of Lading, Purchase Orders, Letters of Credit, and Shipping Bills across quantities, values, currencies, shipment dates, ports, and party names, backing a 7-state human-review correction queue (`open`, `under_review`, `correction_suggested`, `awaiting_confirmation`, `resolved`, `rejected`, `escalated`).
- **Letter of Credit Intelligence (`/app/lc`, `lc_engine.py`)**: Extracts LC terms (`lc_number`, issuing bank, ceiling amount, latest shipment date) and evaluates documentary consistency checklists mapped to **UCP 600 / ISBP 821** check categories (with explicit non-certified advisory scope disclosures).
- **India EXIM Regulatory Registry (`/app/compliance`, `compliance_engine.py`)**: Version-controlled rules across **DGFT**, **CBIC / Indian Customs**, **ICEGATE**, and **RBI**, tracking effective dates, last-verified timestamps, and official circular/gazette source references.

### 6. Trade & HS Intelligence, Counterparties & Shipments (`/app/intelligence`, `/app/counterparties`, `/app/shipments`)
- **Market Research & HS Classification Assistant (`/app/intelligence`, `trade_intel.py`)**: Corridor readiness checklists (export/import requirements with source & limitation notes), indicative HS code candidate lookup with catalog persistence (`/products`), and Trade Opportunities pipeline convertible directly into Trade Transactions.
- **Buyers, Suppliers & Prospects (`/app/counterparties`)**: Counterparty registry, identity consistency risk reports (`/counterparties/{id}/verify`), and approval-gated outreach drafting.
- **Shipment & Logistics Tracking (`/app/shipments`, `logistics.py`)**: Multi-modal sea/air/road shipments linked to transactions, 9-stage milestone timelines, demurrage exposure monitoring, and manual/carrier tracking sync adapters (never simulating fake carrier updates).

### 7. Risk, Claims, Approvals, Finance & Reporting (`/app/operations`, `/app/finance`, `/app/reports`, `/app/analytics`)
- **Human-Confirmed Approvals Inbox & Risk Radar (`/app/operations`)**: Automated lifecycle risk scanning (`/risk-alerts/scan`), operational task queue, marine & credit insurance policy registry (`/insurance/policies`), cargo damage/shortage/return claims (`/insurance/claims`), and explicit approve/reject execution controls (`/approvals/{id}/decide`).
- **Financial Intelligence, Receivables & Profitability (`/app/finance`)**: Accounts receivable ledger, payment recording, **RBI eBRC** tracking, approval-gated payment recovery email drafts, FX rate tracking, per-transaction landed cost & margin calculator (`/finance/profitability/{tx_id}`).
- **PDF Verification Reports & Analytics (`/app/reports`, `/app/analytics`, `pdf_report.py`)**: Downloadable executive **ReportLab** PDF audit packs with unique audit references, Recharts telemetry derived exclusively from persisted database jobs, plus CSV and PDF analytics exports.

### 8. Team, Settings & Administration (`/app/team`, `/app/settings`, `/app/admin`)
- **Team & Role Management (`/app/team`)**: Invite members, generate/accept invitation tokens, and update role assignments per organisation.
- **Organisation Settings (`/app/settings`)**: Jurisdiction, DGFT IEC code, subscription plan tier, monthly document & seat quotas, and multi-tenant isolation guarantees.
- **Platform Administration (`/app/admin`)**: System health, provider configuration status (`AI_DEFAULT_PROVIDER`, Gemini/OpenAI readiness without exposing secrets), regulatory rule publishing, extraction job telemetry, and immutable audit logs.

---

## Security & Multi-Tenancy Architecture

- **Strict Tenant Isolation**: Enforced across both FastAPI dependencies (`X-Organisation-Id` membership checks) and PostgreSQL Row Level Security policies (`database/supabase_rls.sql`).
- **Private Document Access**: Uploaded trade files are stored privately (`local`, `s3`, or `supabase` storage backends) and served only via short-lived HMAC-signed URLs (`SIGNING_SECRET`).
- **Zero Client-Side Secrets**: LLM, Tavus CVI, TTS, STT, database, and storage keys stay strictly on the server; browsers receive only authenticated workspace payloads or ephemeral session URLs.
- **HTTP Hardening**: Built-in sliding-window IP rate limiter, CORS allowlisting, and security response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`).

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, TanStack React Query, React Hook Form + Zod, Recharts, GSAP + Lenis, Lucide Icons, `@daily-co/daily-js` |
| **Backend API** | FastAPI, Python 3.12, Pydantic v2, SQLAlchemy 2, Alembic, PyJWT, HTTPX, WebSockets |
| **Document & PDF** | `pdfplumber`, `pypdf`, `reportlab`, `pillow`, optional Tesseract OCR |
| **AI & Voice** | Provider-independent engine (`gemini-2.5-flash` / `gpt-4o-mini` / deterministic fallback), Tavus CVI (`Daily` WebRTC), `faster-whisper` (STT), `edge-tts` / `kokoro-onnx` / Sarvam / ElevenLabs / Cartesia / OpenAI TTS |
| **Data & Infra** | PostgreSQL 16 (Supabase RLS ready) with SQLite zero-config local fallback, Redis 7, Docker & Docker Compose |

---

## Repository Structure

```text
TRADECHECK-AI/
├── backend/
│   ├── alembic/                 # Database schema migrations
│   ├── app/
│   │   ├── api/v1/              # 18 modular REST & WebSocket routers (mounted under /api/v1)
│   │   ├── core/                # Settings, security, database, auth dependencies
│   │   ├── models/              # SQLAlchemy ORM models
│   │   ├── schemas/             # Pydantic request/response schemas
│   │   └── services/            # Verification, LC, compliance, extraction, MUSAFIR AI, PDF, voice, storage
│   ├── scripts/                 # Voice sample verification utilities
│   ├── tests/                   # 7 pytest test suites covering isolation, security, EXIM, & MUSAFIR
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── public/assets/           # Brand, logistics, and avatar media assets
│   ├── src/
│   │   ├── app/                 # Public pages (/), auth (/signin, /signup), Tavus API routes, & /app/* workspace
│   │   ├── components/          # Shared shell (AppShell, InfoPanel, ui), MUSAFIR stage/drawer, & marketing components
│   │   ├── lib/                 # Auth context, API client, Daily WebRTC & audio/avatar hooks
│   │   └── styles/              # Scoped internal workspace theme & 8pt design tokens (app-interior.css)
│   ├── Dockerfile
│   └── package.json
├── database/
│   └── supabase_rls.sql         # PostgreSQL / Supabase Row Level Security policies
├── docs/                        # Detailed architecture, API, DB, AI provider, and deployment guides
├── prompts/
│   └── musafir.system.md        # Authoritative persona & compliance prompt for MUSAFIR AI
├── .env.example                 # Root backend/frontend environment configuration template
├── docker-compose.yml           # Local/staging stack (Postgres 16, Redis 7, FastAPI, Next.js)
└── README.md
```

---

## Environment Configuration

Copy the environment templates before starting locally:

1. **Backend (`backend/.env` from `.env.example`)**:
   - **Core**: `SECRET_KEY`, `SIGNING_SECRET`, `FRONTEND_APP_URL`, `CORS_ORIGINS`
   - **Database & Storage**: `DATABASE_URL` (defaults to `sqlite:///./tradecheck_dev.db`; use PostgreSQL / Supabase URI in production), `STORAGE_BACKEND` (`local | s3 | supabase`), `LOCAL_STORAGE_PATH`
   - **AI Providers**: `AI_DEFAULT_PROVIDER` (`gemini | openai | deterministic`), `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENAI_API_KEY`, `OPENAI_MODEL`
   - **Voice & Speech (Optional)**: `SARVAM_API_KEY`, `ELEVENLABS_API_KEY`, `CARTESIA_API_KEY`, `OPENAI_TTS_MODEL`, `TESSERACT_CMD`
   - **Digital Human Avatar (Optional)**: `TAVUS_API_KEY`, `TAVUS_PAL_ID`, `TAVUS_FACE_ID` (and optional Simli/HeyGen keys)
2. **Frontend (`frontend/.env.local` from `frontend/.env.example`)**:
   - `NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1`
   - `NEXT_PUBLIC_APP_URL=http://localhost:3000`
   - Server-only Tavus credentials for `/api/musafir/tavus`: `TAVUS_API_KEY`, `TAVUS_PAL_ID`, `TAVUS_FACE_ID`

> **Security Note:** Never commit `.env`, `.env.local`, `backend/.env`, or `frontend/.env.local` to Git. All real key files are excluded via `.gitignore`.

---

## Local Development Setup

### Option A: Manual Local Setup (Windows PowerShell)

#### 1. Backend (FastAPI + Python 3.12)

```powershell
cd backend
uv venv --python 3.12 .venv
.\.venv\Scripts\activate
uv pip install -r requirements.txt

copy ..\.env.example .env
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```

#### 2. Frontend (Next.js 15)

```powershell
cd frontend
npm install
copy .env.example .env.local
npm run dev
```

Visit:
- **Marketing Homepage**: `http://localhost:3000`
- **TradeCheck Workspace**: `http://localhost:3000/app`
- **MUSAFIR AI Consultant**: `http://localhost:3000/app/musafir`
- **Backend Health & OpenAPI Docs**: `http://localhost:8000/health` and `http://localhost:8000/docs`

### Option B: Docker Compose

```powershell
docker compose up --build
```

This launches PostgreSQL 16 (`:5432`), Redis 7 (`:6379`), FastAPI (`:8000`), and Next.js (`:3000`).

---

## Automated Tests & Verification

### Backend Test Suite (`pytest`)
Covers multi-tenant isolation, authentication, document extraction & deterministic verification, multilingual NLP (EN / हिंदी / ગુજરાતી / Hinglish / Gujlish), realtime MUSAFIR pipelines, PDF reports, Copilot, and Trade OS workflows:

```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```

Test modules in `backend/tests/`:
- `test_auth_and_isolation.py`
- `test_extraction_and_verification.py`
- `test_multilingual_intelligence.py`
- `test_realtime_musafir.py`
- `test_reports_copilot_security.py`
- `test_security_ai_validation.py`
- `test_trade_os_and_musafir.py`

### Frontend Typecheck, Lint & Production Build

```powershell
cd frontend
npm run typecheck
npm run lint
npm run build
```

---

## Additional Documentation

- [System Architecture](docs/ARCHITECTURE.md)
- [REST API Reference](docs/API.md)
- [Database & RLS Guide](docs/DATABASE.md)
- [AI Providers & OCR Guide](docs/AI_PROVIDERS.md)
- [Production Deployment Guide](docs/DEPLOYMENT.md)
