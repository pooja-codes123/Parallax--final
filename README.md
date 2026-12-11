# PARALLAX

See the scope. Spot the gaps. Align expectations.

- Live Application: https://parallaxscope.netlify.app/
- GitHub Repository: https://github.com/pateljulsi-oss/PARALLAX

PARALLAX is an evidence-driven project scope intelligence platform designed for freelancers and small web development teams. It transforms raw and ambiguous client inquiries into structured, verifiable requirements backed by exact source quotations.

It identifies vague language, detects missing decisions, prioritizes clarification requirements, evaluates client replies without automatically accepting assumptions, and generates an editable Confirmed-only Project Brief.

## Table of Contents

1. [Product Overview and Core Principle](#product-overview-and-core-principle)
2. [The Problem](#the-problem)
3. [How It Works](#how-it-works)
4. [Requirement Statuses](#requirement-statuses)
5. [Decision Categories](#decision-categories)
6. [Main Features](#main-features)
7. [Technology Stack](#technology-stack)
8. [System Architecture](#system-architecture)
9. [Project Structure](#project-structure)
10. [Run Locally](#run-locally)
11. [Backend Setup](#backend-setup)
12. [Frontend Setup](#frontend-setup)
13. [Configuration](#configuration)
14. [API Endpoints](#api-endpoints)
15. [Tests and Production Build](#tests-and-production-build)
16. [Deployment](#deployment)

## Product Overview and Core Principle

Core Principle:

AI extracts candidate interpretations. Deterministic Python verifies evidence and classifies status. Humans review, clarify, and decide.

PARALLAX is designed to preserve uncertainty instead of filling missing project details with AI-generated assumptions.

Every requirement extracted from a client inquiry or reply must pass strict verification against the original source text before it can become part of the confirmed project scope.

The current MVP:

- Analyzes website project inquiries.
- Evaluates 15 configurable decision slots.
- Uses a stateless backend without a database.
- Stores active analysis data in frontend memory during the browser session.
- Uses serialized API requests to resolve replies and regenerate project briefs.
- Provides an explicitly labeled Offline Demo Mode when the backend is unavailable.

## The Problem

Early-stage client inquiries are often incomplete or ambiguous.

For example:

`Build a modern, mobile-friendly website quickly.`

This request does not clearly explain:

- How many pages are required?
- Who will provide the website content?
- Who will provide images and branding assets?
- What functionality should the website include?
- What is the actual launch date?
- Who will manage hosting and domain configuration?
- Is maintenance included after launch?

Traditional AI tools may fill these gaps with reasonable-sounding assumptions and present them as confirmed requirements.

This can lead to:

- Scope creep.
- Miscommunication between clients and developers.
- Unexpected development work.
- Project delays.
- Repeated revisions.
- Uncompensated additional work.

PARALLAX addresses this problem by making every missing decision, assumption, contradiction, and vague phrase visible until sufficient evidence is available.

## How It Works

### Step 1: Enter a Client Request

Users can paste a client email, chat message, or discovery note containing 10–8,000 characters.

An optional project title and client name can also be provided.

Users can alternatively load one of the three built-in sample inquiries.

### Step 2: AI-Based Candidate Extraction

The backend uses Gemini AI when `GEMINI_API_KEY` is configured.

The extraction process includes:

- Pass 1: Structured requirement extraction.
- Pass 2: Independent shuffled entailment verification.

If Gemini is unavailable, the application uses a conservative fallback extractor.

### Step 3: Evidence Verification

The EvidenceVerifier checks:

- Exact character offsets.
- Valid source text.
- Non-empty evidence.
- Correct source type.
- Correct decision slot.
- Duplicate evidence identifiers.

Only evidence that passes verification can support a confirmed requirement.

### Step 4: Identify Missing and Vague Requirements

PARALLAX detects subjective expressions such as:

- Modern.
- Quickly.
- Simple.
- Clean.
- Professional.
- ASAP.
- User-friendly.

These phrases are highlighted with explanations and clarification prompts.

### Step 5: Prioritize Scope Gaps

The application assigns each unresolved requirement a priority score.

Priority Formula:

`Priority = A × (S + E)`

Where:

- A = Ambiguity.
- S = Scope Impact.
- E = Relative Effort.

Each factor is scored from 1 to 3.

### Step 6: Prepare Client Clarifications

Users can:

- Review clarification questions.
- Edit generated questions.
- Add custom questions.
- Copy individual questions.
- Copy all open questions.
- Track question status.

Available statuses:

`Pending`, `Asked`, `Answered`, `Deferred`.

PARALLAX does not automatically send messages or emails.

### Step 7: Resolve Client Replies

Users can paste client responses against a selected requirement.

The backend verifies new reply evidence and checks for conflicts.

Only verified, non-vague, non-conflicting evidence can move a requirement to Confirmed.

Working assumptions remain separate from confirmed requirements.

### Step 8: Generate the Project Brief

PARALLAX generates an editable Project Brief containing:

1. Project Overview.
2. Confirmed Requirements.
3. Deliverables Checklist.
4. Open Questions.
5. Working Assumptions.
6. To Be Confirmed.

Users can synchronize the brief with verified evidence and copy it in Markdown format.

## Requirement Statuses

Every decision slot is classified into one of three statuses.

| Status | Description | Default Ambiguity |
| --- | --- | --- |
| Confirmed | Supported by verified evidence and exactly one interpretation entailed in both passes. | 1 |
| Unclear | Evidence exists, but ambiguity, conflict, vague terms, or verification issues prevent confirmation. | 2 |
| Missing | No verified evidence supports the requirement. | 3 |

### Confirmed

A requirement becomes Confirmed only when all five verification conditions are satisfied:

1. At least one verified verbatim EvidenceSpan exists.
2. No conflicting evidence exists.
3. No blocking vague terms are present.
4. At least one grounded, non-assumption interpretation exists.
5. Exactly one interpretation is marked entailed in both Pass 1 and Pass 2.

Confirmed requirements are included in the Project Brief.

### Unclear

A requirement is Unclear when evidence exists but confirmation is blocked by:

- Conflicting evidence.
- Vague terminology.
- Pass 1 and Pass 2 disagreement.
- Multiple surviving interpretations.
- Assumption-only candidates.
- Lack of explicit entailment.

Unclear requirements are excluded from confirmed scope.

### Missing

A requirement is Missing when no verified evidence supports it.

Unverified, paraphrased, or incorrectly assigned evidence cannot change its status.

Missing requirements are listed for clarification.

## Decision Categories

PARALLAX evaluates 15 configurable decision slots across nine categories.

| Category | Decision Slots |
| --- | --- |
| Deliverable | Website purpose |
| Strategy | Target audience |
| Scope | Page count |
| Design | Design style, branding assets |
| Technical | Mobile responsiveness, integrations, SEO requirements, hosting and deployment |
| Features | Required features, forms and interactions |
| Content | Content responsibility, media responsibility |
| Timeline | Deadline |
| Operations | Maintenance and support |

The decision slot catalog is maintained in:

`backend/app/core/decision_slots.py`

Custom decision slot catalogs can be configured using `DECISION_SLOTS_CONFIG_PATH`.

## Main Features

1. Public Landing Page and Guided Workspace

- Professional landing page.
- Explanation of evidence-first workflow.
- Direct access to analysis and demo workspace.
- Sidebar and mobile navigation.
- Active request switcher.
- Backend connection status.

2. Two-Pass Gemini Extraction

- Structured JSON extraction.
- Exact quotation matching.
- Character offset alignment.
- Independent shuffled verification.
- Entailment classification.
- Strict schema validation.
- Automatic schema retry.

3. Deterministic Evidence Verification

The EvidenceVerifier rejects:

- Invalid character offsets.
- Empty evidence.
- Source text mismatches.
- Wrong source types.
- Unknown decision slots.
- Incorrect slot assignments.
- Duplicate evidence IDs.

4. Vague-Term Detection

Detects 12 default subjective terms:

`modern`, `simple`, `attractive`, `professional`, `user-friendly`, `easy to use`, `fast`, `quickly`, `asap`, `soon`, `clean`, `seamless`.

Each detected phrase includes its location, explanation, and clarification prompt.

5. Conservative Fallback Mode

When Gemini is unavailable or not configured, PARALLAX switches to ConservativeFallbackExtractor.

Fallback mode:

- Extracts regex-grounded evidence.
- Detects vague terms.
- Does not independently confirm requirements.
- Keeps every candidate unconfirmed.
- Produces zero Confirmed requirements.

6. Interactive Analysis Results

The Analysis Results page provides:

- Confirmed, Unclear, and Missing counters.
- Original client request.
- Interactive evidence highlights.
- Vague-term notifications.
- Requirement search and filters.
- Expandable requirement explanations.
- Prioritized clarification previews.

7. Scope Intelligence

- Priority-based requirement ranking.
- Interactive A, S, and E scoring.
- Automatic re-ranking.
- Transparent priority calculation.
- Clear distinction between clarification priority and project cost.

Priority scores do not estimate development hours, pricing, or delivery dates.

8. Client Clarification Studio

- Automatically generated clarification questions.
- Editable questions.
- Custom question creation.
- Requirement linking.
- Status tracking.
- Clipboard support.
- Question filtering.

9. Client Reply Resolution

- Client reply submission.
- Requirement-specific verification.
- Conflict detection.
- Vague-term blocker handling.
- Clarification status updates.
- Resolution audit trail.
- Separate working assumptions.

10. Confirmed-Only Project Brief

The Project Brief contains six sections:

1. Project Overview.
2. Confirmed Requirements.
3. Deliverables Checklist.
4. Open Questions.
5. Working Assumptions.
6. To Be Confirmed.

Unconfirmed requirements cannot be silently added to confirmed deliverables.

11. Dashboard and Offline Demo Mode

The dashboard provides:

- Active session analysis overview.
- Requirement status summaries.
- Chronological activity history.

Offline Demo Mode provides three sample inquiries for local demonstrations when the backend is unavailable.

## Technology Stack

### Frontend

| Technology | Purpose |
| --- | --- |
| React 19 | User interface |
| TypeScript | Type safety |
| Vite | Development server and build tool |
| Tailwind CSS 4 | Styling |
| Lucide React | Icons |
| Motion | Animations |
| Express | Unified production runtime proxy |
| Node.js 22+ | JavaScript runtime |

### Backend

| Technology | Purpose |
| --- | --- |
| Python 3.11+ | Backend runtime |
| FastAPI | REST API framework |
| Uvicorn | ASGI server |
| Pydantic 2 | Request and response validation |
| Google GenAI SDK | Gemini integration |
| urllib.request | Gemini REST fallback |
| pytest | Automated testing |
| httpx | API testing |
| Python unittest | Standard library testing |

### Hosting and CI/CD

| Service | Purpose |
| --- | --- |
| Netlify | Frontend hosting |
| Vercel | Backend hosting |
| GitHub | Source code management |
| GitHub Actions | Continuous integration |

## System Architecture

```mermaid
flowchart TD
    A["Browser SPA<br/>React + TypeScript + Vite"]

    A --> B["API Proxy / Express Server"]
    A -.-> D["Offline Demo Mode"]

    B --> C["FastAPI / Python Backend"]

    C --> E["Analysis Service"]

    E --> F["Gemini Provider"]
    E --> G["Conservative Fallback Extractor"]

    F --> H["Evidence Verification"]
    G --> H

    H --> I["Vague Term Detection"]
    I --> J["Requirement Classification"]

    J --> K["Priority Ranking"]
    K --> L["Clarification Service"]
    L --> M["Reply Resolution"]
    M --> N["Project Brief Service"]

    F --> O["Google Gemini API"]
```

### Architecture Principles

- Evidence-first requirement extraction.
- Deterministic verification.
- Separation of AI extraction and Python validation.
- No automatic assumption confirmation.
- Human-controlled clarification workflow.
- Stateless backend architecture.

## Project Structure

```text
PARALLAX/
│
├── .github/
│   └── workflows/
│       └── ci.yml
│
├── docs/
│   ├── PARALLAX_AUDIT_REPORT.md
│   ├── PARALLAX_Proposal_Round2.pdf
│   ├── ROUND2_SUBMISSION_CHECKLIST.md
│   └── generate_proposal_pdf.py
│
├── public/
│   └── assets/
│
├── src/
│   ├── components/
│   ├── data/
│   │   └── demoData.ts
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
│   │   ├── api.ts
│   │   └── demoAnalyzer.ts
│   ├── types/
│   ├── App.tsx
│   └── main.tsx
│
├── backend/
│   ├── app/
│   │   ├── api/
│   │   │   ├── dependencies.py
│   │   │   └── routes/
│   │   │       ├── analyze.py
│   │   │       ├── brief.py
│   │   │       ├── resolve.py
│   │   │       └── health.py
│   │   ├── core/
│   │   │   ├── classification_engine.py
│   │   │   ├── decision_slots.py
│   │   │   ├── evidence_verifier.py
│   │   │   └── vague_terms.py
│   │   ├── models/
│   │   │   └── schemas.py
│   │   ├── services/
│   │   │   ├── ai_provider.py
│   │   │   ├── gemini_provider.py
│   │   │   ├── analysis_service.py
│   │   │   ├── clarification_service.py
│   │   │   └── brief_service.py
│   │   ├── config.py
│   │   ├── main.py
│   │   └── stdlib_server.py
│   ├── tests/
│   ├── requirements.txt
│   └── README.md
│
├── .env.example
├── .dockerignore
├── index.html
├── metadata.json
├── package.json
├── server.ts
├── tsconfig.json
├── vite.config.ts
├── README.md
└── bun.lock
```

Note: This is a representative project structure. Refer to the actual repository for the latest filenames and directories.

## Run Locally

### Prerequisites

Install:

- Node.js 22 or later.
- npm.
- Python 3.11 or later.
- Git.

Verify installations:

```bash
node --version
npm --version
python --version
git --version
```

1. Clone the Repository

```bash
git clone https://github.com/pateljulsi-oss/PARALLAX.git
cd PARALLAX
```

2. Install Frontend Dependencies

```bash
npm install
```

3. Configure Environment Variables

Create a `.env` file in the project root using `.env.example` as a reference.

Add the required backend and frontend configuration.

4. Configure Backend

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment.

Windows:

```bash
.venv\Scripts\activate
```

Linux / macOS:

```bash
source .venv/bin/activate
```

Install Python dependencies:

```bash
pip install -r requirements.txt
```

5. Start the Application

Return to the project root:

```bash
cd ..
```

Start the application using the development command configured in `package.json`:

```bash
npm run dev
```

Open the local URL displayed by Vite in your terminal.

## Backend Setup

The backend can run independently for development and API testing.

Activate the Python virtual environment:

```bash
cd backend
.venv\Scripts\activate
```

Install dependencies if not already installed:

```bash
pip install -r requirements.txt
```

Start the FastAPI application:

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8010
```

Backend base URL:

```bash
http://127.0.0.1:8010
```

API documentation:

```bash
http://127.0.0.1:8010/docs
```

Health check:

```bash
http://127.0.0.1:8010/health
```

### Standard Library Backend

PARALLAX also includes a zero-dependency parity server:

backend/app/stdlib_server.py

It uses Python's built-in HTTP server functionality and provides an alternative backend execution path.

Refer to the backend README and current configuration for its exact startup command.

## Frontend Setup

The frontend uses React, TypeScript, and Vite.

Install dependencies:

```bash
npm install
```

Start development server:

```bash
npm run dev
```

Create a production build:

```bash
npm run build
```

Preview the production build:

```bash
npm run preview
```

The Vite configuration provides local API proxying and supports the configured backend execution mode.

## Configuration

PARALLAX uses environment variables for backend configuration and AI integration.

### Gemini Configuration

| Variable | Description |
| --- | --- |
| "GEMINI_API_KEY" | API key for Google Gemini |
| "GEMINI_MODEL" | Gemini model identifier |
| "DECISION_SLOTS_CONFIG_PATH" | Optional custom decision slot configuration |
| "VAGUE_TERMS_CONFIG_PATH" | Optional custom vague-term configuration |

### Frontend Configuration

| Variable | Description |
| --- | --- |
| "VITE_API_BASE_URL" | Optional backend API base URL |

### Example Environment Configuration

```bash
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=your_supported_gemini_model
```

```bash
VITE_API_BASE_URL=http://127.0.0.1:8010
```

The example above is illustrative. Use the actual variable names and defaults supported by the current application configuration.

### Security Notes

- Never commit `.env` files.
- Never expose Gemini API keys in frontend code.
- Store production secrets in hosting provider environment settings.
- Use `.env.example` only for documenting variable names.
- Do not share private API keys publicly.

## API Endpoints

PARALLAX provides REST API endpoints for analysis, reply resolution, and project brief generation.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | "/health" | Check backend availability |
| POST | "/api/v1/analyze" | Analyze client project inquiries |
| POST | "/api/v1/resolve" | Evaluate client replies |
| POST | "/api/v1/brief" | Generate or synchronize Project Brief |

1. Health Check

```bash
GET /health
```

Checks whether the backend service is available.

2. Analyze Client Request

```bash
POST /api/v1/analyze
Content-Type: application/json
```

Purpose:

- Accept client inquiry text.
- Extract candidate interpretations.
- Verify evidence.
- Detect vague terms.
- Classify decision slots.
- Generate clarification information.

3. Resolve Client Reply

```bash
POST /api/v1/resolve
Content-Type: application/json
```

Purpose:

- Accept a client reply.
- Associate it with a selected decision slot.
- Verify reply evidence.
- Detect conflicts.
- Update requirement status when verification succeeds.
- Preserve working assumptions separately.

4. Generate Project Brief

```bash
POST /api/v1/brief
Content-Type: application/json
```

Purpose:

- Compile confirmed requirements.
- Synchronize editable brief information.
- Exclude unconfirmed deliverables.
- Generate structured Project Brief content.

For exact request and response schemas, refer to the Pydantic models in:

backend/app/models/schemas.py

Interactive API documentation is available at the backend `/docs` endpoint when FastAPI is running.

## Tests and Production Build

PARALLAX includes automated tests for backend verification and frontend production readiness.

### Backend Tests

Activate the Python virtual environment:

```bash
cd backend
```

Run pytest:

```bash
pytest
```

Run Python unittest:

```bash
python -m unittest discover -s tests
```

### Frontend Type Checking

From the project root:

```bash
npx tsc --noEmit
```

### Production Build

```bash
npm run build
```

### Continuous Integration

The GitHub Actions workflow is located at:

.github/workflows/ci.yml

The CI workflow is designed to validate:

- Python standard-library tests.
- Pytest test suite.
- Golden dataset checks.
- TypeScript compilation.
- Vite production build.

## Deployment

PARALLAX uses separate hosting services for the frontend and backend.

### Frontend Deployment

Platform: Netlify

Live URL:

https://parallaxscope.netlify.app/

The frontend is built using Vite and deployed as a static web application.

### Backend Deployment

Platform: Vercel

Live URL:

https://parallax-backend-two.vercel.app/

The backend provides the API endpoints used by the frontend.

### Deployment Checklist

Before deployment:

- Verify frontend production build.
- Verify backend health endpoint.


> **Note:** The source text provided for this README ended partway through the deployment checklist. The incomplete final bullet was removed rather than guessed. The remaining sections listed in the original contents page were not present in the supplied text.
