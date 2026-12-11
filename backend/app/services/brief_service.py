"""Project Brief Generator enforcing strict Confirmed-only eligibility rules."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.domain.models import (
    AnalysisSession,
    DeliverableItem,
    EvaluatedDecisionSlot,
    ProjectBriefData,
    QuestionWorkflowStatus,
    RequirementStatus,
)
from app.services.scope_validation_service import (
    EvidenceClassification,
    build_scope_validation_report,
)

VALID_DELIVERABLE_STATUSES = ("Pending", "In Progress", "Completed")


def normalize_deliverable_status(status: Optional[str], completed: bool) -> tuple[str, bool]:
    if completed:
        return "Completed", True
    if status in VALID_DELIVERABLE_STATUSES:
        return status, status == "Completed"
    return "Pending", False


def _build_deliverable_name(slot: EvaluatedDecisionSlot) -> str:
    mapping = {
        "website_purpose": "Core Website Deliverable",
        "target_audience": "Audience Alignment & Messaging Structure",
        "page_count": "Confirmed Page Architecture",
        "design_style": "Visual Design Implementation",
        "branding_assets": "Brand Identity Integration",
        "mobile_responsiveness": "Responsive Viewport Implementation",
        "required_features": "Core Functional Features",
        "forms_interactions": "Visitor Forms & Lead Interactions",
        "content_responsibility": "Website Copy Integration",
        "media_responsibility": "Imagery & Media Integration",
        "integrations": "Third-Party System Integrations",
        "seo_requirements": "Technical SEO Configuration",
        "deadline": "Target Delivery Milestone Plan",
        "hosting_deployment": "Hosting & Production Deployment",
        "maintenance_support": "Post-Launch Support & Handoff",
    }
    return mapping.get(slot.slot_id, f"{slot.requirement_name} Deliverable")


def generate_project_brief(
    session: AnalysisSession,
    edited_overview: Optional[str] = None,
    edited_deliverables: Optional[List[DeliverableItem]] = None,
    edited_working_assumptions: Optional[List[str]] = None,
) -> ProjectBriefData:
    """Compile an editable, exportable project brief from verified session state.

    STRICT RULES:
    - Only Confirmed requirements enter confirmed_requirements, confirmed_scope,
      and auto-generated deliverables_checklist.
    - Unclear and Missing requirements remain in unresolved_decisions / to_be_confirmed.
    - Working assumptions remain strictly separate and never count as confirmed scope.
    """
    confirmed = [s for s in session.slots if s.status == RequirementStatus.CONFIRMED]
    unresolved = [s for s in session.slots if s.status != RequirementStatus.CONFIRMED]
    confirmed_by_id = {s.slot_id: s for s in confirmed}
    confirmed_slot_ids = set(confirmed_by_id.keys())

    confirmed_scope = [
        f"{slot.requirement_name} — Verified evidence: {slot.exact_evidence}"
        for slot in confirmed
    ]

    if edited_deliverables is not None:
        deliverables: List[DeliverableItem] = []
        for item in edited_deliverables:
            if item.linked_slot_id and item.linked_slot_id not in confirmed_slot_ids:
                continue
            linked_slot = confirmed_by_id.get(item.linked_slot_id)
            norm_status, norm_completed = normalize_deliverable_status(
                getattr(item, "status", None), item.completed
            )
            name = (getattr(item, "name", "") or "").strip() or (
                _build_deliverable_name(linked_slot) if linked_slot else item.text
            )
            description = (getattr(item, "description", "") or "").strip() or (
                f"{linked_slot.reason_for_classification} Evidence: {linked_slot.exact_evidence}"
                if linked_slot
                else item.text
            )
            related_req = (getattr(item, "related_requirement", "") or "").strip() or (
                linked_slot.requirement_name if linked_slot else "Custom Confirmed Deliverable"
            )
            deliverables.append(
                DeliverableItem(
                    deliverable_id=item.deliverable_id,
                    text=item.text,
                    completed=norm_completed,
                    linked_slot_id=item.linked_slot_id,
                    verified_evidence=item.verified_evidence
                    or (linked_slot.exact_evidence if linked_slot else ""),
                    name=name,
                    description=description,
                    related_requirement=related_req,
                    status=norm_status,
                )
            )
    else:
        deliverables = [
            DeliverableItem(
                deliverable_id=f"del-{slot.slot_id}",
                text=f"{slot.requirement_name} (evidenced by {slot.exact_evidence})",
                completed=False,
                linked_slot_id=slot.slot_id,
                verified_evidence=slot.exact_evidence,
                name=_build_deliverable_name(slot),
                description=f"{slot.reason_for_classification} Verified quote: {slot.exact_evidence}.",
                related_requirement=slot.requirement_name,
                status="Pending",
            )
            for slot in confirmed
        ]

    default_overview = (
        f'Project "{session.title}" ({session.client_name}). '
        f"{len(confirmed)} website requirement(s) confirmed from verified client evidence; "
        f"{len(unresolved)} item(s) remain To be confirmed before fixed scope lock."
    )
    resolved_overview = (
        edited_overview.strip()
        if edited_overview and edited_overview.strip()
        else default_overview
    )

    assumptions = (
        list(edited_working_assumptions)
        if edited_working_assumptions is not None
        else list(session.working_assumptions)
    )

    open_questions = [
        q
        for q in session.clarifications
        if q.workflow_status not in (QuestionWorkflowStatus.ANSWERED, QuestionWorkflowStatus.DEFERRED)
    ]

    scope_validation = session.scope_validation or build_scope_validation_report(
        session.slots, assumptions, session.clarifications, session.rejected_spans
    )

    functional_ids = {
        "website_purpose",
        "target_audience",
        "page_count",
        "required_features",
        "forms_interactions",
        "integrations",
    }
    non_functional_ids = {
        "mobile_responsiveness",
        "design_style",
        "branding_assets",
        "seo_requirements",
        "hosting_deployment",
        "maintenance_support",
        "deadline",
    }
    tech_ids = {"mobile_responsiveness", "integrations", "seo_requirements", "hosting_deployment"}
    client_resp_ids = {"content_responsibility", "media_responsibility", "branding_assets", "hosting_deployment"}
    feature_ids = {"website_purpose", "page_count", "required_features", "forms_interactions", "integrations"}
    objective_ids = {"website_purpose", "target_audience", "deadline"}

    structured_confirmed = [
        {
            "slot_id": slot.slot_id,
            "requirement_name": slot.requirement_name,
            "category": slot.category,
            "exact_evidence": slot.exact_evidence,
            "supporting_context": list(slot.supporting_context),
            "summary": slot.reason_for_classification,
        }
        for slot in confirmed
    ]

    project_objectives = [
        f"{slot.requirement_name}: {slot.reason_for_classification} (Evidence: {slot.exact_evidence})"
        for slot in confirmed
        if slot.slot_id in objective_ids
    ]

    functional_requirements = [
        {
            "slot_id": slot.slot_id,
            "requirement_name": slot.requirement_name,
            "evidence": slot.exact_evidence,
            "details": slot.reason_for_classification,
        }
        for slot in confirmed
        if slot.slot_id in functional_ids
    ]

    non_functional_requirements = [
        {
            "slot_id": slot.slot_id,
            "requirement_name": slot.requirement_name,
            "evidence": slot.exact_evidence,
            "details": slot.reason_for_classification,
        }
        for slot in confirmed
        if slot.slot_id in non_functional_ids
    ]

    expected_features = [
        f"{slot.requirement_name} — {slot.exact_evidence}"
        for slot in confirmed
        if slot.slot_id in feature_ids
    ]

    technology_requirements = [
        f"{slot.requirement_name}: {slot.exact_evidence}"
        for slot in confirmed
        if slot.slot_id in tech_ids
    ]

    client_responsibilities = [
        f"{slot.requirement_name}: {slot.exact_evidence}"
        for slot in confirmed
        if slot.slot_id in client_resp_ids
    ]

    pending_clarification_points = [
        {
            "question_id": q.question_id,
            "slot_id": q.slot_id,
            "requirement_name": q.requirement_name,
            "question": q.question,
            "status": q.workflow_status.value,
            "evaluation_outcome": q.evaluation_outcome,
            "evaluation_summary": q.evaluation_summary,
        }
        for q in open_questions
    ]

    unclear_items = list(scope_validation.get("unclear_statements", []))
    unsupported_assumptions = list(scope_validation.get("unsupported_assumptions", []))
    conflicting_requirements = list(scope_validation.get("conflicting_information", []))

    limitations_and_exclusions: List[str] = []
    if unresolved:
        limitations_and_exclusions.append(
            f"{len(unresolved)} unresolved requirement(s) remain outside confirmed scope until clarified by the client."
        )
    if assumptions:
        limitations_and_exclusions.append(
            f"{len(assumptions)} working assumption(s) are tracked separately and excluded from fixed deliverables."
        )
    if conflicting_requirements:
        limitations_and_exclusions.append(
            f"{len(conflicting_requirements)} conflicting requirement(s) are blocked from deliverables until resolved."
        )
    for q in session.clarifications:
        if q.workflow_status == QuestionWorkflowStatus.DEFERRED:
            limitations_and_exclusions.append(
                f"Deferred clarification for {q.requirement_name}: excluded from current scope."
            )

    important_notes: List[str] = [
        "All confirmed scope items and deliverables below are derived exclusively from verified client text.",
        (
            "Scope validation passed with zero conflicting or unclear blockers."
            if scope_validation.get("is_scope_ready_for_lock")
            else "Scope lock pending: resolve remaining conflicting, unclear, or missing requirements before finalizing fixed scope."
        ),
    ]
    if session.client_replies:
        important_notes.append(
            f"Incorporates {len(session.client_replies)} evaluated client clarification repl{'y' if len(session.client_replies) == 1 else 'ies'}."
        )

    generated_at = datetime.now(timezone.utc).isoformat()

    structured_brief: Dict[str, Any] = {
        "project_title": session.title,
        "client_name": session.client_name,
        "generated_at": generated_at,
        "project_overview": resolved_overview,
        "project_objectives": project_objectives,
        "confirmed_requirements": structured_confirmed,
        "project_scope": list(confirmed_scope),
        "functional_requirements": functional_requirements,
        "non_functional_requirements": non_functional_requirements,
        "expected_features": expected_features,
        "deliverables": [
            {
                "deliverable_id": d.deliverable_id,
                "name": d.name,
                "description": d.description,
                "related_requirement": d.related_requirement,
                "linked_slot_id": d.linked_slot_id,
                "status": d.status,
                "completed": d.completed,
                "verified_evidence": d.verified_evidence,
                "text": d.text,
            }
            for d in deliverables
        ],
        "technology_requirements": technology_requirements,
        "client_responsibilities": client_responsibilities,
        "pending_clarification_points": pending_clarification_points,
        "unclear_statements": unclear_items,
        "unsupported_assumptions": unsupported_assumptions,
        "conflicting_requirements": conflicting_requirements,
        "project_limitations_and_exclusions": limitations_and_exclusions,
        "important_notes": important_notes,
        "information_categories": {
            EvidenceClassification.CONFIRMED.value: structured_confirmed,
            "INFORMATION_NEEDING_CLARIFICATION": [
                {
                    "slot_id": s.slot_id,
                    "requirement_name": s.requirement_name,
                    "status": s.status.value,
                    "missing_information": s.missing_information or s.reason_for_classification,
                }
                for s in unresolved
            ],
            "UNSUPPORTED_ASSUMPTIONS": unsupported_assumptions,
            "CONFLICTING_INFORMATION": conflicting_requirements,
        },
        "scope_ready_for_lock": bool(scope_validation.get("is_scope_ready_for_lock", False)),
    }

    return ProjectBriefData(
        project_overview=resolved_overview,
        confirmed_requirements=confirmed,
        deliverables_checklist=deliverables,
        confirmed_scope=confirmed_scope,
        unresolved_decisions=unresolved,
        to_be_confirmed=unresolved,
        working_assumptions=assumptions,
        open_questions=open_questions,
        generated_at=generated_at,
        structured_brief=structured_brief,
    )
