# TradeCheck AI

**From Document Verification to Trade Readiness.**  
*Every Document Checked. Every Discrepancy Explained. Every Correction Guided.*

TradeCheck AI is an international trade documentation and compliance intelligence SaaS platform designed with an India-first EXIM foundation and global multi-corridor extensibility.

---

## Core Capabilities

- **Cinematic Global Trade Experience (`/`)**: Scroll-driven maritime storytelling powered by GSAP + ScrollTrigger, bespoke port & vessel photography, interactive synthetic product preview, and editorial capabilities showcase.
- **Multi-Tenant Auth & RBAC (`/signin`, `/signup`, `/app/team`)**: 6 granular roles (`super_admin`, `org_owner`, `org_admin`, `compliance_manager`, `doc_executive`, `viewer`), strict organisation isolation, email verification, password recovery, and audit logging.
- **Smart Document Upload & AI Extraction (`/app/documents`, `/app/transactions/[id]`)**: Multi-file drag-and-drop (PDF, JPG, JPEG, PNG, TIFF), magic-byte validation, SHA-256 duplicate detection, private storage with short-lived HMAC signed URLs, 12-category classification, prompt-injection sanitization, bounding-box/snippet evidence, and immutable original-vs-corrected field history.
- **Deterministic Cross-Document Verification Engine (`/app/verification`)**: Compares Commercial Invoices, Packing Lists, Bills of Lading, Purchase Orders, Letters of Credit, and Shipping Bills with unit/date/currency/party normalization.
- **Letter of Credit Intelligence (`/app/lc`)**: Extracts LC credit terms and runs explainable documentary consistency checklists mapped to UCP 600 / ISBP 821 check categories (with transparent non-certified scope disclosure).
- **India EXIM Compliance Knowledge System (`/app/compliance`)**: Version-controlled rules across DGFT, CBIC / Indian Customs, ICEGATE, and RBI with authority, effective date, verification timestamp, and source references.
- **TradeCheck AI Copilot (`/app/transactions/[id]`)**: Organisation-isolated, transaction-scoped RAG assistant supporting Google Gemini, OpenAI, or deterministic grounded synthesis.
- **Downloadable PDF Verification Reports & Analytics (`/app/reports`, `/app/analytics`)**: Executive ReportLab PDFs with audit reference numbers, Recharts analytics derived strictly from persisted database records, plus CSV/PDF exports.
- **Clearly Labelled Synthetic Demo Mode**: One-click India-to-Germany export demo generating real synthetic PDFs and running the actual extraction and verification pipeline.

---

## Repository Structure

```
TRADECHECK-AI/
├── backend/                 # FastAPI + SQLAlchemy + Alembic + ReportLab + pdfplumber
├── frontend/                # Next.js 15 App Router + TypeScript + Tailwind CSS + GSAP
├── database/                # PostgreSQL + Supabase Row Level Security (RLS) policies
├── docs/                    # Architecture, API, Database, AI Providers, Deployment guides
├── .env.example             # Environment variable template
└── docker-compose.yml       # Local/staging container stack (Postgres, Redis, API, Web)
```

---

## Local Development Setup

### 1. Backend (FastAPI + Python 3.12)

```powershell
cd backend
# Create venv (using uv or python -m venv)
uv venv --python 3.12 .venv
.\.venv\Scripts\activate
uv pip install -r requirements.txt

# Copy environment template
copy ..\.env.example .env

# Run database migrations
.\.venv\Scripts\alembic.exe upgrade head

# Start FastAPI server
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

> **Note:** By default `.env.example` uses `sqlite:///./tradecheck_dev.db` for zero-config local development. For PostgreSQL / Supabase, set `DATABASE_URL` and apply `database/supabase_rls.sql`.

### 2. Frontend (Next.js)

```powershell
cd frontend
npm install
# Create frontend/.env.local with:
# NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
npm run dev
```

Visit:
- Marketing Experience: `http://localhost:3000`
- SaaS Workspace: `http://localhost:3000/app`
- Interactive OpenAPI Docs: `http://localhost:8000/docs`

### 3. Running Automated Tests

```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```

```powershell
cd frontend
npm run typecheck
npm run build
```

---

## Additional Documentation

- [System Architecture](docs/ARCHITECTURE.md)
- [REST API Reference](docs/API.md)
- [Database & RLS Guide](docs/DATABASE.md)
- [AI Providers & OCR Guide](docs/AI_PROVIDERS.md)
- [Production Deployment Guide](docs/DEPLOYMENT.md)
