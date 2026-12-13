"""Clarification question generator and workflow state manager."""

from __future__ import annotations

from typing import Dict, List

from app.domain.models import (
    ClarificationItem,
    DecisionSlotDefinition,
    EvaluatedDecisionSlot,
    QuestionWorkflowStatus,
    RequirementStatus,
)


def generate_clarifications(
    slots: List[EvaluatedDecisionSlot],
    slot_definitions: Dict[str, DecisionSlotDefinition],
    existing_questions: List[ClarificationItem] | None = None,
) -> List[ClarificationItem]:
    """Generate copy-ready clarification questions strictly for Unclear or Missing slots.

    - Never asks questions for Confirmed slots.
    - Deduplicates by slot_id and normalized question text.
    - Preserves workflow status (Open -> Asked -> Answered -> Deferred) when re-evaluating.
    """
    existing_by_slot: Dict[str, ClarificationItem] = {
        q.slot_id: q for q in (existing_questions or [])
    }
    questions: List[ClarificationItem] = []
    seen_texts: set[str] = set()

    unresolved = [s for s in slots if s.status != RequirementStatus.CONFIRMED]
    unresolved.sort(key=lambda s: (-s.priority_score, s.requirement_name))
    slots_by_id_map = {s.slot_id: s for s in slots}

    for slot in unresolved:
        definition = slot_definitions.get(slot.slot_id)
        question_text = (
            slot.clarification_question
            or (definition.clarification_question if definition else "")
            or f"Could you clarify the requirements for {slot.requirement_name}?"
        ).strip()

        normalized = question_text.lower()
        if normalized in seen_texts:
            continue
        seen_texts.add(normalized)

        prior = existing_by_slot.get(slot.slot_id)
        workflow_status = prior.workflow_status if prior else QuestionWorkflowStatus.OPEN
        asked_questions = (
            list(prior.asked_questions)
            if prior and prior.asked_questions
            else [question_text]
        )
        if question_text not in asked_questions:
            asked_questions.append(question_text)

        questions.append(
            ClarificationItem(
                question_id=prior.question_id if prior else f"q-{slot.slot_id}",
                slot_id=slot.slot_id,
                requirement_name=slot.requirement_name,
                question=question_text,
                why_it_matters=slot.why_it_matters,
                suggested_options=list(slot.suggested_options),
                workflow_status=workflow_status,
                priority_score=slot.priority_score,
                evaluation_outcome=prior.evaluation_outcome if prior else None,
                evaluation_issues=list(prior.evaluation_issues) if prior else [],
                evaluation_summary=prior.evaluation_summary if prior else None,
                last_evaluated_at=prior.last_evaluated_at if prior else None,
                asked_questions=asked_questions,
                next_action=prior.next_action if prior else None,
            )
        )

    # Preserve Answered clarifications for slots resolved via a client reply
    included_slots = {q.slot_id for q in questions}
    for prior in existing_questions or []:
        if (
            prior.workflow_status == QuestionWorkflowStatus.ANSWERED
            and prior.slot_id not in included_slots
        ):
            slot = slots_by_id_map.get(prior.slot_id)
            questions.append(
                ClarificationItem(
                    question_id=prior.question_id,
                    slot_id=prior.slot_id,
                    requirement_name=prior.requirement_name,
                    question=prior.question,
                    why_it_matters=prior.why_it_matters,
                    suggested_options=list(prior.suggested_options),
                    workflow_status=QuestionWorkflowStatus.ANSWERED,
                    priority_score=slot.priority_score if slot else prior.priority_score,
                    evaluation_outcome=prior.evaluation_outcome,
                    evaluation_issues=list(prior.evaluation_issues),
                    evaluation_summary=prior.evaluation_summary,
                    last_evaluated_at=prior.last_evaluated_at,
                    asked_questions=list(prior.asked_questions) or [prior.question],
                    next_action=prior.next_action,
                )
            )
            included_slots.add(prior.slot_id)

    return questions


def update_question_workflow_status(
    questions: List[ClarificationItem],
    question_id: str,
    new_status: QuestionWorkflowStatus,
) -> List[ClarificationItem]:
    """Transition a clarification question across Open -> Asked -> Answered -> Deferred."""
    updated: List[ClarificationItem] = []
    for q in questions:
        if q.question_id == question_id:
            updated.append(
                ClarificationItem(
                    question_id=q.question_id,
                    slot_id=q.slot_id,
                    requirement_name=q.requirement_name,
                    question=q.question,
                    why_it_matters=q.why_it_matters,
                    suggested_options=list(q.suggested_options),
                    workflow_status=new_status,
                    priority_score=q.priority_score,
                    evaluation_outcome=q.evaluation_outcome,
                    evaluation_issues=list(q.evaluation_issues),
                    evaluation_summary=q.evaluation_summary,
                    last_evaluated_at=q.last_evaluated_at,
                    asked_questions=list(q.asked_questions) or [q.question],
                    next_action=q.next_action,
                )
            )
        else:
            updated.append(q)
    return updated
