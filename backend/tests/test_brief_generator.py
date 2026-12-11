"""Tests for strict Confirmed-only Project Brief generation (Section 16D)."""

from app.config import Settings
from app.domain.models import (
    CandidateInterpretation,
    EvidenceSpan,
    RequirementStatus,
    SourceType,
)
from app.services.ai_provider import (
    AIExtractionOutput,
    AIProvider,
    AIReplyEvaluationOutput,
    AISlotProposal,
)
from app.services.analysis_service import AnalysisService
from app.services.brief_service import generate_project_brief


class _BriefMockAI(AIProvider):
    @property
    def name(self) -> str:
        return "mock-gemini"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request, slots):
        w_idx = raw_request.index("website")
        m_idx = raw_request.index("mobile-friendly")
        return AIExtractionOutput(
            provider_name=self.name,
            proposals_by_slot={
                "website_purpose": AISlotProposal(
                    slot_id="website_purpose",
                    spans=[EvidenceSpan("s1", "website", w_idx, w_idx + 7, "website_purpose", SourceType.ORIGINAL_REQUEST)],
                    candidates=[CandidateInterpretation("c1", "website_purpose", "Website requested", True, True, ["s1"])],
                ),
                "mobile_responsiveness": AISlotProposal(
                    slot_id="mobile_responsiveness",
                    spans=[EvidenceSpan("s2", "mobile-friendly", m_idx, m_idx + 15, "mobile_responsiveness", SourceType.ORIGINAL_REQUEST)],
                    candidates=[CandidateInterpretation("c2", "mobile_responsiveness", "Mobile responsive", True, True, ["s2"])],
                ),
            },
        )

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        return AIReplyEvaluationOutput(provider_name=self.name, slot_id=slot.slot_id)


def test_brief_strictly_separates_confirmed_unclear_missing_and_assumptions():
    service = AnalysisService(settings=Settings(gemini_api_key="dummy"), ai_provider=_BriefMockAI())
    session = service.analyze_request("Build a modern, mobile-friendly website quickly.")
    session.working_assumptions.append("Assume standard contact form unless specified.")

    brief = generate_project_brief(session)

    confirmed_ids = {s.slot_id for s in brief.confirmed_requirements}
    tbc_ids = {s.slot_id for s in brief.to_be_confirmed}

    assert confirmed_ids == {"website_purpose", "mobile_responsiveness"}
    assert "design_style" in tbc_ids
    assert "deadline" in tbc_ids
    assert "page_count" in tbc_ids
    assert "content_responsibility" in tbc_ids

    # Confirmed scope & deliverables must only contain Confirmed slots
    assert all(s.status == RequirementStatus.CONFIRMED for s in brief.confirmed_requirements)
    assert all(d.linked_slot_id in confirmed_ids for d in brief.deliverables_checklist)

    # Working assumptions remain separate and never enter confirmed_scope
    assert brief.working_assumptions == ["Assume standard contact form unless specified."]
    assert all("Assume standard contact form" not in item for item in brief.confirmed_scope)


def test_brief_in_fallback_mode_has_no_confirmed_items():
    service = AnalysisService(settings=Settings(gemini_api_key=""))
    session = service.analyze_request("Build a modern, mobile-friendly website quickly.")
    brief = generate_project_brief(session)
    assert brief.confirmed_requirements == []
    assert brief.deliverables_checklist == []
    assert len(brief.to_be_confirmed) == 15
