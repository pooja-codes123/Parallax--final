"""Pytest unit & performance tests for Improvement 3 (Exportable Project Brief & Performance)."""

from __future__ import annotations

import time
from unittest.mock import patch

from app.config import Settings
from app.domain.models import DeliverableItem
from app.services.analysis_service import AnalysisService
from app.services.brief_service import generate_project_brief
from app.services.gemini_provider import GeminiProvider


def test_structured_brief_and_deliverable_status_rules():
    svc = AnalysisService(Settings(gemini_api_key=""))
    session = svc.analyze_request(
        "Build a 4-page website. Actually it needs 10 pages total.",
        title="Portfolio Brief",
        client_name="Studio X",
    )
    brief = generate_project_brief(
        session,
        edited_deliverables=[
            DeliverableItem(
                deliverable_id="del-custom-1",
                text="Custom kickoff deliverable",
                completed=False,
                linked_slot_id="",
                verified_evidence="",
                status="In Progress",
            ),
            DeliverableItem(
                deliverable_id="del-smuggled",
                text="Smuggled unconfirmed deliverable",
                completed=False,
                linked_slot_id="page_count",
                verified_evidence="",
            ),
        ],
    )
    assert len(brief.deliverables_checklist) == 1
    assert brief.deliverables_checklist[0].status == "In Progress"
    assert brief.structured_brief is not None
    assert len(brief.structured_brief["conflicting_requirements"]) == 1
    assert brief.structured_brief["information_categories"]["CONFIRMED"] == []


def test_skip_pass2_when_no_candidate_entailed_cuts_ai_calls():
    provider = GeminiProvider(Settings(gemini_api_key="test-key"))
    svc = AnalysisService(Settings(gemini_api_key="test-key"), ai_provider=provider)
    call_count = {"n": 0}

    def fake_gemini(_sys, _prompt):
        call_count["n"] += 1
        return {"slots": []}

    with patch.object(provider, "_call_gemini_json", side_effect=fake_gemini):
        t0 = time.perf_counter()
        session = svc.analyze_request("Simple clean brochure site.")
        elapsed_ms = (time.perf_counter() - t0) * 1000
        assert call_count["n"] == 1
        assert elapsed_ms < 5000.0
        assert session.ai_fallback_mode is False
