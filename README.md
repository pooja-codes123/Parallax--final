# PARALLAX

**See the scope. Spot the gaps. Align expectations.**

- **Team:** Team ELVORA (`Julsi Patel`, `Pooja Jangid`, `Anjali Yadav`)
- **Institution:** UPL University Of Sustainable Technology
- **GitHub Repositories:** [PARALLAX](https://github.com/pateljulsi-oss/PARALLAX) · [Parallax-Team](https://github.com/poojajangid43670-commits/Parallax-Team)
- **Documented Split-Hosting URLs (External):**
  - **Frontend:** https://parallaxscope.netlify.app/
  - **Backend:** https://parallax-backend-two.vercel.app/
  - *External hosting status has not been independently verified inside this workspace.*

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

> "Build a modern, mobile-friendly website quickly."

leaves critical engineering and scope questions unanswered:

- How many pages or views are expected?
- Who supplies written copy, photography, and brand assets?
- Which interactive features or third-party integrations are required?
- What is the actual launch date rather than "quickly"?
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

### 1. Evidence-Grounded Intake & Highlight Inspection

(`NewAnalysisPage`, `AnalysisResultsPage`)

- Analyzes client requests (`10–8,000` characters) across **15 website decision slots** spanning 9 categories.
- Displays the original request side-by-side with clickable `Confirmed`, `Unclear`, and `Missing` requirement cards and character-offset highlights.
- Detects **12 default subjective/vague expressions**: `modern`, `simple`, `attractive`, `professional`, `user-friendly`, `easy to use`, `fast`, `quickly`, `asap`, `soon`, `clean`, and `seamless`.

### 2. Scope Intelligence Ranking

(`ScopeIntelligencePage`)

- Ranks unresolved items using the transparent formula:

  `Priority = A × (S + E)`

  Where:
  - `A` = Ambiguity
  - `S` = Scope Impact
  - `E` = Relative Effort

  Each factor is scored from `1–3`, giving a total range of `2–18`.

- Supports interactive score overrides without ever inventing cost estimates, developer hours, or delivery dates.

### 3. Human-Controlled Client Clarification Studio

(`ClientClarificationPage`)

- Generates tailored clarification questions linked to specific decision slots.
- Tracks question statuses: `Pending`, `Asked`, `Answered`, and `Deferred`.
- Allows inline editing, adding custom questions, filtering, and one-click clipboard copy.
- PARALLAX never emails or messages clients automatically.

### 4. Advanced Clarification Intelligence & Reply Resolution

(`ReplyResolutionPage`, `reply_evaluation_service.py`)

- Evaluates client replies with four outcomes:
  - `answered`
  - `partially_answered`
  - `unanswered`
  - `unclear`

- Includes four issue diagnostics:
  - `incomplete`
  - `vague`
  - `irrelevant`
  - `contradictory`

- Enforces cumulative multi-turn reply checking across follow-up answers.
- Detects cross-slot irrelevant answers.
- Flags tentative or conditional commitments.
- Detects conflicting replies.
- Tracks working assumptions strictly separately from confirmed scope.

### 5. Confirmed-Only Editable Project Brief & Deliverables Checklist

(`ProjectBriefPage`)

- Auto-generates deliverables strictly from `Confirmed` requirements.
- Quarantines `Working Assumptions`, `To Be Confirmed` items, and `Unsupported Inferences`.
- Syncs bi-directionally with `POST /api/v1/brief` so manual brief edits preserve verified constraints.

### 6. Post-Analysis Scope Governance Add-Ons

(`src/components/brief/`)

- **Scope Change Request Tracker (`ScopeChangeTracker`):** Tracks post-analysis requests (`Pending` / `Approved` / `Rejected`) separately from original confirmed scope.
- **In-Scope & Out-of-Scope Register (`ScopeRegister`):** Maintains delivery boundaries (`Included` / `Completed` versus explicit exclusions), with optional manual imports from confirmed requirements or reviewed change requests.
- **Project Risk & Dependency Tracker (`RiskAndDependencyTracker`):** Logs risks (`High` / `Medium` / `Low`, mitigation, status) and client/internal dependencies, with optional suggestions from missing requirements or out-of-scope exclusions.
- **Evidence-Based Scope Drift Detector (`ScopeDriftDetector`):** Compares current scope additions against original confirmed evidence strictly on demand without delaying initial analysis.

### 7. Professional Multi-Page PDF Export & Markdown Export

(`src/services/pdfExport.ts`)

- Generates multi-page PDF-1.4 documents purely client-side.
- Supports wrapped typography and sanitized Unicode characters.
- Includes accurate `Page X of Y` footers.

### 8. Smart Brief Version History & Cross-Reload Persistence

(`briefVersionHistory.ts`, `analysisStorage.ts`)

- Saves named snapshots with duplicate prevention.
- Compares snapshots side-by-side (`added`, `modified`, `removed` requirements, deliverables, and assumptions).
- Restores older versions with full backend session synchronization.
- Persists workspace analyses and active selection across browser reloads in `localStorage`.
- Keeps the guided `interactive-demo-sample` isolated.

### 9. Interactive Demo Workspace & Explicit Offline Fallback

- Includes a step-by-step guided interactive demo.
- Provides an explicitly labeled Offline Demo Mode (`demoAnalyzer.ts`) when backend endpoints are unreachable.

---

## Complete Workflow

1. **Paste Client Request:** Enter a client inquiry (`10–8,000` characters) on New Analysis or select a preset inquiry.
2. **Analyze & Verify (`POST /api/v1/analyze`):** Gemini, or `ConservativeFallbackExtractor` when unconfigured, proposes interpretations. Python `EvidenceVerifier` validates exact substrings and offsets before classification into `Confirmed`, `Unclear`, or `Missing`.
3. **Inspect Evidence Highlights:** Review exact quotes and vague-term blockers on Analysis Results.
4. **Prioritize Unknowns:** Use the `A × (S + E)` scoring formula on Scope Intelligence.
5. **Prepare & Copy Questions:** Manage clarification questions on Client Clarification (`Pending` → `Asked`) and send them manually outside PARALLAX.
6. **Evaluate Client Replies (`POST /api/v1/resolve`):** Evaluate replies against specific slots and questions, storing unconfirmed notes strictly in Working Assumptions.
7. **Review Governance Modules:** Use Deliverables Checklist, Scope Change Requests, In-Scope/Out-of-Scope Register, Risks & Dependencies, and Scope Drift Detector.
8. **Snapshot & Compare Versions:** Restore earlier revisions safely across frontend state and backend session payloads.
9. **Export Client Brief (`POST /api/v1/brief` + PDF/Markdown):** Generate the structured client brief for review and sign-off.

---

## System Architecture

```mermaid
flowchart TD
    SPA["Browser SPA (React 19 + Vite Code-Split Pages)"]
    LS[("localStorage: Workspace Analyses, Brief Versions, Scope Register, Changes, Risks")]
    PROXY["Unified Server / Dev Proxy: server.ts (Express) or Vite Dev Server"]
    PY["Python Backend: FastAPI (app.main) or stdlib_server.py"]
    GEMINI["GeminiProvider: Pass 1 + Shuffled Pass 2"]
    FALLBACK["ConservativeFallbackExtractor: Zero Confirmed Requirements"]
    VERIFIER["Deterministic EvidenceVerifier + ClassificationEngine + VagueTerms"]
    REPLY["ReplyEvaluationService: Multi-Turn Completeness + Conflict Guard"]
    BRIEF["BriefService & pdfExport.ts: Confirmed-Only Brief + PDF-1.4 Export"]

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

- **React 19**
- **TypeScript**
- **Tailwind CSS 4**
- **Lucide React**
- **Vite 8** with route-level `React.lazy` + `Suspense` splitting and vendor chunks (`vendor-react`, `vendor-icons`).
- **Express 4 (`server.ts`)** + **dotenv** for unified production static serving (`dist/`) and backend proxying.

### Backend & Verification

- **Python 3.11+**
- **FastAPI**, **Uvicorn**, and **Pydantic v2** (`backend/app/main.py`).
- **Zero-dependency Python HTTP Parity Server** (`backend/app/stdlib_server.py`).
- **Google Gemini Integration** via `google-genai` SDK and `urllib.request` REST transport (`backend/app/services/gemini_provider.py`).
- Automated testing using Python standard-library tests, golden dataset evaluation, pytest, and TypeScript verification scripts.

---

## Frontend & Backend Project Structure

```text
PARALLAX/
├── .github/
│   └── workflows/
│       └── ci.yml
│
├── .env.example
├── index.html
├── metadata.json
├── package.json
├── server.ts
├── vite.config.ts
│
├── scripts/
│   └── verify_pdf_and_version_history.ts
│
├── docs/
│   ├── PARALLAX_AUDIT_REPORT.md
│   ├── PARALLAX_Proposal_Round2.pdf
│   ├── ROUND2_SUBMISSION_CHECKLIST.md
│   └── generate_proposal_pdf.py
│
├── src/
│   ├── App.tsx
│   │
│   ├── data/
│   │   ├── demoData.ts
│   │   └── interactiveDemo.ts
│   │
│   ├── components/
│   │   ├── brief/
│   │   │   ├── BriefVersionHistory.tsx
│   │   │   ├── RiskAndDependencyTracker.tsx
│   │   │   ├── ScopeChangeTracker.tsx
│   │   │   ├── ScopeDriftDetector.tsx
│   │   │   └── ScopeRegister.tsx
│   │   │
│   │   ├── demo/
│   │   │   └── InteractiveDemoGuide.tsx
│   │   │
│   │   ├── layout/
│   │   │   ├── LandingNavbar.tsx
│   │   │   └── WorkspaceShell.tsx
│   │   │
│   │   └── ui/
│   │       ├── CopyButton.tsx
│   │       └── StatusBadge.tsx
│   │
│   ├── pages/
│   │   ├── LandingPage.tsx
│   │   ├── DashboardPage.tsx
│   │   ├── NewAnalysisPage.tsx
│   │   ├── AnalysisResultsPage.tsx
│   │   ├── ScopeIntelligencePage.tsx
│   │   ├── ClientClarificationPage.tsx
│   │   ├── ReplyResolutionPage.tsx
│   │   └── ProjectBriefPage.tsx
│   │
│   ├── services/
│   │   ├── api.ts
│   │   ├── demoAnalyzer.ts
│   │   └── pdfExport.ts
│   │
│   ├── types/
│   │   └── parallax.ts
│   │
│   └── utils/
│       ├── analysisStorage.ts
│       ├── briefVersionHistory.ts
│       ├── riskAndDependencies.ts
│       ├── scopeChangeRequests.ts
│       └── scopeRegister.ts
│
└── backend/
    ├── requirements.txt
    ├── README.md
    │
    ├── app/
    │   ├── config.py
    │   ├── main.py
    │   ├── stdlib_server.py
    │   │
    │   ├── api/
    │   │   └── routes/
    │   │       ├── health.py
    │   │       ├── analyze.py
    │   │       ├── resolve.py
    │   │       └── brief.py
    │   │
    │   ├── core/
    │   │   ├── classification_engine.py
    │   │   ├── decision_slots.py
    │   │   ├── evidence_verifier.py
    │   │   ├── prioritization.py
    │   │   └── vague_terms.py
    │   │
    │   ├── domain/
    │   │   └── models.py
    │   │
    │   ├── schemas/
    │   │   ├── brief.py
    │   │   ├── decisions.py
    │   │   ├── request.py
    │   │   └── response.py
    │   │
    │   ├── services/
    │   │   ├── ai_provider.py
    │   │   ├── analysis_service.py
    │   │   ├── brief_service.py
    │   │   ├── clarification_service.py
    │   │   ├── gemini_provider.py
    │   │   ├── reply_evaluation_service.py
    │   │   └── serializer.py
    │   │
    │   └── tests/
    │       ├── run_stdlib_tests.py
    │       ├── evaluate_golden_dataset.py
    │       ├── golden_dataset.json
    │       └── test_*.py
```

---

## AI Integration & Verification Rules

- **Model & Key Security:** Configured server-side via `GEMINI_API_KEY` and `GEMINI_MODEL` (default `gemini-4-hydrogen`). No API keys are exposed in `VITE_*` browser variables or frontend bundles.
- **Two-Pass Stability Check:** Pass 1 extracts candidate interpretations and verbatim quotes. Pass 2 independently judges entailment on shuffled evidence (`entailed`, `compatible_unaddressed`, `contradicted`).
- Invalid or off-schema JSON triggers one strict-schema retry before conservative fallback.
- **Deterministic Confirmation Gate:** Python `EvidenceVerifier` and `ClassificationEngine` allow `Confirmed` only if:
  1. A verbatim span exists inside the exact request or reply text at matching character offsets.
  2. No conflicting evidence exists for the slot.
  3. No blocking vague term is attached.
  4. At least one non-assumption candidate survives, and it is not flagged `Unknown/other`.
  5. Exactly one interpretation is `entailed` in both Pass 1 and Pass 2.
- **Conservative Fallback Mode:** When `GEMINI_API_KEY` is unset, timed out, or unavailable, `ConservativeFallbackExtractor` extracts candidate quotes and flags vague terms while guaranteeing zero `Confirmed` requirements.

---

## PDF Export & Smart Version History

### PDF Export

(`src/services/pdfExport.ts`)

The client-side PDF export supports populated relevant sections while preserving Confirmed-only separation:

1. Title Banner: Project title, client name, brief version label, generation date, and status summary counts.
2. Project Overview & Confirmed Objectives.
3. Confirmed Requirements with verbatim supporting client evidence quotes.
4. Functional, Non-Functional, Expected Features, Technology & Client Responsibilities.
5. Deliverables & Scope Checklist (`Completed`, `In Progress`, `Pending`).
6. Unclear Requirements, Missing Information & Pending Clarification Questions.
7. Working Assumptions & Unsupported Inferences.
8. Conflicting Information, when conflicts exist.
9. Project Risks & Dependencies, when recorded.
10. In-Scope & Out-of-Scope Register, when populated.
11. Scope Change Requests, when tracked.
12. Limitations, Exclusions & Verification Notes.

### Version History

(`src/utils/briefVersionHistory.ts`)

- Tracks `v1`, `v2`, … snapshots per project ID.
- Prevents identical duplicate saves.
- Generates requirement, deliverable, and assumption diffs between versions.
- Handles corrupted JSON and `QuotaExceededError` gracefully.
- Synchronizes `backendSession` upon version restore so subsequent Sync from Evidence calls reflect the restored revision accurately.

---

## Installation & Local Setup

### Prerequisites

- **Node.js 22+**
- **npm**
- **Python 3.11+**

### Steps

```bash
# 1. Install Node dependencies
npm install

# 2. (Optional) Create local environment configuration
cp .env.example .env

# 3. (Optional for FastAPI / pytest) Create Python virtual environment
python3 -m venv backend/.venv

# Activate the virtual environment (Linux/macOS)
source backend/.venv/bin/activate

# Install backend packages
pip install -r backend/requirements.txt
```

**Windows activation:**

```powershell
backend\.venv\Scripts\Activate.ps1
```

**Note:** The Node development server (`vite.config.ts`) and unified server (`server.ts`) are documented to launch `backend/app/stdlib_server.py` when the standard-library runtime is selected.

---

## Environment Variables

Defined in `.env.example`. Never commit real secrets in `.env`.

| Variable | Scope | Default | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | Backend | Empty | Server-side Google Gemini API key |
| `GEMINI_MODEL` | Backend | `gemini-4-hydrogen` | Gemini model ID |
| `AI_TIMEOUT_SECONDS` | Backend | `25.0` | Timeout per Gemini HTTP call |
| `MAX_REQUEST_CHARS` | Backend | `8000` | Maximum client inquiry length |
| `MAX_REPLY_CHARS` | Backend | `4000` | Maximum client reply length |
| `CORS_ORIGINS` | Backend | Local origins | Allowed cross-origin origins |
| `DECISION_SLOTS_CONFIG_PATH` | Backend | Empty | Optional decision-slot configuration |
| `VAGUE_TERMS_CONFIG_PATH` | Backend | Empty | Optional vague-term configuration |
| `PORT` / `HOST` | Unified Server | `3000` / `0.0.0.0` | Unified server host and port |
| `PARALLAX_BACKEND_HOST` / `PARALLAX_BACKEND_PORT` | Unified Server | `127.0.0.1` / `8010` | Python backend bind host and port |
| `PARALLAX_EXTERNAL_BACKEND` | Unified Server | Unset | Skip spawning local Python child process |
| `PARALLAX_USE_VITE` | Unified Server | Unset | Force Vite dev middleware via `server.ts` |
| `VITE_API_BASE_URL` | Frontend | Empty | Optional explicit backend URL |
| `VITE_PROXY_TARGET` | Vite Dev | `http://127.0.0.1:8010` | Development proxy target |

---

## Running Frontend & Backend

### Unified Development Server (Recommended)

```bash
npm run dev
```

The documented configuration starts Vite on `http://localhost:3000` and launches the Python backend on `127.0.0.1:8010`, with `/health` and `/api` proxied.

### Unified Production Runtime

```bash
npm run build
npm start
```

Builds optimized chunks into `dist/` and runs `node server.ts`.

### Standalone Backend Options

FastAPI + Uvicorn:

```bash
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8010
```

Standard-library server:

```bash
python3 backend/app/stdlib_server.py
```

---

## Verified API Endpoints

| Method | Path | Request / Purpose | Validation & Output |
|---|---|---|---|
| `GET` | `/health` | Readiness and AI mode check | Returns `status`, `mode`, `ai_provider`, `ai_configured` |
| `POST` | `/api/v1/analyze` | `{ raw_request, title?, client_name? }` | Validates `10–8000` characters; returns slots, verified spans, vague terms, clarification questions, priority ranking, project brief, session and analysis |
| `POST` | `/api/v1/resolve` | `{ session, slot_id, client_reply, working_assumption?, question_id?, clarification_question?, evaluation_mode? }` | Validates reply length; returns reply evaluation, updated slots, updated clarification questions, scope validation and session |
| `POST` | `/api/v1/brief` | `{ session, edited_overview?, edited_deliverables?, edited_working_assumptions? }` | Generates Confirmed-only brief while preserving supported edits and quarantining assumptions |
| `GET` | `/docs` | API documentation | Swagger UI |
| `GET` | `/openapi.json` | API schema | OpenAPI JSON |

---

## Testing Instructions

```bash
# 1. Backend standard-library regression tests
PYTHONDONTWRITEBYTECODE=1 python3 backend/tests/run_stdlib_tests.py -v

# 2. Golden Dataset evaluation
PYTHONDONTWRITEBYTECODE=1 python3 backend/tests/evaluate_golden_dataset.py

# 3. Frontend PDF export, scope governance and version history tests
npx tsx scripts/verify_pdf_and_version_history.ts

# 4. TypeScript type checking
npx tsc --noEmit

# 5. Production frontend build
npm run build

# 6. Optional full pytest suite
PYTHONPATH=backend pytest backend/tests -v
```

### End-to-End Workflow Validation

1. Submit a client project request.
2. Run analysis.
3. Review Evidence Breakdown.
4. Inspect Confirmed, Unclear, and Missing requirements.
5. Review clarification questions.
6. Submit a client reply.
7. Resolve the selected requirement.
8. Generate and review the Project Brief.
9. Export PDF/Markdown.
10. Verify version history and restoration.

---

## Deployment Configuration

### Frontend

- **Hosting:** Netlify
- **Documented URL:** https://parallaxscope.netlify.app/

### Backend

- **Hosting:** Vercel
- **Documented URL:** https://parallax-backend-two.vercel.app/

### Split Hosting Configuration

- Build the frontend using `npm run build`.
- Configure `VITE_API_BASE_URL` to point to the deployed backend.
- Set `CORS_ORIGINS` on the backend to include the frontend origin.
- Configure `GEMINI_API_KEY` and other backend variables in the hosting provider's environment settings.

### Unified Hosting

The documented unified runtime uses:

```bash
npm run build
npm start
```

It runs `node server.ts`, serves static `dist/` assets, and proxies `/api` and `/health`.

### CI Pipeline

The documented GitHub Actions workflow is:

`.github/workflows/ci.yml`

It executes standard-library backend tests, pytest, Golden Dataset evaluation, TypeScript checking, and Vite build on configured pushes and pull requests.

---

## Known Limitations

1. **No Server-Side Database:** The Python backend is intentionally stateless. Workspace analyses, brief versions, scope change requests, scope register entries, and risks/dependencies persist per browser in `localStorage`.
2. **Domain Scope:** Decision slots are tailored to website and web-application discovery projects, with 15 default slots unless customized.
3. **Live AI Requires `GEMINI_API_KEY`:** Without the server-side key, the backend operates in conservative-fallback mode and produces zero automatic Confirmed slots.
4. **Empirical Studies Not Conducted:** User interviews, agency surveys, and before/after time-saved benchmarks have not yet been executed or measured.

---

## Implementation & Verification Status Matrix

| Capability | Status | Details |
|---|---|---|
| Backend Analysis, Clarification & Reply Intelligence | Implemented & Tested (as documented) | 49/49 standard-library regression tests and 25/25 golden dataset samples; 375/375 slots and 0 false confirmations reported |
| Unified Production Server | Live Verified (Local, as documented) | Local checks reported for `/`, `/health`, `/docs`, `analyze`, `resolve`, and `brief` |
| Client-Side PDF Export, Version History & Reload Persistence | Implemented & Tested (as documented) | 6/6 TypeScript verification suites, TypeScript check and Vite build reported |
| Scope Change Tracker, Scope Register, Risk/Dependency Tracker, Scope Drift Detector | Implemented & Integrated (as documented) | Integrated into Project Brief, PDF export, Markdown export and localStorage |
| Live Google Gemini API Inference | Not Verified (Blocked, as documented) | Provider code and mocked contract tests pass; live key was unset in the documented container environment |
| Public Cloud Deployment & GitHub Actions Runner | Not Independently Verified | External deployment and runner status require separate verification |

---

## Project Vision

PARALLAX aims to make project requirements easier to understand, discuss, and validate.

By connecting requirements to evidence, identifying unresolved decisions, and keeping assumptions separate from confirmed scope, PARALLAX helps clients and development teams begin projects with clearer expectations.

**See the scope. Spot the gaps. Align expectations.**
