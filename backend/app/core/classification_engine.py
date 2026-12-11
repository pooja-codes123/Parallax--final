"""Deterministic requirement classification engine.

Final authority over requirement status (Confirmed, Unclear, Missing).
AI suggestions cannot bypass these deterministic rules.
"""

from __future__ import annotations

from typing import List, Tuple

from app.domain.models import (
    CandidateInterpretation,
    CandidateVerdict,
    DecisionSlotDefinition,
    EvidenceSpan,
    RequirementStatus,
    SpanVerificationResult,
    VagueTermMatch,
)


def classify_decision_slot(
    slot: DecisionSlotDefinition,
    verified_spans: List[EvidenceSpan],
    rejected_spans: List[SpanVerificationResult],
    candidates: List[CandidateInterpretation],
    vague_terms: List[VagueTermMatch],
    has_conflicting_evidence: bool = False,
) -> Tuple[RequirementStatus, str, str, int]:
    """Classify a decision slot deterministically.

    Returns:
        (status, exact_evidence_display, reason_for_classification, ambiguity_score)
    """
    verified_span_ids = {s.span_id for s in verified_spans}

    # Filter out assumptions, Unknown/other pool entries, and candidates lacking verified spans
    grounded_candidates = [
        c
        for c in candidates
        if not c.is_assumption
        and not c.is_unknown_other
        and c.candidate_id.lower() != "unknown_other"
        and any(sid in verified_span_ids for sid in c.supporting_span_ids)
    ]

    # Condition 1 & 2: Candidate survives ONLY if entailed in BOTH independent passes
    # and never contradicted or left merely compatible_unaddressed in either pass
    surviving_candidates = [
        c
        for c in grounded_candidates
        if c.surviving
        and c.effective_pass1_verdict() == CandidateVerdict.ENTAILED
        and c.effective_pass2_verdict() == CandidateVerdict.ENTAILED
    ]

    blocking_vague_terms = [vt for vt in vague_terms if vt.blocks_confirmation]

    # Case C: MISSING — no verified source span supports this decision
    if len(verified_spans) == 0:
        reason = "No verified source span supports this decision slot."
        if rejected_spans:
            reason += f" ({len(rejected_spans)} unverified span(s) were rejected.)"
        return RequirementStatus.MISSING, "No evidence", reason, 3

    # Format exact verbatim evidence string from verified spans
    unique_quotes: List[str] = []
    for span in verified_spans:
        quoted = f'"{span.text}"'
        if quoted not in unique_quotes:
            unique_quotes.append(quoted)
    exact_evidence_display = ", ".join(unique_quotes)

    # Case B: UNCLEAR checks (strictly enforced in order)
    if has_conflicting_evidence:
        return (
            RequirementStatus.UNCLEAR,
            exact_evidence_display,
            "Conflicting evidence exists across client statements for this decision slot.",
            3,
        )

    if len(blocking_vague_terms) > 0:
        phrases = ", ".join(f'"{vt.phrase}"' for vt in blocking_vague_terms)
        return (
            RequirementStatus.UNCLEAR,
            exact_evidence_display,
            f"Vague-term blocker detected ({phrases}); subjective wording cannot confirm concrete requirements.",
            2 if len(verified_spans) > 0 and slot.slot_id != "deadline" else 3,
        )

    if len(grounded_candidates) == 0:
        return (
            RequirementStatus.UNCLEAR,
            exact_evidence_display,
            "Related wording exists, but no non-assumption candidate interpretation is entailed by verified spans.",
            2,
        )

    if len(surviving_candidates) == 0:
        # Check if passes disagreed or failed entailment
        pass1_only = any(
            c.effective_pass1_verdict() == CandidateVerdict.ENTAILED
            and c.effective_pass2_verdict() != CandidateVerdict.ENTAILED
            for c in grounded_candidates
        )
        pass2_only = any(
            c.effective_pass2_verdict() == CandidateVerdict.ENTAILED
            and c.effective_pass1_verdict() != CandidateVerdict.ENTAILED
            for c in grounded_candidates
        )
        if pass1_only or pass2_only:
            return (
                RequirementStatus.UNCLEAR,
                exact_evidence_display,
                "Independent judging passes disagreed on whether the evidence explicitly entails the requirement.",
                2,
            )
        return (
            RequirementStatus.UNCLEAR,
            exact_evidence_display,
            "Evidence is related but insufficient to explicitly entail a single interpretation in both judging passes.",
            2,
        )

    if len(surviving_candidates) > 1:
        return (
            RequirementStatus.UNCLEAR,
            exact_evidence_display,
            f"Multiple candidate interpretations ({len(surviving_candidates)}) survive; ambiguity must be resolved.",
            2,
        )

    # Case A: CONFIRMED — ALL 5 conditions satisfied
    winning: CandidateInterpretation = surviving_candidates[0]
    return (
        RequirementStatus.CONFIRMED,
        exact_evidence_display,
        f"Confirmed: single interpretation ('{winning.interpretation}') explicitly entailed across both judging passes with verified evidence and no vague-term blockers or conflicts.",
        1,
    )
