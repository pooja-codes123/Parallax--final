"""Shared serialization helpers bridging pure domain models, proposal API shapes, and existing frontend types."""

from __future__ import annotations

from typing import Any, Dict, List

from app.core.prioritization import SCALE_DOCUMENTATION
from app.domain.models import (
    AnalysisSession,
    CandidateInterpretation,
    ClarificationItem,
    EvaluatedDecisionSlot,
    EvidenceSpan,
    PriorityRankingItem,
    ProjectBriefData,
    QuestionWorkflowStatus,
    RequirementStatus,
    SourceType,
    SpanVerificationResult,
    VagueTermMatch,
)
from app.services.brief_service import generate_project_brief
from app.services.scope_validation_service import build_scope_validation_report


def serialize_span(span: EvidenceSpan) -> Dict[str, Any]:
    return {
        "span_id": span.span_id,
        "text": span.text,
        "start_offset": span.start_offset,
        "end_offset": span.end_offset,
        "slot_id": span.slot_id,
        "source_type": span.source_type.value,
    }


def serialize_rejected_span(res: SpanVerificationResult) -> Dict[str, Any]:
    return {
        "span": serialize_span(res.span),
        "is_valid": res.is_valid,
        "failure_reason": res.failure_reason,
    }


def serialize_vague_term(vt: VagueTermMatch) -> Dict[str, Any]:
    return {
        "phrase": vt.phrase,
        "start_offset": vt.start_offset,
        "end_offset": vt.end_offset,
        "slot_id": vt.slot_id,
        "source_type": vt.source_type.value,
        "why_vague": vt.why_vague,
        "what_needs_clarification": vt.what_needs_clarification,
        "blocks_confirmation": vt.blocks_confirmation,
    }


def serialize_slot(slot: EvaluatedDecisionSlot) -> Dict[str, Any]:
    return {
        "slot_id": slot.slot_id,
        "requirement_name": slot.requirement_name,
        "category": slot.category,
        "status": slot.status.value,
        "exact_evidence": slot.exact_evidence,
        "evidence_span_ids": list(slot.evidence_span_ids),
        "candidate_interpretations": [
            {
                "candidate_id": c.candidate_id,
                "interpretation": c.interpretation,
                "pass1_entailed": c.pass1_entailed,
                "pass2_entailed": c.pass2_entailed,
                "pass1_verdict": c.effective_pass1_verdict().value,
                "pass2_verdict": c.effective_pass2_verdict().value,
                "is_unknown_other": c.is_unknown_other,
                "surviving": c.surviving,
                "supporting_span_ids": list(c.supporting_span_ids),
                "is_assumption": c.is_assumption,
            }
            for c in slot.candidate_interpretations
        ],
        "unknown_other_guard_active": slot.unknown_other_guard_active,
        "has_conflicting_evidence": slot.has_conflicting_evidence,
        "reason_for_classification": slot.reason_for_classification,
        "ambiguity_score": slot.ambiguity_score,
        "scope_impact_score": slot.scope_impact_score,
        "relative_effort_score": slot.relative_effort_score,
        "priority_score": slot.priority_score,
        "clarification_question": slot.clarification_question,
        "evidence_classification": slot.evidence_classification,
        "supporting_context": list(slot.supporting_context),
        "missing_information": slot.missing_information,
        "conflict_details": slot.conflict_details,
        "assumption_details": slot.assumption_details,
    }


def serialize_priority_item(item: PriorityRankingItem) -> Dict[str, Any]:
    return {
        "rank": item.rank,
        "slot_id": item.slot_id,
        "requirement_name": item.requirement_name,
        "status": item.status.value,
        "ambiguity_score": item.ambiguity_score,
        "scope_impact_score": item.scope_impact_score,
        "relative_effort_score": item.relative_effort_score,
        "priority_score": item.priority_score,
        "formula_breakdown": item.formula_breakdown,
        "ambiguity_reason": item.ambiguity_reason,
        "scope_impact_reason": item.scope_impact_reason,
        "relative_effort_reason": item.relative_effort_reason,
        "ranking_reason": item.ranking_reason,
        "heuristic_notice": item.heuristic_notice,
    }


def serialize_clarification(q: ClarificationItem) -> Dict[str, Any]:
    return {
        "question_id": q.question_id,
        "slot_id": q.slot_id,
        "requirement_name": q.requirement_name,
        "question": q.question,
        "why_it_matters": q.why_it_matters,
        "suggested_options": list(q.suggested_options),
        "workflow_status": q.workflow_status.value,
        "priority_score": q.priority_score,
        "evaluation_outcome": q.evaluation_outcome,
        "evaluation_issues": list(q.evaluation_issues),
        "evaluation_summary": q.evaluation_summary,
        "last_evaluated_at": q.last_evaluated_at,
        "asked_questions": list(q.asked_questions),
        "next_action": q.next_action,
    }


def compute_summary_counts(slots: List[EvaluatedDecisionSlot]) -> Dict[str, int]:
    confirmed = sum(1 for s in slots if s.status == RequirementStatus.CONFIRMED)
    unclear = sum(1 for s in slots if s.status == RequirementStatus.UNCLEAR)
    missing = sum(1 for s in slots if s.status == RequirementStatus.MISSING)
    return {
        "Confirmed": confirmed,
        "Unclear": unclear,
        "Missing": missing,
        "total": len(slots),
    }


def _map_workflow_to_frontend(status: QuestionWorkflowStatus) -> str:
    if status == QuestionWorkflowStatus.ASKED:
        return "Asked"
    if status == QuestionWorkflowStatus.ANSWERED:
        return "Answered"
    if status == QuestionWorkflowStatus.DEFERRED:
        return "Deferred"
    return "Pending"


def session_to_frontend_analysis(session: AnalysisSession) -> Dict[str, Any]:
    """Produce exact camelCase ScopeAnalysis structure expected by the existing frontend."""
    brief = generate_project_brief(session)
    requirements = []
    for slot in session.slots:
        primary_evidence = (
            slot.verified_spans[0].text
            if slot.verified_spans
            else None
        )
        vague_phrase = slot.vague_terms[0].phrase if slot.vague_terms else None
        requirements.append(
            {
                "id": slot.slot_id,
                "name": slot.requirement_name,
                "category": slot.category,
                "status": slot.status.value,
                "evidence": primary_evidence,
                "vagueTerm": vague_phrase,
                "explanation": slot.reason_for_classification,
                "riskNote": slot.why_it_matters,
                "ambiguity": slot.ambiguity_score,
                "scopeImpact": slot.scope_impact_score,
                "relativeEffort": slot.relative_effort_score,
                "evidenceClassification": slot.evidence_classification,
                "supportingContext": list(slot.supporting_context),
                "missingInformation": slot.missing_information,
                "conflictDetails": slot.conflict_details,
                "assumptionDetails": slot.assumption_details,
            }
        )

    clarifications = [
        {
            "id": q.question_id,
            "requirementId": q.slot_id,
            "requirementName": q.requirement_name,
            "question": q.question,
            "whyItMatters": q.why_it_matters,
            "suggestedOptions": list(q.suggested_options),
            "status": _map_workflow_to_frontend(q.workflow_status),
            "evaluationOutcome": q.evaluation_outcome,
            "evaluationIssues": list(q.evaluation_issues),
            "evaluationSummary": q.evaluation_summary,
            "lastEvaluatedAt": q.last_evaluated_at,
            "askedQuestions": list(q.asked_questions),
            "nextAction": q.next_action,
        }
        for q in session.clarifications
    ]

    frontend_brief = {
        "overview": brief.project_overview,
        "deliverables": [
            {
                "id": d.deliverable_id,
                "text": d.text,
                "completed": d.completed,
                "linkedRequirementId": d.linked_slot_id,
                "name": d.name,
                "description": d.description,
                "relatedRequirement": d.related_requirement,
                "status": d.status,
                "verifiedEvidence": d.verified_evidence,
            }
            for d in brief.deliverables_checklist
        ],
        "workingAssumptions": list(brief.working_assumptions),
        "lastUpdated": brief.generated_at,
        "structuredBrief": brief.structured_brief,
    }

    scope_validation = session.scope_validation or build_scope_validation_report(
        session.slots, session.working_assumptions, session.clarifications, session.rejected_spans
    )

    return {
        "id": session.session_id,
        "title": session.title,
        "clientName": session.client_name,
        "createdAt": session.created_at,
        "updatedAt": session.updated_at,
        "sourceMode": "api-fallback" if session.ai_fallback_mode else "api-verified",
        "rawRequest": session.original_request,
        "requirements": requirements,
        "clarifications": clarifications,
        "brief": frontend_brief,
        "scopeValidation": scope_validation,
    }


def serialize_analyze_response(session: AnalysisSession) -> Dict[str, Any]:
    scope_validation = session.scope_validation or build_scope_validation_report(
        session.slots, session.working_assumptions, session.clarifications, session.rejected_spans
    )
    return {
        "session_id": session.session_id,
        "original_request": session.original_request,
        "decision_slots": [serialize_slot(s) for s in session.slots],
        "verified_evidence_spans": [serialize_span(sp) for sp in session.verified_spans],
        "rejected_evidence_spans": [serialize_rejected_span(r) for r in session.rejected_spans],
        "vague_terms": [serialize_vague_term(vt) for vt in session.vague_terms],
        "priority_ranking": [serialize_priority_item(p) for p in session.priority_ranking],
        "scoring_scale": SCALE_DOCUMENTATION,
        "clarification_questions": [serialize_clarification(q) for q in session.clarifications],
        "summary_counts": compute_summary_counts(session.slots),
        "working_assumptions": list(session.working_assumptions),
        "scope_validation": scope_validation,
        "ai_provider": session.ai_provider_used,
        "ai_fallback_mode": session.ai_fallback_mode,
        "ai_status_message": session.ai_status_message,
        "session": serialize_session_state(session),
        "analysis": session_to_frontend_analysis(session),
    }


def serialize_session_state(session: AnalysisSession) -> Dict[str, Any]:
    return {
        "session_id": session.session_id,
        "title": session.title,
        "client_name": session.client_name,
        "original_request": session.original_request,
        "created_at": session.created_at,
        "updated_at": session.updated_at,
        "ai_provider_used": session.ai_provider_used,
        "ai_fallback_mode": session.ai_fallback_mode,
        "ai_status_message": session.ai_status_message,
        "working_assumptions": list(session.working_assumptions),
        "client_replies": list(session.client_replies),
        "slots": [serialize_slot(s) for s in session.slots],
        "verified_spans": [serialize_span(sp) for sp in session.verified_spans],
        "vague_terms": [serialize_vague_term(vt) for vt in session.vague_terms],
        "clarifications": [serialize_clarification(q) for q in session.clarifications],
        "scope_validation": session.scope_validation,
    }


def serialize_brief_response(brief: ProjectBriefData, session: AnalysisSession) -> Dict[str, Any]:
    scope_validation = build_scope_validation_report(
        session.slots, brief.working_assumptions, session.clarifications, session.rejected_spans
    )
    return {
        "source": "api",
        "project_overview": brief.project_overview,
        "confirmed_requirements": [serialize_slot(s) for s in brief.confirmed_requirements],
        "deliverables_checklist": [
            {
                "deliverable_id": d.deliverable_id,
                "text": d.text,
                "completed": d.completed,
                "linked_slot_id": d.linked_slot_id,
                "verified_evidence": d.verified_evidence,
                "name": d.name,
                "description": d.description,
                "related_requirement": d.related_requirement,
                "status": d.status,
            }
            for d in brief.deliverables_checklist
        ],
        "confirmed_scope": list(brief.confirmed_scope),
        "unresolved_items": [serialize_slot(s) for s in brief.to_be_confirmed],
        "to_be_confirmed_label": "To be confirmed",
        "working_assumptions": list(brief.working_assumptions),
        "open_questions": [serialize_clarification(q) for q in brief.open_questions],
        "scope_validation": scope_validation,
        "structured_brief": brief.structured_brief,
        "ai_fallback_mode": session.ai_fallback_mode,
        "brief": {
            "overview": brief.project_overview,
            "deliverables": [
                {
                    "id": d.deliverable_id,
                    "text": d.text,
                    "completed": d.completed,
                    "linkedRequirementId": d.linked_slot_id,
                    "name": d.name,
                    "description": d.description,
                    "relatedRequirement": d.related_requirement,
                    "status": d.status,
                    "verifiedEvidence": d.verified_evidence,
                }
                for d in brief.deliverables_checklist
            ],
            "workingAssumptions": list(brief.working_assumptions),
            "lastUpdated": brief.generated_at,
            "structuredBrief": brief.structured_brief,
        },
    }


def hydrate_session_from_payload(payload: Dict[str, Any], service: Any) -> AnalysisSession:
    """Reconstruct an AnalysisSession from either backend session state or frontend ScopeAnalysis."""
    raw_request = payload.get("original_request") or payload.get("rawRequest") or ""
    if "slots" in payload and isinstance(payload["slots"], list):
        spans_by_id: Dict[str, EvidenceSpan] = {}
        for sp in payload.get("verified_spans", []) or []:
            span_obj = EvidenceSpan(
                span_id=str(sp["span_id"]),
                text=str(sp["text"]),
                start_offset=int(sp["start_offset"]),
                end_offset=int(sp["end_offset"]),
                slot_id=str(sp["slot_id"]),
                source_type=SourceType(sp.get("source_type", "original_request")),
            )
            spans_by_id[span_obj.span_id] = span_obj

        vague_all: List[VagueTermMatch] = []
        vague_by_slot: Dict[str, List[VagueTermMatch]] = {}
        for vt in payload.get("vague_terms", []) or []:
            vt_obj = VagueTermMatch(
                phrase=str(vt["phrase"]),
                start_offset=int(vt["start_offset"]),
                end_offset=int(vt["end_offset"]),
                slot_id=str(vt["slot_id"]),
                source_type=SourceType(vt.get("source_type", "original_request")),
                why_vague=str(vt.get("why_vague", "")),
                what_needs_clarification=str(vt.get("what_needs_clarification", "")),
                blocks_confirmation=bool(vt.get("blocks_confirmation", True)),
            )
            vague_all.append(vt_obj)
            vague_by_slot.setdefault(vt_obj.slot_id, []).append(vt_obj)

        slot_defs = {s.slot_id: s for s in service.slot_definitions}
        slots: List[EvaluatedDecisionSlot] = []
        for s_data in payload["slots"]:
            sid = str(s_data["slot_id"])
            sdef = slot_defs.get(sid)
            span_ids = [str(x) for x in s_data.get("evidence_span_ids", [])]
            slot_spans = [spans_by_id[i] for i in span_ids if i in spans_by_id]
            from app.domain.models import CandidateVerdict

            cands = [
                CandidateInterpretation(
                    candidate_id=str(c["candidate_id"]),
                    slot_id=sid,
                    interpretation=str(c["interpretation"]),
                    pass1_entailed=bool(c["pass1_entailed"]),
                    pass2_entailed=bool(c["pass2_entailed"]),
                    supporting_span_ids=[str(x) for x in c.get("supporting_span_ids", [])],
                    is_assumption=bool(c.get("is_assumption", False)),
                    pass1_verdict=(
                        CandidateVerdict(c["pass1_verdict"])
                        if c.get("pass1_verdict") in ("entailed", "compatible_unaddressed", "contradicted")
                        else None
                    ),
                    pass2_verdict=(
                        CandidateVerdict(c["pass2_verdict"])
                        if c.get("pass2_verdict") in ("entailed", "compatible_unaddressed", "contradicted")
                        else None
                    ),
                    is_unknown_other=bool(c.get("is_unknown_other", False)),
                )
                for c in s_data.get("candidate_interpretations", []) or []
            ]
            slots.append(
                EvaluatedDecisionSlot(
                    slot_id=sid,
                    requirement_name=str(s_data["requirement_name"]),
                    category=str(s_data.get("category", sdef.category if sdef else "General")),
                    status=RequirementStatus(s_data["status"]),
                    exact_evidence=str(s_data.get("exact_evidence", "No evidence")),
                    evidence_span_ids=span_ids,
                    verified_spans=slot_spans,
                    rejected_spans=[],
                    candidate_interpretations=cands,
                    vague_terms=vague_by_slot.get(sid, []),
                    has_conflicting_evidence=bool(s_data.get("has_conflicting_evidence", False)),
                    reason_for_classification=str(s_data.get("reason_for_classification", "")),
                    ambiguity_score=max(1, min(3, int(s_data.get("ambiguity_score", 2)))),
                    scope_impact_score=max(1, min(3, int(s_data.get("scope_impact_score", 2)))),
                    relative_effort_score=max(1, min(3, int(s_data.get("relative_effort_score", 2)))),
                    priority_score=max(
                        2,
                        min(
                            18,
                            max(1, min(3, int(s_data.get("ambiguity_score", 2))))
                            * (
                                max(1, min(3, int(s_data.get("scope_impact_score", 2))))
                                + max(1, min(3, int(s_data.get("relative_effort_score", 2))))
                            ),
                        ),
                    ),
                    clarification_question=s_data.get("clarification_question"),
                    why_it_matters=sdef.why_it_matters if sdef else "",
                    suggested_options=list(sdef.suggested_options) if sdef else [],
                    evidence_classification=str(
                        s_data.get(
                            "evidence_classification",
                            "CONFIRMED"
                            if s_data.get("status") == "Confirmed"
                            else (
                                "CONFLICTING"
                                if s_data.get("has_conflicting_evidence")
                                else ("UNCLEAR" if s_data.get("status") == "Unclear" else "UNSUPPORTED")
                            ),
                        )
                    ),
                    supporting_context=[
                        str(x) for x in (s_data.get("supporting_context") or [])
                    ],
                    missing_information=(
                        str(s_data["missing_information"])
                        if s_data.get("missing_information") is not None
                        else None
                    ),
                    conflict_details=(
                        s_data.get("conflict_details")
                        if isinstance(s_data.get("conflict_details"), dict)
                        else None
                    ),
                    assumption_details=(
                        s_data.get("assumption_details")
                        if isinstance(s_data.get("assumption_details"), dict)
                        else None
                    ),
                )
            )

        clarifications: List[ClarificationItem] = []
        for q in payload.get("clarifications", []) or []:
            clarifications.append(
                ClarificationItem(
                    question_id=str(q["question_id"]),
                    slot_id=str(q["slot_id"]),
                    requirement_name=str(q["requirement_name"]),
                    question=str(q["question"]),
                    why_it_matters=str(q.get("why_it_matters", "")),
                    suggested_options=[str(o) for o in q.get("suggested_options", [])],
                    workflow_status=QuestionWorkflowStatus(q.get("workflow_status", "Open")),
                    priority_score=int(q.get("priority_score", 0)),
                    evaluation_outcome=(
                        str(q["evaluation_outcome"])
                        if q.get("evaluation_outcome") is not None
                        else None
                    ),
                    evaluation_issues=[str(x) for x in (q.get("evaluation_issues") or [])],
                    evaluation_summary=(
                        str(q["evaluation_summary"])
                        if q.get("evaluation_summary") is not None
                        else None
                    ),
                    last_evaluated_at=(
                        str(q["last_evaluated_at"])
                        if q.get("last_evaluated_at") is not None
                        else None
                    ),
                    asked_questions=[str(x) for x in (q.get("asked_questions") or [])],
                    next_action=(
                        str(q["next_action"])
                        if q.get("next_action") is not None
                        else None
                    ),
                )
            )

        from app.core.prioritization import build_priority_ranking

        return AnalysisSession(
            session_id=str(payload.get("session_id", "an-session")),
            title=str(payload.get("title", "Website Scope Analysis")),
            client_name=str(payload.get("client_name", "Client Inquiry")),
            original_request=raw_request,
            created_at=str(payload.get("created_at", "")),
            updated_at=str(payload.get("updated_at", "")),
            ai_provider_used=str(payload.get("ai_provider_used", "conservative-fallback")),
            ai_fallback_mode=bool(payload.get("ai_fallback_mode", True)),
            ai_status_message=str(payload.get("ai_status_message", "")),
            slots=slots,
            verified_spans=list(spans_by_id.values()),
            rejected_spans=[],
            vague_terms=vague_all,
            priority_ranking=build_priority_ranking(slots),
            clarifications=clarifications,
            working_assumptions=[str(a) for a in payload.get("working_assumptions", []) or []],
            client_replies=list(payload.get("client_replies", []) or []),
            scope_validation=(
                payload.get("scope_validation")
                if isinstance(payload.get("scope_validation"), dict)
                else build_scope_validation_report(
                    slots,
                    [str(a) for a in payload.get("working_assumptions", []) or []],
                    clarifications,
                )
            ),
        )

    # Fallback: hydrate directly from frontend ScopeAnalysis payload
    session = service.analyze_request(
        raw_request=raw_request,
        title=payload.get("title"),
        client_name=payload.get("clientName"),
    )
    if payload.get("id"):
        session.session_id = str(payload["id"])
    brief_obj = payload.get("brief")
    if isinstance(brief_obj, dict) and isinstance(brief_obj.get("workingAssumptions"), list):
        session.working_assumptions = [str(a) for a in brief_obj["workingAssumptions"]]
    return session
