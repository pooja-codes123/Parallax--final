"""FastAPI endpoint & error handling tests covering /health, /analyze, /resolve, and /brief."""

from __future__ import annotations

from typing import Any, Dict

from fastapi.testclient import TestClient

from app.api.dependencies import get_analysis_service
from app.config import Settings
from app.domain.models import CandidateInterpretation, EvidenceSpan, SourceType
from app.main import create_app
from app.services.ai_provider import (
    AIExtractionOutput,
    AIInvalidResponseError,
    AIProvider,
    AIReplyEvaluationOutput,
    AISlotProposal,
    AITimeoutError,
    AIUnavailableError,
)
from app.services.analysis_service import AnalysisService


class _FailingProvider(AIProvider):
    def __init__(self, exc: Exception) -> None:
        self._exc = exc

    @property
    def name(self) -> str:
        return "mock-failing-gemini"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request, slots):
        raise self._exc

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        raise self._exc


class _DeterministicAIProvider(AIProvider):
    @property
    def name(self) -> str:
        return "mock-gemini"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request, slots):
        proposals: Dict[str, AISlotProposal] = {}
        if "website" in raw_request.lower():
            idx = raw_request.lower().index("website")
            sp = EvidenceSpan("sp-web", raw_request[idx : idx + 7], idx, idx + 7, "website_purpose", SourceType.ORIGINAL_REQUEST)
            proposals["website_purpose"] = AISlotProposal(
                slot_id="website_purpose",
                spans=[sp],
                candidates=[CandidateInterpretation("c-web", "website_purpose", "Website requested", True, True, ["sp-web"])],
            )
        return AIExtractionOutput(provider_name=self.name, proposals_by_slot=proposals)

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        if slot.slot_id == "page_count" and "5 pages" in client_reply.lower():
            idx = client_reply.lower().index("5 pages")
            sp = EvidenceSpan("rp-pg", client_reply[idx : idx + 7], idx, idx + 7, "page_count", SourceType.CLIENT_REPLY)
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="page_count",
                spans=[sp],
                candidates=[CandidateInterpretation("rc-pg", "page_count", "5 pages required", True, True, ["rp-pg"])],
            )
        return AIReplyEvaluationOutput(provider_name=self.name, slot_id=slot.slot_id)


def test_health_and_analyze_valid_request():
    app = create_app()
    client = TestClient(app)

    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"

    resp = client.post(
        "/api/v1/analyze",
        json={"raw_request": "Build a modern, mobile-friendly website quickly."},
    )
    assert resp.status_code == 200
    data: Dict[str, Any] = resp.json()
    assert data["summary_counts"]["Confirmed"] == 0
    assert data["summary_counts"]["Unclear"] == 4
    assert data["summary_counts"]["Missing"] == 11
    assert data["ai_fallback_mode"] is True
    assert "1 (lowest) to 3 (highest)" in data["scoring_scale"]["scale"]


def test_empty_invalid_and_oversized_requests_rejected():
    app = create_app()
    client = TestClient(app)

    empty_resp = client.post("/api/v1/analyze", json={"raw_request": "   "})
    assert empty_resp.status_code == 422

    short_resp = client.post("/api/v1/analyze", json={"raw_request": "hi"})
    assert short_resp.status_code == 422

    invalid_resp = client.post("/api/v1/analyze", json={})
    assert invalid_resp.status_code == 422

    oversized_resp = client.post("/api/v1/analyze", json={"raw_request": "a" * 8005})
    assert oversized_resp.status_code == 422


def test_ai_unavailable_invalid_json_and_timeout_engage_fallback_without_secret_leak():
    secret = "AIzaSy-secret-key-must-not-leak"
    for err in (
        AIUnavailableError("Service unavailable"),
        AIInvalidResponseError("Malformed JSON"),
        AITimeoutError("Timed out"),
    ):
        app = create_app()
        app.dependency_overrides[get_analysis_service] = lambda exc=err: AnalysisService(
            settings=Settings(gemini_api_key=secret),
            ai_provider=_FailingProvider(exc),
        )
        client = TestClient(app)
        resp = client.post(
            "/api/v1/analyze",
            json={"raw_request": "Build a modern, mobile-friendly website quickly."},
        )
        assert resp.status_code == 200
        assert secret not in resp.text
        body = resp.json()
        assert body["ai_fallback_mode"] is True
        assert body["summary_counts"]["Confirmed"] == 0
        assert body["summary_counts"]["Unclear"] == 4


def test_resolve_and_brief_end_to_end_contracts():
    app = create_app()
    app.dependency_overrides[get_analysis_service] = lambda: AnalysisService(
        settings=Settings(gemini_api_key="test-key"),
        ai_provider=_DeterministicAIProvider(),
    )
    client = TestClient(app)

    analyzed = client.post(
        "/api/v1/analyze",
        json={
            "raw_request": "Build a modern, mobile-friendly website quickly.",
            "title": "Acme Site",
            "client_name": "Acme",
        },
    ).json()
    assert analyzed["summary_counts"]["Confirmed"] == 1

    # Invalid resolve validation (neither reply nor working_assumption)
    bad_resolve = client.post(
        "/api/v1/resolve",
        json={"session": analyzed["session"], "slot_id": "page_count", "client_reply": ""},
    )
    assert bad_resolve.status_code == 422

    # Unknown slot returns 404
    missing_slot = client.post(
        "/api/v1/resolve",
        json={"session": analyzed["session"], "slot_id": "nonexistent_slot", "client_reply": "Yes"},
    )
    assert missing_slot.status_code == 404

    # Working assumption only never confirms hosting_deployment
    assumption_res = client.post(
        "/api/v1/resolve",
        json={
            "session": analyzed["session"],
            "slot_id": "hosting_deployment",
            "client_reply": "",
            "working_assumption": "Assume Vercel hosting.",
        },
    )
    assert assumption_res.status_code == 200
    assumption_body = assumption_res.json()
    assert assumption_body["canConfirm"] is False
    assert assumption_body["proposedStatus"] == "Missing"
    assert "Assume Vercel hosting." in assumption_body["working_assumptions"]

    # Concrete reply resolves page_count to Confirmed and marks clarification Answered
    resolved = client.post(
        "/api/v1/resolve",
        json={
            "session": assumption_body["session"],
            "slot_id": "page_count",
            "client_reply": "We need 5 pages: Home, About, Work, Blog, Contact.",
        },
    )
    assert resolved.status_code == 200
    res_body = resolved.json()
    assert res_body["canConfirm"] is True
    assert res_body["proposedStatus"] == "Confirmed"
    assert res_body["updated_workflow_state"]["page_count"] == "Answered"
    fe_clar = next(q for q in res_body["analysis"]["clarifications"] if q["requirementId"] == "page_count")
    assert fe_clar["status"] == "Answered"

    # Brief includes Confirmed items only, rejects smuggled unconfirmed deliverables, excludes Answered question
    brief_resp = client.post(
        "/api/v1/brief",
        json={
            "session": res_body["session"],
            "edited_overview": "Approved Phase 1 overview.",
            "edited_deliverables": [
                {"id": "d1", "text": "Website", "completed": False, "linkedRequirementId": "website_purpose"},
                {"id": "d2", "text": "5 pages", "completed": True, "linkedRequirementId": "page_count"},
                {"id": "d3", "text": "Unconfirmed SEO", "completed": False, "linkedRequirementId": "seo_requirements"},
            ],
        },
    )
    assert brief_resp.status_code == 200
    brief_body = brief_resp.json()
    assert brief_body["source"] == "api"
    assert brief_body["project_overview"] == "Approved Phase 1 overview."
    confirmed_ids = {s["slot_id"] for s in brief_body["confirmed_requirements"]}
    assert confirmed_ids == {"website_purpose", "page_count"}
    assert {d["linked_slot_id"] for d in brief_body["deliverables_checklist"]} == {"website_purpose", "page_count"}
    assert "page_count" not in {q["slot_id"] for q in brief_body["open_questions"]}
    assert brief_body["working_assumptions"] == ["Assume Vercel hosting."]

    # Clearing working assumptions explicitly via [] is preserved (not reset to session assumptions)
    cleared_brief = client.post(
        "/api/v1/brief",
        json={
            "session": res_body["session"],
            "edited_deliverables": [],
            "edited_working_assumptions": [],
        },
    )
    assert cleared_brief.status_code == 200
    cleared_body = cleared_brief.json()
    assert cleared_body["working_assumptions"] == []
    assert cleared_body["deliverables_checklist"] == []
