"""Pydantic schemas for decision slots, evidence spans, vague terms, and clarifications."""

from __future__ import annotations

from typing import List, Literal, Optional
from pydantic import BaseModel, Field


RequirementStatusLiteral = Literal["Confirmed", "Unclear", "Missing"]
SourceTypeLiteral = Literal["original_request", "client_reply"]
WorkflowStatusLiteral = Literal["Open", "Asked", "Answered", "Deferred"]
CandidateVerdictLiteral = Literal["entailed", "compatible_unaddressed", "contradicted"]


class EvidenceSpanSchema(BaseModel):
    span_id: str
    text: str
    start_offset: int = Field(ge=0)
    end_offset: int = Field(gt=0)
    slot_id: str
    source_type: SourceTypeLiteral


class RejectedSpanSchema(BaseModel):
    span: EvidenceSpanSchema
    is_valid: bool = False
    failure_reason: Optional[str] = None


class VagueTermSchema(BaseModel):
    phrase: str
    start_offset: int = Field(ge=0)
    end_offset: int = Field(gt=0)
    slot_id: str
    source_type: SourceTypeLiteral
    why_vague: str
    what_needs_clarification: str
    blocks_confirmation: bool = True


class CandidateInterpretationSchema(BaseModel):
    candidate_id: str
    interpretation: str
    pass1_entailed: bool
    pass2_entailed: bool
    pass1_verdict: CandidateVerdictLiteral = "compatible_unaddressed"
    pass2_verdict: CandidateVerdictLiteral = "compatible_unaddressed"
    is_unknown_other: bool = False
    surviving: bool
    supporting_span_ids: List[str] = Field(default_factory=list)
    is_assumption: bool = False


class DecisionSlotSchema(BaseModel):
    slot_id: str
    requirement_name: str
    category: str
    status: RequirementStatusLiteral
    exact_evidence: str
    evidence_span_ids: List[str] = Field(default_factory=list)
    candidate_interpretations: List[CandidateInterpretationSchema] = Field(default_factory=list)
    unknown_other_guard_active: bool = True
    reason_for_classification: str
    ambiguity_score: int = Field(ge=1, le=3)
    scope_impact_score: int = Field(ge=1, le=3)
    relative_effort_score: int = Field(ge=1, le=3)
    priority_score: int = Field(ge=2, le=18)
    clarification_question: Optional[str] = None
    has_conflicting_evidence: bool = False
    evidence_classification: str = "UNSUPPORTED"
    supporting_context: List[str] = Field(default_factory=list)
    missing_information: Optional[str] = None
    conflict_details: Optional[dict] = None
    assumption_details: Optional[dict] = None


class PriorityRankingSchema(BaseModel):
    rank: int = Field(ge=1)
    slot_id: str
    requirement_name: str
    status: RequirementStatusLiteral
    ambiguity_score: int = Field(ge=1, le=3)
    scope_impact_score: int = Field(ge=1, le=3)
    relative_effort_score: int = Field(ge=1, le=3)
    priority_score: int = Field(ge=2, le=18)
    formula_breakdown: str
    ambiguity_reason: str
    scope_impact_reason: str
    relative_effort_reason: str
    ranking_reason: str
    heuristic_notice: str


class ClarificationQuestionSchema(BaseModel):
    question_id: str
    slot_id: str
    requirement_name: str
    question: str
    why_it_matters: str
    suggested_options: List[str] = Field(default_factory=list)
    workflow_status: WorkflowStatusLiteral
    priority_score: int
    evaluation_outcome: Optional[str] = None
    evaluation_issues: List[str] = Field(default_factory=list)
    evaluation_summary: Optional[str] = None
    last_evaluated_at: Optional[str] = None
    asked_questions: List[str] = Field(default_factory=list)
    next_action: Optional[str] = None
