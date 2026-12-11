"""Tests for client reply re-evaluation and working assumption rules (Section 16C)."""

from app.config import Settings
from app.domain.models import (
    CandidateInterpretation,
    EvidenceSpan,
    QuestionWorkflowStatus,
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
from app.services.serializer import session_to_frontend_analysis


class _MockAIProvider(AIProvider):
    @property
    def name(self) -> str:
        return "mock-gemini"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request, slots):
        proposals = {}
        if "5 pages" in raw_request.lower():
            idx = raw_request.lower().index("5 pages")
            sp = EvidenceSpan("s-pg", raw_request[idx : idx + 7], idx, idx + 7, "page_count", SourceType.ORIGINAL_REQUEST)
            proposals["page_count"] = AISlotProposal(
                slot_id="page_count",
                spans=[sp],
                candidates=[CandidateInterpretation("c-pg", "page_count", "5 pages", True, True, ["s-pg"])],
            )
        return AIExtractionOutput(provider_name=self.name, proposals_by_slot=proposals)

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        if slot.slot_id == "page_count" and "5 pages" in client_reply.lower():
            idx = client_reply.lower().index("5 pages")
            sp = EvidenceSpan("r-pg", client_reply[idx : idx + 7], idx, idx + 7, "page_count", SourceType.CLIENT_REPLY)
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="page_count",
                spans=[sp],
                candidates=[CandidateInterpretation("rc-pg", "page_count", "5 pages", True, True, ["r-pg"])],
            )
        if slot.slot_id == "page_count" and "12 pages" in client_reply.lower():
            idx = client_reply.lower().index("12 pages")
            sp = EvidenceSpan("r-pg2", client_reply[idx : idx + 8], idx, idx + 8, "page_count", SourceType.CLIENT_REPLY)
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="page_count",
                spans=[sp],
                candidates=[CandidateInterpretation("rc-pg2", "page_count", "12 pages", True, True, ["r-pg2"])],
                conflicts_with_original=True,
            )
        return AIReplyEvaluationOutput(provider_name=self.name, slot_id=slot.slot_id)


def _make_fallback_service() -> AnalysisService:
    return AnalysisService(settings=Settings(gemini_api_key=""))


def _make_ai_service() -> AnalysisService:
    return AnalysisService(settings=Settings(gemini_api_key="dummy"), ai_provider=_MockAIProvider())


def test_reply_explicitly_answers_missing_question():
    service = _make_ai_service()
    session = service.analyze_request("Build a modern, mobile-friendly website quickly.")

    page_slot_before = next(s for s in session.slots if s.slot_id == "page_count")
    assert page_slot_before.status == RequirementStatus.MISSING

    updated, verified_reply, _ = service.resolve_reply(
        session=session,
        slot_id="page_count",
        client_reply="We need 5 pages: Home, About, Services, Work, Contact.",
    )
    page_slot_after = next(s for s in updated.slots if s.slot_id == "page_count")
    assert page_slot_after.status == RequirementStatus.CONFIRMED
    assert "5 pages" in page_slot_after.exact_evidence
    assert len(verified_reply) >= 1
    clar = next(q for q in updated.clarifications if q.slot_id == "page_count")
    assert clar.workflow_status == QuestionWorkflowStatus.ANSWERED
    fe = session_to_frontend_analysis(updated)
    fe_clar = next(q for q in fe["clarifications"] if q["requirementId"] == "page_count")
    assert fe_clar["status"] == "Answered"


def test_fallback_reply_never_confirms_slot():
    service = _make_fallback_service()
    session = service.analyze_request("Build a modern, mobile-friendly website quickly.")
    updated, verified_reply, _ = service.resolve_reply(
        session=session,
        slot_id="page_count",
        client_reply="We need 5 pages: Home, About, Services, Work, Contact.",
    )
    page_slot_after = next(s for s in updated.slots if s.slot_id == "page_count")
    assert page_slot_after.status == RequirementStatus.UNCLEAR
    assert len(verified_reply) >= 1
    clar = next(q for q in updated.clarifications if q.slot_id == "page_count")
    assert clar.workflow_status == QuestionWorkflowStatus.ANSWERED


def test_vague_reply_keeps_slot_unclear():
    service = _make_fallback_service()
    session = service.analyze_request("Build a modern, mobile-friendly website quickly.")

    updated, _, _ = service.resolve_reply(
        session=session,
        slot_id="deadline",
        client_reply="We really need it asap!",
    )
    deadline_slot = next(s for s in updated.slots if s.slot_id == "deadline")
    assert deadline_slot.status == RequirementStatus.UNCLEAR


def test_conflicting_reply_marks_slot_unclear():
    service = _make_ai_service()
    session = service.analyze_request("Build a 5 pages website.")
    page_slot_before = next(s for s in session.slots if s.slot_id == "page_count")
    assert page_slot_before.status == RequirementStatus.CONFIRMED

    updated, _, _ = service.resolve_reply(
        session=session,
        slot_id="page_count",
        client_reply="Actually let's make it 12 pages instead.",
    )
    page_slot_after = next(s for s in updated.slots if s.slot_id == "page_count")
    assert page_slot_after.status == RequirementStatus.UNCLEAR
    assert page_slot_after.has_conflicting_evidence is True


def test_unrelated_reply_does_not_confirm_slot():
    service = _make_fallback_service()
    session = service.analyze_request("Build a modern, mobile-friendly website quickly.")

    updated, _, _ = service.resolve_reply(
        session=session,
        slot_id="content_responsibility",
        client_reply="Thanks, looking forward to working together!",
    )
    content_slot = next(s for s in updated.slots if s.slot_id == "content_responsibility")
    assert content_slot.status == RequirementStatus.MISSING


def test_working_assumption_never_confirms_requirement():
    service = _make_fallback_service()
    session = service.analyze_request("Build a modern, mobile-friendly website quickly.")

    updated, _, _ = service.resolve_reply(
        session=session,
        slot_id="hosting_deployment",
        client_reply="",
        working_assumption="Assume client will host on Vercel.",
    )
    hosting_slot = next(s for s in updated.slots if s.slot_id == "hosting_deployment")
    assert hosting_slot.status == RequirementStatus.MISSING
    assert "Assume client will host on Vercel." in updated.working_assumptions
    assert updated.clarifications[0].workflow_status != QuestionWorkflowStatus.ANSWERED


def test_interactive_evaluation_detects_issues_and_preserves_history():
    service = _make_ai_service()
    session = service.analyze_request("Build a modern, mobile-friendly website quickly.")
    q_page = next(q for q in session.clarifications if q.slot_id == "page_count")
    q_deadline = next(q for q in session.clarifications if q.slot_id == "deadline")

    # 1. Answered -> confirms scope and marks question Answered
    s1, _, _ = service.resolve_reply(
        session=session,
        slot_id="page_count",
        client_reply="We need 5 pages: Home, About, Services, Work, Contact.",
        question_id=q_page.question_id,
        clarification_question=q_page.question,
        evaluation_mode="interactive",
    )
    assert s1.latest_reply_evaluation["evaluation_outcome"] == "answered"
    assert s1.latest_reply_evaluation["scope_updated"] is True
    assert next(q for q in s1.clarifications if q.question_id == q_page.question_id).workflow_status == QuestionWorkflowStatus.ANSWERED

    # 2. Irrelevant -> unanswered & stays Open
    s2, _, _ = service.resolve_reply(
        session=s1,
        slot_id="deadline",
        client_reply="Thanks, talk soon!",
        question_id=q_deadline.question_id,
        clarification_question=q_deadline.question,
        evaluation_mode="interactive",
    )
    assert s2.latest_reply_evaluation["evaluation_outcome"] == "unanswered"
    assert "irrelevant" in s2.latest_reply_evaluation["detected_issues"]
    assert s2.latest_reply_evaluation["scope_updated"] is False
    assert next(q for q in s2.clarifications if q.question_id == q_deadline.question_id).workflow_status == QuestionWorkflowStatus.OPEN
    assert len(s2.client_replies) == 2

