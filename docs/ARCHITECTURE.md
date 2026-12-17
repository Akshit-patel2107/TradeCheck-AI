# TradeCheck AI — System Architecture & Engineering Blueprint

## 1. Strategic Architecture Principles

TradeCheck AI is architected as a modular, multi-tenant, India-first international trade documentation intelligence platform designed for future global expansion.

- **Strict Multi-Tenant Organisation Isolation**: Every domain entity (`transactions`, `documents`, `extracted_fields`, `discrepancy_findings`, `correction_tasks`, `lc_records`, `compliance_checks`, `reports`, `audit_logs`) is bound to `organisation_id`. Queries enforce membership and role-based access control at the API dependency layer, reinforced by PostgreSQL Row Level Security (RLS) policies in `database/supabase_rls.sql`.
- **Deterministic Core + Explainable AI**: Arithmetic, currency comparisons, date validation, unit conversions, required-field presence, and rule checks are executed deterministically in Python. AI (Gemini / OpenAI via provider-agnostic adapters) is reserved for ambiguous field disambiguation, layout classification assistance, semantic product-description matching, and grounded Copilot explanations.
- **Immutable Extraction & Document Evidence**: Original uploaded files are hashed (SHA-256), stored privately, and never overwritten. `extracted_fields` stores `original_value` and `corrected_value` separately, preserving provenance, page numbers, snippets, and bounding boxes.
- **Honest Confidence & Regulatory Provenance**: Confidence scores reflect concrete extraction method + format validation metrics. Regulatory checks reference versioned `rule_versions` entries containing `authority`, `jurisdiction`, `rule_code`, `effective_date`, `last_verified_date`, `source_reference`, and `verification_status`.

## 2. System Topology

```
+-------------------------------------------------------------------+
|                   Next.js 16 (App Router) Frontend                |
|  - Cinematic Marketing Experience (GSAP ScrollTrigger + Canvas)   |
|  - Enterprise SaaS Workspace (/app/*) (TanStack Query + Recharts) |
+---------------------------------+---------------------------------+
                                  | HTTPS / REST (JWT Bearer + Signed URLs)
+---------------------------------v---------------------------------+
|                      FastAPI Modular Monolith                      |
|  Auth/RBAC | Orgs | Transactions | Upload & Storage | Extraction  |
|  Cross-Doc Verification | LC Engine | India EXIM | Risk & Tasks   |
|  AI Copilot (Org-Scoped RAG) | ReportLab PDF | Analytics | Admin  |
+----+--------------------+-------------------+--------------------+
     |                    |                   |
     v                    v                   v
+----------+       +--------------+    +----------------------------+
|PostgreSQL|       |Private Object|    | AI Providers (Optional)    |
|(Supabase |       |Storage       |    | - Google Gemini Adapter    |
|+ RLS)    |       |(Local/S3/    |    | - OpenAI Adapter           |
|or SQLite |       |Signed URLs)  |    | - Deterministic Fallback   |
+----------+       +--------------+    +----------------------------+
```

## 3. Technical Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Prompt injection inside uploaded PDFs/images | Treat all document text as untrusted data; strict XML/delimiter fencing in AI prompts; deterministic verification engine never delegates final compliance verdicts to LLM output. |
| Cross-organisation data leakage | Central `OrgContext` FastAPI dependency verifying `organisation_members` on every request; signed time-limited HMAC URLs bound to `document_id` + `organisation_id`; PostgreSQL RLS policies. |
| Missing external paid APIs in local/CI environments | Provider abstraction layer with full deterministic extraction, cross-doc comparison, and Copilot synthesis when `GEMINI_API_KEY`/`OPENAI_API_KEY` are absent. |
| Fake or unverified regulatory claims | Explicit `rule_versions` metadata model (`verification_status`, `last_verified_date`, `source_reference`) and honest UI disclaimers on general vs. licensed UCP 600 / ISBP 821 checks. |
| Scroll animation jank on marketing site | GPU-only transforms (`transform`, `opacity`, `clip-path`), GSAP context cleanup, `prefers-reduced-motion` support, dedicated mobile responsive layout without scroll-hijacking. |

## 4. Implementation Roadmap

1. **Phase 1 — Foundation**: Repo scaffold, design tokens, SQLAlchemy schema + Alembic migrations + RLS SQL, Auth + RBAC + Org management.
2. **Phase 2 — Document Intelligence**: Multi-file upload, SHA-256 dedup, signed URLs, PyMuPDF/pdfplumber + OCR preprocessing pipeline, field normalization, evidence viewer & manual correction.
3. **Phase 3 — Verification Engine**: Cross-document comparator, deterministic normalizers, LC Intelligence module, India EXIM Compliance Knowledge System, explainable risk & 7-state correction engine.
4. **Phase 4 — AI Copilot**: Org-isolated transaction RAG over document pages, fields, findings, and rules; Gemini/OpenAI/deterministic adapters.
5. **Phase 5 — Reporting, Analytics & Admin**: ReportLab multi-section PDF verification report, CSV/PDF analytics exports, team comments/notifications, Admin system control, Synthetic India→Germany Demo seeder.
6. **Phase 6 — Cinematic Marketing Experience & Verification**: Full scroll-storytelling landing page, interactive product showcase, full backend pytest suite + security tests + frontend typecheck/build + live end-to-end verification.

## 5. Global Opportunity Map & Future CesiumJS Upgrade Path

- **Primary Engine (`PhotorealGlobe.tsx`)**: Renders NASA Blue Marble Next Generation (`8K` desktop / `4K` tablet / `2K` mobile WebP progressive loading), NASA Black Marble VIIRS night lights, Ocean Specular Mask, ETOPO/SRTM topography bump relief, rotating Cloud Layer, custom Rayleigh/Fresnel atmospheric rim shader, real UTC solar terminator, and Natural Earth country borders (`countries-110m.json`).
- **WebGL-Free 2D Fallback (`SatelliteFallbackMap.tsx`)**: Automatically mounts Leaflet in `CRS.EPSG4326` over the bundled NASA Blue Marble raster and Natural Earth GeoJSON boundaries whenever WebGL is unavailable or when switching the bottom-center mode pill to `Map`.
- **Future Upgrade Path (CesiumJS)**: Should sub-kilometer 3D mountain/port bathymetry terrain (`Cesium World Terrain` / 3D Tiles) become required in a future enterprise release, swap only `PhotorealGlobe.tsx` behind the same `PhotorealGlobeProps` interface while retaining `SatelliteFallbackMap.tsx`, all Light/Dark Glass HUD panels, and `/api/v1/opportunity-map/*` RAG endpoints untouched.
