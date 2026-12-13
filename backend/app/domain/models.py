"""Pure Python domain models for PARALLAX scope intelligence."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional


class RequirementStatus(str, Enum):
    CONFIRMED = "Confirmed"
    UNCLEAR = "Unclear"
    MISSING = "Missing"


class SourceType(str, Enum):
    ORIGINAL_REQUEST = "original_request"
    CLIENT_REPLY = "client_reply"


class QuestionWorkflowStatus(str, Enum):
    OPEN = "Open"
    ASKED = "Asked"
    ANSWERED = "Answered"
    DEFERRED = "Deferred"


class CandidateVerdict(str, Enum):
    ENTAILED = "entailed"
    COMPATIBLE_UNADDRESSED = "compatible_unaddressed"
    CONTRADICTED = "contradicted"


@dataclass(frozen=True)
class DecisionSlotDefinition:
    slot_id: str
    requirement_name: str
    category: str
    description: str
    default_scope_impact: int
    default_relative_effort: int
    clarification_question: str
    why_it_matters: str
    suggested_options: List[str] = field(default_factory=list)
    vague_sensitive: bool = False


@dataclass(frozen=True)
class EvidenceSpan:
    span_id: str
    text: str
    start_offset: int
    end_offset: int
    slot_id: str
    source_type: SourceType


@dataclass(frozen=True)
class SpanVerificationResult:
    is_valid: bool
    span: EvidenceSpan
    failure_reason: Optional[str] = None


@dataclass(frozen=True)
class VagueTermMatch:
    phrase: str
    start_offset: int
    end_offset: int
    slot_id: str
    source_type: SourceType
    why_vague: str
    what_needs_clarification: str
    blocks_confirmation: bool = True


@dataclass(frozen=True)
class CandidateInterpretation:
    candidate_id: str
    slot_id: str
    interpretation: str
    pass1_entailed: bool
    pass2_entailed: bool
    supporting_span_ids: List[str] = field(default_factory=list)
    is_assumption: bool = False
    pass1_verdict: Optional[CandidateVerdict] = None
    pass2_verdict: Optional[CandidateVerdict] = None
    is_unknown_other: bool = False

    def effective_pass1_verdict(self) -> CandidateVerdict:
        if self.pass1_verdict is not None:
            return self.pass1_verdict
        return (
            CandidateVerdict.ENTAILED
            if self.pass1_entailed
            else CandidateVerdict.COMPATIBLE_UNADDRESSED
        )

    def effective_pass2_verdict(self) -> CandidateVerdict:
        if self.pass2_verdict is not None:
            return self.pass2_verdict
        return (
            CandidateVerdict.ENTAILED
            if self.pass2_entailed
            else CandidateVerdict.COMPATIBLE_UNADDRESSED
        )

    @property
    def surviving(self) -> bool:
        v1 = self.effective_pass1_verdict()
        v2 = self.effective_pass2_verdict()
        return (
            not self.is_assumption
            and not self.is_unknown_other
            and v1 != CandidateVerdict.CONTRADICTED
            and v2 != CandidateVerdict.CONTRADICTED
            and self.pass1_entailed
            and self.pass2_entailed
            and v1 == CandidateVerdict.ENTAILED
            and v2 == CandidateVerdict.ENTAILED
            and len(self.supporting_span_ids) > 0
        )


@dataclass
class EvaluatedDecisionSlot:
    slot_id: str
    requirement_name: str
    category: str
    status: RequirementStatus
    exact_evidence: str  # Verbatim quote(s) or "No evidence"
    evidence_span_ids: List[str]
    verified_spans: List[EvidenceSpan]
    rejected_spans: List[SpanVerificationResult]
    candidate_interpretations: List[CandidateInterpretation]
    vague_terms: List[VagueTermMatch]
    has_conflicting_evidence: bool
    reason_for_classification: str
    ambiguity_score: int
    scope_impact_score: int
    relative_effort_score: int
    priority_score: int
    clarification_question: Optional[str]
    why_it_matters: str
    suggested_options: List[str] = field(default_factory=list)
    unknown_other_guard_active: bool = True
    evidence_classification: str = "UNSUPPORTED"
    supporting_context: List[str] = field(default_factory=list)
    missing_information: Optional[str] = None
    conflict_details: Optional[dict] = None
    assumption_details: Optional[dict] = None


@dataclass(frozen=True)
class PriorityRankingItem:
    rank: int
    slot_id: str
    requirement_name: str
    status: RequirementStatus
    ambiguity_score: int
    scope_impact_score: int
    relative_effort_score: int
    priority_score: int
    formula_breakdown: str
    ambiguity_reason: str
    scope_impact_reason: str
    relative_effort_reason: str
    ranking_reason: str
    heuristic_notice: str = (
        "Prioritization heuristic only (Priority = A * (S + E)). "
        "Ranks which gaps to clarify first; does not predict cost, hours, or deadlines."
    )


@dataclass
class ClarificationItem:
    question_id: str
    slot_id: str
    requirement_name: str
    question: str
    why_it_matters: str
    suggested_options: List[str]
    workflow_status: QuestionWorkflowStatus
    priority_score: int
    evaluation_outcome: Optional[str] = None
    evaluation_issues: List[str] = field(default_factory=list)
    evaluation_summary: Optional[str] = None
    last_evaluated_at: Optional[str] = None
    asked_questions: List[str] = field(default_factory=list)
    next_action: Optional[str] = None


@dataclass
class DeliverableItem:
    deliverable_id: str
    text: str
    completed: bool
    linked_slot_id: str
    verified_evidence: str
    name: str = ""
    description: str = ""
    related_requirement: str = ""
    status: str = "Pending"


@dataclass
class ProjectBriefData:
    project_overview: str
    confirmed_requirements: List[EvaluatedDecisionSlot]
    deliverables_checklist: List[DeliverableItem]
    confirmed_scope: List[str]
    unresolved_decisions: List[EvaluatedDecisionSlot]
    to_be_confirmed: List[EvaluatedDecisionSlot]
    working_assumptions: List[str]
    open_questions: List[ClarificationItem]
    generated_at: str
    structured_brief: Optional[Dict[str, Any]] = None


@dataclass
class AnalysisSession:
    session_id: str
    title: str
    client_name: str
    original_request: str
    created_at: str
    updated_at: str
    ai_provider_used: str
    ai_fallback_mode: bool
    ai_status_message: str
    slots: List[EvaluatedDecisionSlot]
    verified_spans: List[EvidenceSpan]
    rejected_spans: List[SpanVerificationResult]
    vague_terms: List[VagueTermMatch]
    priority_ranking: List[PriorityRankingItem]
    clarifications: List[ClarificationItem]
    working_assumptions: List[str] = field(default_factory=list)
    client_replies: List[dict] = field(default_factory=list)
    latest_reply_evaluation: Optional[dict] = None
    scope_validation: Optional[dict] = None
