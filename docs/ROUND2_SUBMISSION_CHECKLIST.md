# PARALLAX — Round 2 Final Submission Checklist

**Updated:** 2026-12-05 (Final Round 2 Completion Pass)  
**Original Proposal Audited:** [`public/assets/aistudio/PARALLAX_Project_Proposal_3f7e0e65.pdf`](../public/assets/aistudio/PARALLAX_Project_Proposal_3f7e0e65.pdf) (28 pages, Team AETHER, 4 Dec 2026)  
**Detailed Traceability Report:** [`docs/PARALLAX_AUDIT_REPORT.md`](PARALLAX_AUDIT_REPORT.md)

---

## 1. Round 1 Proposal Traceability Summary (28 Pages, 52 Mapped Items)
- **Fully Implemented and Verified:** `30 / 52` items (`57.7%`)
- **Implemented but Not Verified:** `1 / 52` items (`.github/workflows/ci.yml` added; remote GitHub Actions execution awaits push)
- **Partially Implemented:** `10 / 52` items
- **Not Implemented:** `4 / 52` items (empirical interviews/survey/feedback/chatbot comparison + Page 22 metrics + Page 27 Round 3 scope)
- **Blocked:** `5 / 52` items (live Gemini API key/baseline metrics, external Cloud Run deploy, GitHub push & `.git` commit history)
- **Not Applicable:** `2 / 52` items (Page 8 QVscribe/Bonsai desk research noting untested vendor claims; Page 28 bibliography `[1]–[8]`)

---

## 2. Verification & Runtime Checks Completed
- **Standalone FastAPI / Uvicorn Runtime Verified (`uvicorn app.main:app --app-dir backend --port 8011`):**
  - `GET /health` -> `HTTP 200`
  - `GET /docs` -> `HTTP 200`
  - `POST /api/v1/analyze` -> `HTTP 200` (`15` slots, `0` Confirmed in fallback, `unknown_other_guard_active: True`)
  - `POST /api/v1/resolve` -> `HTTP 200` (reply updates linked clarification workflow to `Answered`)
  - `POST /api/v1/brief` -> `HTTP 200` (`0` Confirmed items leaked)
- **Backend Pytest Suite:** `34 / 34` passed (`PYTHONPATH=backend backend/.venv/bin/pytest backend/tests -v`)
- **Stdlib Regression Suite:** `28 / 28` passed (`python3 backend/tests/run_stdlib_tests.py -v`)
- **Golden Dataset (`25` samples, `60% / 40%` Split):**
  - `tune_60_pct` (`15` samples / `225` slots): `0` fallback false confirmations; `225/225` (`1.0`) pipeline matches
  - `held_out_test_40_pct` (`10` samples / `150` slots): `0` fallback false confirmations; `150/150` (`1.0`) pipeline matches
  - Overall: `0/375` fallback false confirmations, `28/28` vague terms caught, `2/2` adversarial spans rejected, `25/25` replies matched, `0` brief leakage violations
- **Frontend Check:** `npx tsc --noEmit` (`0` errors) and Vite production build (`npm run build`)

---

## 3. Code-Level Audit Fixes Completed in Final Pass
1. **Added `.github/workflows/ci.yml`**: Automates `run_stdlib_tests.py`, `pytest backend/tests`, `evaluate_golden_dataset.py`, `npx tsc --noEmit`, and `npm run build` on push/PR.
2. **Single Invalid-JSON Schema Retry (`gemini_provider.py`)**: `_call_validated_json` retries malformed or off-schema JSON responses once with a strict schema reminder before falling back conservatively (`0` Confirmed).
3. **Explicit `CandidateVerdict` Enum & `Unknown/other` Guard (`models.py`, `classification_engine.py`, `decisions.py`, `serializer.py`)**: Added `entailed | compatible_unaddressed | contradicted`, `is_unknown_other`, and `unknown_other_guard_active` with invariant tests proving non-entailed or `Unknown/other` entries never reach `Confirmed`.
4. **Enforced `60% / 40%` Golden Dataset Split (`evaluate_golden_dataset.py`, `test_golden_dataset.py`)**: Explicitly tracks `tune_60_pct` (`15` samples) and `held_out_test_40_pct` (`10` samples).

---

## 4. Public Project URL & GitHub Sync Status
- **Public URL (`https://ais-pre-tshwbimmzlrwhonvowou7z-1029092555223.asia-east1.run.app`)**: **BLOCKED (`HTTP 404`)** — `docker` and `gcloud` CLIs are absent in container.
- **Dev Preview URL (`https://ais-dev-tshwbimmzlrwhonvowou7z-1029092555223.asia-east1.run.app`)**: Active behind AI Studio authentication.
- **GitHub Repo (`https://github.com/poojajangid43670-commits/Parallax-Team`)**: **BLOCKED** — container workspace has no `.git` metadata or `gh` credentials.
- **Live Gemini API (`GEMINI_API_KEY`)**: **BLOCKED** — `GEMINI_API_KEY` is unset in container environment.

---

## 5. Remaining Blockers & Exact User Actions Required
- [ ] **Push files to GitHub** from your local git checkout (`git add . && git commit && git push`) so `.github/workflows/ci.yml` executes on GitHub Actions.
- [ ] **Provision server-side `GEMINI_API_KEY` & deploy Cloud Run** using `Dockerfile` (`docker build` + `gcloud run deploy --port 3000 --set-env-vars GEMINI_API_KEY=... --allow-unauthenticated`).
- [ ] **Execute empirical research (if required for final defense):** Run `5–8` interviews, short survey, `3–5` prototype user usefulness ratings, `5`-request chatbot/template comparison, and live Gemini baseline benchmark once keyed.
- [ ] **Optional future polish:** Partial per-slot timeout retention & Page 27 Round 3 extensions (configurable domain packs, optional DB persistence, shareable team reviews).
