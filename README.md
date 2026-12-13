# PARALLAX

**See the scope. Spot the gaps. Align expectations.**

- **Team:** Team ELVORA (`Julsi Patel`, `Pooja Jangid`, `Anjali Yadav`)
- **Institution:** UPL University Of Sustainable Technology
- **GitHub Repositories:** https://github.com/pateljulsi-oss/PARALLAX · https://github.com/poojajangid43670-commits/Parallax-Team
- **Documented Split-Hosting URLs (External):** Frontend: https://parallaxscope.netlify.app/ · Backend: https://parallax-backend-two.vercel.app/ *(external hosting status not independently verified inside this workspace)*

PARALLAX is an evidence-driven project scope intelligence platform for freelancers and small web development teams. It transforms raw, ambiguous client inquiries into structured requirements grounded in verbatim client quotations, highlights vague or conflicting statements, evaluates client clarification replies without turning assumptions into confirmed facts, and compiles a Confirmed-only Project Brief with multi-page PDF export and version history.

---

## Table of Contents

1. [Problem Statement](#problem-statement)
2. [Our Solution](#our-solution)
3. [Core Features](#core-features)
4. [Complete Workflow](#complete-workflow)
5. [System Architecture](#system-architecture)
6. [Technology Stack](#technology-stack)
7. [Frontend & Backend Project Structure](#frontend--backend-project-structure)
8. [AI Integration & Verification Rules](#ai-integration--verification-rules)
9. [PDF Export & Smart Version History](#pdf-export--smart-version-history)
10. [Installation & Local Setup](#installation--local-setup)
11. [Environment Variables](#environment-variables)
12. [Running Frontend & Backend](#running-frontend--backend)
13. [Verified API Endpoints](#verified-api-endpoints)
14. [Testing Instructions](#testing-instructions)
15. [Deployment Configuration](#deployment-configuration)
16. [Known Limitations](#known-limitations)
17. [Implementation & Verification Status Matrix](#implementation--verification-status-matrix)

---

## Problem Statement

Early-stage client project inquiries rarely specify complete, testable requirements. A typical inquiry such as:

> `"Build a modern, mobile-friendly website quickly."`

leaves critical engineering and scope questions unanswered:

- How many pages or views are expected?
- Who supplies written copy, photography, and brand assets?
- Which interactive features or third-party integrations are required?
- What is the actual launch date rather than `"quickly"`?
- Who manages hosting, domains, SEO setup, and post-launch support?

General AI assistants often smooth over those missing decisions with plausible-sounding assumptions. When agencies quote or start work from guessed scope, projects suffer from scope creep, missed expectations, rework, and uncompensated effort.

---

## Our Solution

PARALLAX enforces one strict boundary across the entire discovery lifecycle:

> **AI extracts candidate interpretations. Deterministic Python verifies verbatim evidence and classifies status. Humans review, clarify, and decide.**

No requirement can enter **Confirmed Scope** or generate **Deliverables** unless:

1. Verbatim supporting evidence exists in the original inquiry or verified client replies.
2. No blocking vague phrase or conflicting evidence applies to that requirement.
3. Unconfirmed items, working assumptions, scope change requests, and risks are isolated cleanly outside confirmed scope.

---

## Core Features

1. **Evidence-Grounded Intake & Highlight Inspection (`NewAnalysisPage`, `AnalysisResultsPage`)**
   - Analyzes client requests (`10–8,000` characters) across **15 website decision slots** spanning 9 categories.
   - Displays the original request side-by-side with clickable `Confirmed`, `Unclear`, and `Missing` requirement cards and character-offset highlights.
   - Detects **12 default subjective/vague expressions** (`modern`, `simple`, `attractive`, `professional`, `user-friendly`, `easy to use`, `fast`, `quickly`, `asap`, `soon`, `clean`, `seamless`).
2. **Scope Intelligence Ranking (`ScopeIntelligencePage`)**
   - Ranks unresolved items using the transparent formula `Priority = A × (S + E)` (`Ambiguity`, `Scope Impact`, `Relative Effort`, each `1–3`, total range `2–18`).
   - Supports interactive score overrides without ever inventing cost estimates, developer hours, or delivery dates.
3. **Human-Controlled Client Clarification Studio (`ClientClarificationPage`)**
   - Generates tailored clarification questions linked to specific decision slots (`Pending`, `Asked`, `Answered`, `Deferred`).
   - Allows inline editing, adding custom questions, filtering, and one-click clipboard copy. PARALLAX never emails or messages clients automatically.
4. **Advanced Clarification Intelligence & Reply Resolution (`ReplyResolutionPage`, `reply_evaluation_service.py`)**
   - Evaluates client replies with four outcomes (`answered`, `partially_answered`, `unanswered`, `unclear`) and four issue diagnostics (`incomplete`, `vague`, `irrelevant`, `contradictory`).
   - Enforces cumulative multi-turn reply checking across follow-up answers, detects cross-slot irrelevant answers, flags tentative/conditional commitments, detects conflicting replies, and tracks working assumptions strictly separately from confirmed scope.
5. **Confirmed-Only Editable Project Brief & Deliverables Checklist (`ProjectBriefPage`)**
   - Auto-generates deliverables strictly from `Confirmed` requirements while quarantining `Working Assumptions`, `To Be Confirmed` items, and `Unsupported Inferences`.
   - Syncs bi-directionally with `POST /api/v1/brief` so manual brief edits preserve verified constraints.
6. **Post-Analysis Scope Governance Add-Ons (`src/components/brief/`)**
   - **Scope Change Request Tracker (`ScopeChangeTracker`)**: Tracks post-analysis requests (`Pending` / `Approved` / `Rejected`) separately from original confirmed scope.
   - **In-Scope & Out-of-Scope Register (`ScopeRegister`)**: Maintains delivery boundaries (`Included` / `Completed` vs explicit exclusions) with optional manual imports from confirmed requirements or reviewed change requests.
   - **Project Risk & Dependency Tracker (`RiskAndDependencyTracker`)**: Logs risks (`High` / `Medium` / `Low`, mitigation, status) and client/internal dependencies with optional suggestions from missing requirements or out-of-scope exclusions.
   - **Evidence-Based Scope Drift Detector (`ScopeDriftDetector`)**: Compares current scope additions against original confirmed evidence strictly on demand without delaying initial analysis.
7. **Professional Multi-Page PDF Export & Markdown Export (`src/services/pdfExport.ts`)**
   - Generates multi-page PDF-1.4 documents purely client-side with wrapped typography, sanitized Unicode characters, and accurate `Page X of Y` footers.
8. **Smart Brief Version History & Cross-Reload Persistence (`briefVersionHistory.ts`, `analysisStorage.ts`)**
   - Saves named snapshots with duplicate prevention, compares snapshots side-by-side (`added`, `modified`, `removed` requirements, deliverables, assumptions), and restores older versions with full backend session synchronization.
   - Persists workspace analyses and active selection across browser reloads in `localStorage` while isolating the guided `interactive-demo-sample`.
9. **Interactive Demo Workspace & Explicit Offline Fallback**
   - Includes a step-by-step guided interactive demo and an explicitly labeled Offline Demo Mode (`demoAnalyzer.ts`) when backend endpoints are unreachable.

---

## Complete Workflow

1. **Paste Client Request** (`10–8,000` chars) on **New Analysis** or select a preset inquiry.
2. **Analyze & Verify (`POST /api/v1/analyze`)**: Gemini (or `ConservativeFallbackExtractor` when unconfigured) proposes interpretations; Python `EvidenceVerifier` validates exact substrings and offsets before classification into `Confirmed`, `Unclear`, or `Missing`.
3. **Inspect Evidence Highlights** on **Analysis Results** to see exact quotes and vague-term blockers.
4. **Prioritize Unknowns** on **Scope Intelligence** via `A × (S + E)` scoring.
5. **Prepare & Copy Questions** on **Client Clarification** (`Pending` -> `Asked`) and send manually outside PARALLAX.
6. **Evaluate Client Replies (`POST /api/v1/resolve`)** on **Reply Resolution** against specific slots/questions, storing unconfirmed notes strictly in Working Assumptions.
7. **Review Governance Modules** on **Project Brief** (Deliverables Checklist, Scope Change Requests, In-Scope/Out-of-Scope Register, Risks & Dependencies, Scope Drift Detector).
8. **Snapshot & Compare Versions** using **Brief Version History**, restoring earlier revisions safely across both frontend state and backend session payloads.
9. **Export Client Brief (`POST /api/v1/brief` + PDF/Markdown)** for client sign-off.

---

## System Architecture

```mermaid
flowchart TD
    SPA["Browser SPA (React 19 + Vite Code-Split Pages)"]
    LS[("localStorage<br/>Workspace Analyses, Brief Versions,<br/>Scope Register, Changes, Risks")]
    PROXY["Unified Server / Dev Proxy<br/>server.ts (Express) or Vite Dev Server"]
    PY["Python Backend<br/>FastAPI (app.main) or stdlib_server.py"]
    GEMINI["GeminiProvider<br/>Pass 1 + Shuffled Pass 2<br/>(gemini-4-hydrogen via REST / SDK)"]
    FALLBACK["ConservativeFallbackExtractor<br/>(Zero Confirmed Requirements)"]
    VERIFIER["Deterministic EvidenceVerifier<br/>+ ClassificationEngine + VagueTerms"]
    REPLY["ReplyEvaluationService<br/>Multi-Turn Completeness + Conflict Guard"]
    BRIEF["BriefService & pdfExport.ts<br/>Confirmed-Only Brief + PDF-1.4 Export"]

    SPA <--> LS
    SPA -- "/health, /api/v1/*" --> PROXY
    PROXY --> PY
    PY --> GEMINI
    PY --> FALLBACK
    GEMINI --> VERIFIER
    FALLBACK --> VERIFIER
    VERIFIER --> REPLY
    REPLY --> BRIEF
```

---

## Technology Stack

### Frontend & Unified Runtime
- **React 19**, **TypeScript**, **Tailwind CSS 4**, **Lucide React**
- **Vite 8** with route-level `React.lazy` + `Suspense` splitting and vendor chunks (`vendor-react`, `vendor-icons`)
- **Express 4 (`server.ts`)** + **dotenv** for unified production static serving (`dist/`) and backend proxying

### Backend & Verification
- **Python 3.11+**
- **FastAPI** + **Uvicorn** + **Pydantic v2** (`backend/app/main.py`)
- **Zero-dependency Python HTTP Parity Server** (`backend/app/stdlib_server.py`) for standard-library-only environments (`Content-Length` and chunked transfer supported)
- **Google Gemini Integration** via `google-genai` SDK and `urllib.request` REST transport (`backend/app/services/gemini_provider.py`)
- **Automated Testing**: `python3 backend/tests/run_stdlib_tests.py`, `backend/tests/evaluate_golden_dataset.py`, `pytest`, `npx tsx scripts/verify_pdf_and_version_history.ts`

---

## Frontend & Backend Project Structure

```text
PARALLAX/
├── .github/workflows/ci.yml        # GitHub Actions CI (backend stdlib + pytest + golden + tsc + build)
├── .env.example                    # Supported server & frontend environment variable names
├── index.html                      # SPA HTML entry point and metadata
├── metadata.json                   # AI Studio applet metadata
├── package.json                    # Scripts: dev, build, start (node server.ts), lint
├── server.ts                       # Unified Express production/dev proxy & Python child launcher
├── vite.config.ts                  # Vite config, /health & /api proxy, chunk splitting, dev auto-backend
├── scripts/
│   └── verify_pdf_and_version_history.ts  # Automated TS tests for PDF, version history & reload persistence
├── docs/
│   ├── PARALLAX_AUDIT_REPORT.md
│   ├── PARALLAX_Proposal_Round2.pdf
│   ├── ROUND2_SUBMISSION_CHECKLIST.md
│   └── generate_proposal_pdf.py
├── src/
│   ├── App.tsx                     # Root state, React.lazy route switching, localStorage sync
│   ├── data/
│   │   ├── demoData.ts             # Preset client inquiries & illustrative workspace records
│   │   └── interactiveDemo.ts      # Guided 6-step walkthrough script & sandbox sample
│   ├── components/
│   │   ├── brief/
│   │   │   ├── BriefVersionHistory.tsx
│   │   │   ├── RiskAndDependencyTracker.tsx
│   │   │   ├── ScopeChangeTracker.tsx
│   │   │   ├── ScopeDriftDetector.tsx
│   │   │   └── ScopeRegister.tsx
│   │   ├── demo/InteractiveDemoGuide.tsx
│   │   ├── layout/{LandingNavbar,WorkspaceShell}.tsx
│   │   └── ui/{CopyButton,StatusBadge}.tsx
│   ├── pages/
│   │   ├── LandingPage.tsx
│   │   ├── DashboardPage.tsx
│   │   ├── NewAnalysisPage.tsx
│   │   ├── AnalysisResultsPage.tsx
│   │   ├── ScopeIntelligencePage.tsx
│   │   ├── ClientClarificationPage.tsx
│   │   ├── ReplyResolutionPage.tsx
│   │   └── ProjectBriefPage.tsx
│   ├── services/
│   │   ├── api.ts                  # HTTP client + buildSyncedSessionPayload + Offline Demo helpers
│   │   ├── demoAnalyzer.ts         # Browser-local offline demo heuristics & brief builder
│   │   └── pdfExport.ts            # Client-side multi-page PDF-1.4 generator & Markdown exporter
│   ├── types/parallax.ts
│   └── utils/
│       ├── analysisStorage.ts      # Cross-reload localStorage workspace persistence
│       ├── briefVersionHistory.ts  # Snapshot builder, diff engine, quota-safe save/restore
│       ├── riskAndDependencies.ts  # Risks & dependencies localStorage persistence + suggestions
│       ├── scopeChangeRequests.ts  # Scope change tracker persistence + summary
│       └── scopeRegister.ts        # In-Scope & Out-of-Scope register persistence + suggestions
└── backend/
    ├── requirements.txt
    ├── README.md
    ├── app/
    │   ├── config.py               # .env loader & runtime settings (CORS, limits, Gemini model)
    │   ├── main.py                 # FastAPI ASGI entrypoint
    │   ├── stdlib_server.py        # Zero-dependency parity HTTP server
    │   ├── api/routes/{health,analyze,resolve,brief}.py
    │   ├── core/
    │   │   ├── classification_engine.py
    │   │   ├── decision_slots.py   # 15 configurable decision slots across 9 categories
    │   │   ├── evidence_verifier.py
    │   │   ├── prioritization.py   # A × (S + E) ranking formula
    │   │   └── vague_terms.py      # 12 default subjective/vague phrase rules
    │   ├── domain/models.py
    │   ├── schemas/{brief,decisions,request,response}.py
    │   └── services/
    │       ├── ai_provider.py      # ConservativeFallbackExtractor
    │       ├── analysis_service.py # Request analysis & clarification question generation
    │       ├── brief_service.py    # Confirmed-only Project Brief builder
    │       ├── clarification_service.py
    │       ├── gemini_provider.py  # Gemini Two-Pass + Reply Evaluation + retry logic
    │       ├── reply_evaluation_service.py # Multi-turn reply verification & guardrails
    │       └── serializer.py
    └── tests/
        ├── run_stdlib_tests.py     # Zero-dependency regression suite (49 tests)
        ├── evaluate_golden_dataset.py # 25-sample 60/40 golden evaluation
        ├── golden_dataset.json
        └── test_*.py               # Pytest unit, contract & FastAPI route suites
```

---

## AI Integration & Verification Rules

- **Model & Key Security:** Configured server-side via `GEMINI_API_KEY` and `GEMINI_MODEL` (default `gemini-4-hydrogen`). No API keys are exposed in `VITE_*` browser variables or frontend bundles.
- **Two-Pass Stability Check:** Pass 1 extracts candidate interpretations and verbatim quotes; Pass 2 independently judges entailment on shuffled evidence (`entailed`, `compatible_unaddressed`, `contradicted`). Invalid/off-schema JSON triggers one strict-schema retry before falling back conservatively.
- **Deterministic Confirmation Gate:** Even when Gemini responds, Python `EvidenceVerifier` + `ClassificationEngine` allow `Confirmed` only if:
  1. Verbatim span exists inside the exact request or reply text at matching character offsets.
  2. No conflicting evidence exists for the slot.
  3. No blocking vague term is attached.
  4. At least one non-assumption candidate survives, and it is not flagged `Unknown/other`.
  5. Exactly one interpretation is `entailed` in both Pass 1 and Pass 2.
- **Conservative Fallback Mode:** When `GEMINI_API_KEY` is unset, timed out, or unavailable, `ConservativeFallbackExtractor` extracts candidate quotes and flags vague terms while guaranteeing **zero `Confirmed` requirements** (`0` false confirmations).

---

## PDF Export & Smart Version History

- **Exported Client Brief Sections (`src/services/pdfExport.ts`):** Includes only populated relevant sections while preserving strict Confirmed-only separation:
  1. Title Banner (Project title, client name, brief version label, generation date, status summary counts)
  2. Project Overview & Confirmed Objectives
  3. Confirmed Requirements with verbatim supporting client evidence quotes
  4. Functional, Non-Functional, Expected Features, Technology & Client Responsibilities (derived from Confirmed slots)
  5. Deliverables & Scope Checklist (`Completed`, `In Progress`, `Pending`)
  6. Unclear Requirements, Missing Information & Pending Clarification Questions
  7. Working Assumptions & Unsupported Inferences *(strictly quarantined)*
  8. Conflicting Information *(included when conflicts exist)*
  9. Project Risks & Dependencies *(included when recorded)*
  10. In-Scope & Out-of-Scope Register *(included when populated)*
  11. Scope Change Requests *(included when tracked, kept separate from original scope)*
  12. Limitations, Exclusions & Verification Notes
- **Version History (`src/utils/briefVersionHistory.ts`):** Tracks `v1`, `v2`, … snapshots per project ID, prevents identical duplicate saves, generates requirement/deliverable/assumption diffs between any two versions, handles corrupted JSON or `QuotaExceededError` gracefully, and synchronizes `backendSession` upon version restore so subsequent `Sync from Evidence` calls reflect the restored revision accurately.

---

## Installation & Local Setup

### Prerequisites
- **Node.js 22+** and **npm**
- **Python 3.11+**

### Steps

```bash
# 1. Install Node dependencies
npm install

# 2. (Optional) Create local .env from .env.example and set GEMINI_API_KEY
cp .env.example .env

# 3. (Optional for FastAPI / pytest) Create Python virtual environment and install backend packages
python3 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt
```

> **Note:** Even without installing FastAPI/Uvicorn packages into a `.venv`, the Node dev server (`vite.config.ts`) and unified server (`server.ts`) automatically launch `backend/app/stdlib_server.py` with identical API endpoints and business logic.

---

## Environment Variables

Defined in `.env.example` (never commit real secrets in `.env`):

| Variable | Scope | Default | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Backend | *(empty)* | Server-side Google Gemini API key; enables two-pass AI extraction |
| `GEMINI_MODEL` | Backend | `gemini-4-hydrogen` | Gemini model ID used by `GeminiProvider` |
| `AI_TIMEOUT_SECONDS` | Backend | `25.0` | Timeout per Gemini HTTP call |
| `MAX_REQUEST_CHARS` | Backend | `8000` | Maximum allowed client inquiry length |
| `MAX_REPLY_CHARS` | Backend | `4000` | Maximum allowed client reply length |
| `CORS_ORIGINS` | Backend | `localhost:3000,127.0.0.1:3000,localhost:5173,127.0.0.1:5173` | Allowed cross-origin origins (comma-separated or `*`) |
| `DECISION_SLOTS_CONFIG_PATH` | Backend | *(empty)* | Optional JSON override path for custom decision slots |
| `VAGUE_TERMS_CONFIG_PATH` | Backend | *(empty)* | Optional JSON override path for custom vague phrases |
| `PORT` / `HOST` | Unified Server | `3000` / `0.0.0.0` | Listening port/host for `server.ts` |
| `PARALLAX_BACKEND_HOST` / `PARALLAX_BACKEND_PORT` | Unified Server | `127.0.0.1` / `8010` | Python backend bind host/port |
| `PARALLAX_EXTERNAL_BACKEND` | Unified Server | *(unset)* | Set to skip spawning local Python child process |
| `PARALLAX_USE_VITE` | Unified Server | *(unset)* | Set `true` to force Vite dev middleware via `server.ts` |
| `VITE_API_BASE_URL` | Frontend | *(empty — same origin)* | Optional explicit backend URL for split frontend/backend hosting |
| `VITE_PROXY_TARGET` | Vite Dev | `http://127.0.0.1:8010` | Override dev proxy target when running backend separately |

---

## Running Frontend & Backend

### Unified Development Server (Recommended)
```bash
npm run dev
```
Starts Vite on `http://localhost:3000` and automatically spawns `backend/app/stdlib_server.py` on `127.0.0.1:8010` with `/health` and `/api` proxied seamlessly.

### Unified Production Runtime (`dist/` + Express Proxy + Python Backend)
```bash
npm run build
npm start
```
Builds optimized split chunks into `dist/` and runs `node server.ts` (`Express` serving static `dist/` assets + SPA fallback, launching `uvicorn app.main:app` if installed or `stdlib_server.py` otherwise, and proxying `/health`, `/api`, `/docs`, `/openapi.json`).

### Standalone Backend Options
```bash
# FastAPI + Uvicorn (interactive Swagger docs at http://127.0.0.1:8010/docs)
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8010

# Zero-dependency standard library server
python3 backend/app/stdlib_server.py
```

---

## Verified API Endpoints

| Method | Path | Request / Purpose | Validation & Output |
| --- | --- | --- | --- |
| `GET` | `/health` | Readiness & AI mode check | Returns `status`, `mode: "api"`, `ai_provider`, `ai_configured` |
| `POST` | `/api/v1/analyze` | `{ raw_request, title?, client_name? }` | Validates `10–8000` chars (`422` otherwise); returns `15` slots, `verified_spans`, `vague_terms`, `clarification_questions`, `priority_ranking`, `project_brief`, `session`, `analysis` |
| `POST` | `/api/v1/resolve` | `{ session, slot_id, client_reply, working_assumption?, question_id?, clarification_question?, evaluation_mode? }` | Validates reply (`<= 4000` chars); re-verifies slot evidence, conflicts, multi-turn completeness (`reply_evaluation`), `updated_slots`, `updated_clarification_questions`, `scope_validation`, `session` |
| `POST` | `/api/v1/brief` | `{ session, edited_overview?, edited_deliverables?, edited_working_assumptions? }` | Regenerates Confirmed-only `brief` & structured JSON while preserving edited overview/checklist progress and quarantining assumptions |
| `GET` | `/docs` & `/openapi.json` | API schema inspection | Swagger/HTML summary and OpenAPI 3.1 JSON |

---

## Testing Instructions

```bash
# 1. Backend standard-library unit, reply-intelligence & server contract tests (49 tests)
PYTHONDONTWRITEBYTECODE=1 python3 backend/tests/run_stdlib_tests.py -v

# 2. 25-sample Golden Dataset evaluation (375 slots across 60/40 tune/held-out split)
PYTHONDONTWRITEBYTECODE=1 python3 backend/tests/evaluate_golden_dataset.py

# 3. Frontend PDF export, Scope Register/Changes, Version History & Reload Persistence tests
npx tsx scripts/verify_pdf_and_version_history.ts

# 4. TypeScript type-checking & production Vite bundle check
npx tsc --noEmit
npm run build

# 5. Optional full pytest suite (when pytest & FastAPI dependencies are installed)
PYTHONPATH=backend pytest backend/tests -v
```

---

## Deployment Configuration

- **Single-Container / Unified Hosting (`npm run build && npm start`):** Runs `node server.ts` on `0.0.0.0:$PORT` (default `3000`), automatically selecting FastAPI (`backend/.venv` or system `uvicorn`) or zero-dependency `stdlib_server.py` on `127.0.0.1:8010`, serving `dist/` static bundles, and proxying `/api` and `/health` same-origin without CORS issues.
- **Split Frontend / Backend Hosting:** Build frontend via `npm run build` with `VITE_API_BASE_URL` pointing to the deployed Python backend URL, and set `CORS_ORIGINS` on the backend to include the frontend origin.
- **CI Pipeline:** `.github/workflows/ci.yml` executes stdlib tests, pytest, Golden Dataset evaluation, `tsc --noEmit`, and `vite build` on pushes/PRs to `main` and `master`.

---

## Known Limitations

1. **No Server-Side Database:** The Python backend is intentionally stateless. Workspace analyses, brief versions, scope change requests, scope register entries, and risks/dependencies persist per browser in `localStorage`.
2. **Domain Scope:** Decision slots are tailored to website & web-application discovery projects (`15` slots by default unless customized via `DECISION_SLOTS_CONFIG_PATH`).
3. **Live AI Requires `GEMINI_API_KEY`:** Without a server-side `GEMINI_API_KEY`, the backend operates safely in `conservative-fallback` mode and produces zero automatic `Confirmed` slots.
4. **Empirical Studies Not Conducted:** Round 1 academic deliverables (user interviews, agency survey, before/after time-saved benchmarks) have not yet been executed or measured.

---

## Implementation & Verification Status Matrix

| Capability | Status | Details |
| --- | --- | --- |
| Backend Analysis, Clarification & Reply Intelligence (`analyze`, `resolve`, `brief`) | **Implemented & Tested** | `49/49` stdlib regression tests + `25/25` golden dataset samples (`375/375` slots, `0` false confirmations) |
| Unified Production Server (`node server.ts` + `dist/` + `/api` proxy) | **Live Verified (Local)** | Verified locally (`200 OK` on `/`, `/health`, `/docs`, `analyze`, `resolve`, `brief` with both `Content-Length` and chunked bodies) |
| Client-Side PDF-1.4 Export, Version History, Restore Sync & Reload Persistence | **Implemented & Tested** | `6/6` TypeScript verification suites in `verify_pdf_and_version_history.ts` + `tsc --noEmit` + `vite build` (`0` chunk warnings) |
| Scope Change Tracker, Scope Register, Risk/Dependency Tracker, Scope Drift Detector | **Implemented & Integrated** | Integrated into `ProjectBriefPage`, `pdfExport.ts`, Markdown export, and `localStorage` |
| Live Google Gemini API Inference (`GEMINI_API_KEY`) | **Not Verified (Blocked)** | Provider code & mocked contract tests pass, but `GEMINI_API_KEY` is unset in this container environment |
| Public Cloud Deployment & GitHub Actions Runner | **Not Verified / External** | Public shared preview URL returns `404` until published externally; no `.git`, `gcloud`, or `docker` CLI in container |
