"""Pytest tests for Improvement 2: Stronger Evidence Verification, Conflict Detection, and Scope Validation."""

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


class _ScopedValidationAIProvider(AIProvider):
    @property
    def name(self) -> str:
        return "pytest-mock-imp2"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request, slots):
        proposals = {}
        lower = raw_request.lower()

        if "upi payments" in lower:
            idx = lower.index("upi payments")
            sp = EvidenceSpan(
                "sp-upi",
                raw_request[idx : idx + len("UPI payments")],
                idx,
                idx + len("UPI payments"),
                "integrations",
                SourceType.ORIGINAL_REQUEST,
            )
            proposals["integrations"] = AISlotProposal(
                slot_id="integrations",
                spans=[sp],
                candidates=[
                    CandidateInterpretation(
                        "c-upi", "integrations", "UPI payments support", True, True, ["sp-upi"]
                    )
                ],
            )

        if "online shopping website" in lower and "loyalty" not in lower:
            proposals["required_features"] = AISlotProposal(
                slot_id="required_features",
                spans=[
                    EvidenceSpan(
                        "sp-loyal",
                        "loyalty points",
                        0,
                        14,
                        "required_features",
                        SourceType.ORIGINAL_REQUEST,
                    )
                ],
                candidates=[
                    CandidateInterpretation(
                        "c-loyal",
                        "required_features",
                        "Loyalty points",
                        False,
                        False,
                        [],
                        is_assumption=True,
                    )
                ],
            )

        if "fast and modern" in lower:
            idx_m = lower.index("modern")
            proposals["design_style"] = AISlotProposal(
                slot_id="design_style",
                spans=[
                    EvidenceSpan(
                        "sp-mod",
                        raw_request[idx_m : idx_m + 6],
                        idx_m,
                        idx_m + 6,
                        "design_style",
                        SourceType.ORIGINAL_REQUEST,
                    )
                ],
                candidates=[
                    CandidateInterpretation(
                        "c-mod", "design_style", "Modern", True, True, ["sp-mod"]
                    )
                ],
            )

        return AIExtractionOutput(provider_name=self.name, proposals_by_slot=proposals)

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        lower = client_reply.lower()
        if slot.slot_id == "required_features" and "registration is required" in lower:
            idx = lower.index("registration is required")
            sp = EvidenceSpan(
                "rep-reg",
                client_reply[idx : idx + len("registration is required")],
                idx,
                idx + len("registration is required"),
                "required_features",
                SourceType.CLIENT_REPLY,
            )
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="required_features",
                spans=[sp],
                candidates=[
                    CandidateInterpretation(
                        "c-reg", "required_features", "Registration required", True, True, ["rep-reg"]
                    )
                ],
            )
        return AIReplyEvaluationOutput(provider_name=self.name, slot_id=slot.slot_id)


def test_confirmed_upi_payments_in_scope():
    service = AnalysisService(Settings(gemini_api_key=""), _ScopedValidationAIProvider())
    session = service.analyze_request("Build a website that supports UPI payments.")
    integ = next(s for s in session.slots if s.slot_id == "integrations")
    assert integ.evidence_classification == "CONFIRMED"
    assert integ.status == RequirementStatus.CONFIRMED
    brief = generate_project_brief(session)
    assert "integrations" in {s.slot_id for s in brief.confirmed_requirements}


def test_unsupported_loyalty_points_excluded_from_scope():
    service = AnalysisService(Settings(gemini_api_key=""), _ScopedValidationAIProvider())
    session = service.analyze_request("We want an online shopping website.")
    req = next(s for s in session.slots if s.slot_id == "required_features")
    assert req.evidence_classification == "UNSUPPORTED"
    brief = generate_project_brief(session)
    assert "required_features" not in {s.slot_id for s in brief.confirmed_requirements}


def test_vague_fast_and_modern_marked_unclear():
    service = AnalysisService(Settings(gemini_api_key=""), _ScopedValidationAIProvider())
    session = service.analyze_request("Website should be fast and modern.")
    design = next(s for s in session.slots if s.slot_id == "design_style")
    assert design.evidence_classification == "UNCLEAR"
    assert design.missing_information


def test_conflicting_registration_detected_and_not_auto_selected():
    service = AnalysisService(Settings(gemini_api_key=""), None)
    session = service.analyze_request(
        "User registration is required. However registration is not required to browse."
    )
    reg = next(s for s in session.slots if s.slot_id == "required_features")
    assert reg.evidence_classification == "CONFLICTING"
    assert reg.has_conflicting_evidence is True
    assert reg.conflict_details is not None


def test_reply_resolves_conflict_with_preserved_history():
    service = AnalysisService(Settings(gemini_api_key=""), _ScopedValidationAIProvider())
    session = service.analyze_request(
        "User registration is required. However registration is not required to browse."
    )
    q = next(c for c in session.clarifications if c.slot_id == "required_features")
    updated, _, _ = service.resolve_reply(
        session=session,
        slot_id="required_features",
        client_reply="We decided: let's stick to registration is required for all purchases.",
        question_id=q.question_id,
        clarification_question=q.question,
        evaluation_mode="interactive",
    )
    reg = next(s for s in updated.slots if s.slot_id == "required_features")
    assert reg.evidence_classification == "CONFIRMED"
    assert reg.status == RequirementStatus.CONFIRMED
    assert len(updated.client_replies) == 1
