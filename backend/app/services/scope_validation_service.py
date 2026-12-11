"""Stronger evidence verification, conflict detection, unsupported assumption detection, and scope validation."""

from __future__ import annotations

import re
from dataclasses import dataclass
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple

from app.domain.models import (
    CandidateVerdict,
    ClarificationItem,
    DecisionSlotDefinition,
    EvaluatedDecisionSlot,
    EvidenceSpan,
    RequirementStatus,
    SourceType,
)


class EvidenceClassification(str, Enum):
    CONFIRMED = "CONFIRMED"
    UNSUPPORTED = "UNSUPPORTED"
    UNCLEAR = "UNCLEAR"
    CONFLICTING = "CONFLICTING"


@dataclass(frozen=True)
class DetectedConflict:
    slot_id: str
    requirement_name: str
    statement_a: str
    evidence_a: str
    span_a: Optional[EvidenceSpan]
    statement_b: str
    evidence_b: str
    span_b: Optional[EvidenceSpan]
    explanation: str
    clarification_question: str

    def to_dict(self) -> Dict[str, Any]:
        return {
            "slot_id": self.slot_id,
            "requirement_name": self.requirement_name,
            "statement_a": self.statement_a,
            "evidence_a": self.evidence_a,
            "statement_b": self.statement_b,
            "evidence_b": self.evidence_b,
            "explanation": self.explanation,
            "clarification_question": self.clarification_question,
        }


@dataclass(frozen=True)
class UnsupportedAssumptionRecord:
    id: str
    slot_id: str
    requirement_name: str
    inferred_requirement: str
    reason_unsupported: str
    available_evidence: Optional[str]
    clarification_question: str

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "slot_id": self.slot_id,
            "requirement_name": self.requirement_name,
            "inferred_requirement": self.inferred_requirement,
            "reason_unsupported": self.reason_unsupported,
            "available_evidence": self.available_evidence,
            "clarification_question": self.clarification_question,
        }


def extract_context_snippet(text: str, start_offset: int, end_offset: int, radius: int = 85) -> str:
    """Return the enclosing sentence or bounded context snippet around a verified span."""
    if not text or start_offset < 0 or end_offset > len(text) or start_offset >= end_offset:
        return ""

    # Expand to sentence boundaries if reasonably sized
    left_bound = max(0, start_offset - radius)
    right_bound = min(len(text), end_offset + radius)

    # Prefer sentence start/end inside a generous window
    sent_start = max(
        text.rfind(".", max(0, start_offset - 160), start_offset),
        text.rfind("!", max(0, start_offset - 160), start_offset),
        text.rfind("?", max(0, start_offset - 160), start_offset),
        text.rfind("\n", max(0, start_offset - 160), start_offset),
    )
    if sent_start != -1:
        left = sent_start + 1
    else:
        left = left_bound
        if left > 0:
            space_idx = text.rfind(" ", 0, left)
            if space_idx != -1:
                left = space_idx + 1

    candidates_end = [
        idx
        for idx in (
            text.find(".", end_offset, min(len(text), end_offset + 160)),
            text.find("!", end_offset, min(len(text), end_offset + 160)),
            text.find("?", end_offset, min(len(text), end_offset + 160)),
            text.find("\n", end_offset, min(len(text), end_offset + 160)),
        )
        if idx != -1
    ]
    if candidates_end:
        right = min(candidates_end) + 1
    else:
        right = right_bound
        if right < len(text):
            space_idx = text.find(" ", right)
            if space_idx != -1 and space_idx - right <= 24:
                right = space_idx

    snippet = text[left:right].strip()
    if left > 0 and sent_start == -1:
        snippet = f"...{snippet}"
    if right < len(text) and not candidates_end:
        snippet = f"{snippet}..."
    return snippet


_CLAUSE_SPLIT_RE = re.compile(r"[^.!?\n;]+(?:[.!?\n;]+|$)")
_PAGE_MENTION_RE = re.compile(
    r"\b(?:(\d+)\s*[-\s]?(?:pages?|screens?|views?)|(single|one)[-\s]page)\b",
    re.IGNORECASE,
)
_HOST_MENTION_RE = re.compile(
    r"\b(vercel|netlify|cloudflare(?:\s+pages)?|aws|wp\s+engine|bluehost|godaddy|webflow\s+hosting|wordpress\s+hosting)\b",
    re.IGNORECASE,
)


def _split_clauses_with_offsets(text: str) -> List[Tuple[str, int, int]]:
    """Split text into sentence/clause units while preserving exact character offsets."""
    clauses: List[Tuple[str, int, int]] = []
    for match in _CLAUSE_SPLIT_RE.finditer(text):
        raw = match.group(0)
        stripped = raw.strip()
        if not stripped:
            continue
        lead_ws = len(raw) - len(raw.lstrip())
        start = match.start() + lead_ws
        end = start + len(stripped)
        clauses.append((stripped, start, end))
    return clauses


# Polarity conflict rules: (slot_id, topic_label, positive_regex, negative_regex)
_POLARITY_CONFLICT_RULES: List[Tuple[str, str, re.Pattern[str], re.Pattern[str]]] = [
    (
        "required_features",
        "User registration / accounts",
        re.compile(
            r"\b(?:user\s+)?(?:registration|sign[\s-]?up|login|user\s+accounts?|member\s+accounts?)\b"
            r"(?=[^.!?\n]*(?:\b(?:is|are|must\s+be|should\s+be|will\s+be)\s+(?:required|mandatory|needed|enabled)|"
            r"\b(?:required|mandatory|needed)\b))"
            r"|\b(?:require|must\s+have|must\s+support|must\s+include|need)\s+(?:user\s+)?(?:registration|login|user\s+accounts?)\b",
            re.IGNORECASE,
        ),
        re.compile(
            r"\b(?:user\s+)?(?:registration|sign[\s-]?up|login|user\s+accounts?|member\s+accounts?)\s+"
            r"(?:is\s+not\s+required|are\s+not\s+required|not\s+required|not\s+needed|optional|disabled|unnecessary)\b"
            r"|\b(?:no|without|skip|browse\s+without|guest\s+checkout\s+without)\s+(?:user\s+)?(?:registration|login|accounts?|sign[\s-]?up)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "integrations",
        "Online payment / UPI support",
        re.compile(
            r"\b(?:upi(?:\s+payments?)?|online\s+payments?|payment\s+(?:gateway|processing)|stripe|paypal|checkout)\b"
            r"(?=[^.!?\n]*\b(?:required|mandatory|needed|supported|support|accept|include|must|enable)\b)"
            r"|\b(?:support|accept|include|require|enable|need)\s+(?:upi(?:\s+payments?)?|online\s+payments?|stripe|paypal|checkout)\b",
            re.IGNORECASE,
        ),
        re.compile(
            r"\b(?:no|without|not\s+accept|disable|exclude)\s+(?:upi(?:\s+payments?)?|online\s+payments?|payments?|checkout)\b"
            r"|\b(?:upi(?:\s+payments?)?|online\s+payments?|payments?|checkout)\s+(?:is\s+not\s+required|not\s+needed|disabled|not\s+supported)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "mobile_responsiveness",
        "Mobile responsiveness",
        re.compile(
            r"\b(?:mobile-friendly|mobile\s+responsive|responsive\s+(?:design|layout)|mobile\s+support|mobile-first)\b",
            re.IGNORECASE,
        ),
        re.compile(
            r"\b(?:desktop[\s-]only|not\s+mobile|no\s+mobile|skip\s+mobile|mobile\s+(?:is\s+)?not\s+(?:needed|required))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "forms_interactions",
        "Contact / inquiry form",
        re.compile(
            r"\b(?:need|require|include|want|with)\s+(?:a\s+)?(?:contact\s+form|lead\s+form|inquiry\s+form)\b"
            r"|\b(?:contact\s+form|inquiry\s+form)\s+(?:is\s+)?(?:required|needed)\b",
            re.IGNORECASE,
        ),
        re.compile(
            r"\b(?:no|without|skip|remove)\s+(?:a\s+)?(?:contact\s+form|lead\s+form|inquiry\s+form)\b"
            r"|\b(?:contact\s+form|inquiry\s+form)\s+(?:is\s+)?(?:not\s+required|not\s+needed)\b",
            re.IGNORECASE,
        ),
    ),
]


def detect_conflicting_statements_in_text(
    text: str,
    slot_map: Dict[str, DecisionSlotDefinition],
    source_type: SourceType = SourceType.ORIGINAL_REQUEST,
    span_prefix: str = "conf",
) -> Dict[str, DetectedConflict]:
    """Detect explicit contradictory statements inside a single request or reply."""
    conflicts: Dict[str, DetectedConflict] = {}
    clauses = _split_clauses_with_offsets(text)

    # 1. Polarity / Boolean contradictions
    for slot_id, topic, pos_re, neg_re in _POLARITY_CONFLICT_RULES:
        if slot_id not in slot_map or slot_id in conflicts:
            continue
        pos_hits: List[Tuple[str, EvidenceSpan]] = []
        neg_hits: List[Tuple[str, EvidenceSpan]] = []

        for idx, (clause, c_start, _c_end) in enumerate(clauses, start=1):
            m_neg = neg_re.search(clause)
            pos_search_clause = clause
            if m_neg:
                ev_text = text[c_start + m_neg.start() : c_start + m_neg.end()]
                neg_hits.append(
                    (
                        clause,
                        EvidenceSpan(
                            span_id=f"{span_prefix}-{slot_id}-neg-{idx}",
                            text=ev_text,
                            start_offset=c_start + m_neg.start(),
                            end_offset=c_start + m_neg.end(),
                            slot_id=slot_id,
                            source_type=source_type,
                        ),
                    )
                )
                # Mask negative match spans with spaces so positive regex still catches
                # an explicit contradiction in the same clause without matching inside "not required".
                pos_search_clause = neg_re.sub(
                    lambda m: " " * (m.end() - m.start()),
                    clause,
                )

            m_pos = pos_re.search(pos_search_clause)
            if m_pos:
                ev_text = text[c_start + m_pos.start() : c_start + m_pos.end()]
                pos_hits.append(
                    (
                        clause,
                        EvidenceSpan(
                            span_id=f"{span_prefix}-{slot_id}-pos-{idx}",
                            text=ev_text,
                            start_offset=c_start + m_pos.start(),
                            end_offset=c_start + m_pos.end(),
                            slot_id=slot_id,
                            source_type=source_type,
                        ),
                    )
                )

        if pos_hits and neg_hits:
            stmt_a, sp_a = pos_hits[0]
            stmt_b, sp_b = neg_hits[0]
            req_name = slot_map[slot_id].requirement_name
            conflicts[slot_id] = DetectedConflict(
                slot_id=slot_id,
                requirement_name=req_name,
                statement_a=stmt_a,
                evidence_a=sp_a.text,
                span_a=sp_a,
                statement_b=stmt_b,
                evidence_b=sp_b.text,
                span_b=sp_b,
                explanation=(
                    f'Contradictory statements found for {topic}: "{sp_a.text}" vs "{sp_b.text}". '
                    "Neither statement can be automatically chosen without client confirmation."
                ),
                clarification_question=(
                    f'Your request contains conflicting statements about {topic.lower()}: '
                    f'"{stmt_a}" versus "{stmt_b}". Which behavior should be included in the confirmed scope?'
                ),
            )

    # 2. Quantitative contradictions on page_count (e.g., "4-page" vs "10 pages", "single-page" vs "6 pages")
    if "page_count" in slot_map and "page_count" not in conflicts:
        page_mentions: List[Tuple[str, str, EvidenceSpan]] = []
        for idx, (clause, c_start, _c_end) in enumerate(clauses, start=1):
            for m in _PAGE_MENTION_RE.finditer(clause):
                num_val = m.group(1) if m.group(1) else "1"
                ev_text = text[c_start + m.start() : c_start + m.end()]
                page_mentions.append(
                    (
                        num_val,
                        clause,
                        EvidenceSpan(
                            span_id=f"{span_prefix}-page_count-{idx}-{m.start()}",
                            text=ev_text,
                            start_offset=c_start + m.start(),
                            end_offset=c_start + m.end(),
                            slot_id="page_count",
                            source_type=source_type,
                        ),
                    )
                )
        distinct_nums = []
        for num_val, clause, sp in page_mentions:
            if not any(n == num_val for n, _, _ in distinct_nums):
                distinct_nums.append((num_val, clause, sp))
        if len(distinct_nums) >= 2:
            (_, stmt_a, sp_a), (_, stmt_b, sp_b) = distinct_nums[0], distinct_nums[1]
            conflicts["page_count"] = DetectedConflict(
                slot_id="page_count",
                requirement_name=slot_map["page_count"].requirement_name,
                statement_a=stmt_a,
                evidence_a=sp_a.text,
                span_a=sp_a,
                statement_b=stmt_b,
                evidence_b=sp_b.text,
                span_b=sp_b,
                explanation=(
                    f'Conflicting page counts detected: "{sp_a.text}" versus "{sp_b.text}". '
                    "Exact page count must be clarified before locking scope."
                ),
                clarification_question=(
                    f'Your message mentions both "{sp_a.text}" and "{sp_b.text}". '
                    "How many total pages should be included in Phase 1?"
                ),
            )

    # 3. Hosting / deployment conflict (e.g., "hosted on Vercel" vs "hosted on AWS")
    if "hosting_deployment" in slot_map and "hosting_deployment" not in conflicts:
        host_mentions: List[Tuple[str, str, EvidenceSpan]] = []
        for idx, (clause, c_start, _c_end) in enumerate(clauses, start=1):
            for m in _HOST_MENTION_RE.finditer(clause):
                ev_text = text[c_start + m.start() : c_start + m.end()]
                key = ev_text.lower().strip()
                if not any(k == key for k, _, _ in host_mentions):
                    host_mentions.append(
                        (
                            key,
                            clause,
                            EvidenceSpan(
                                span_id=f"{span_prefix}-hosting-{idx}-{m.start()}",
                                text=ev_text,
                                start_offset=c_start + m.start(),
                                end_offset=c_start + m.end(),
                                slot_id="hosting_deployment",
                                source_type=source_type,
                            ),
                        )
                    )
        # Note: GoDaddy DNS + WP Engine hosting is NOT a conflict; only flag if >=2 distinct hosting targets with host/deploy verbs
        hosting_platforms = [
            item
            for item in host_mentions
            if item[0] not in ("godaddy",)
        ]
        if len(hosting_platforms) >= 2:
            (_, stmt_a, sp_a), (_, stmt_b, sp_b) = hosting_platforms[0], hosting_platforms[1]
            conflicts["hosting_deployment"] = DetectedConflict(
                slot_id="hosting_deployment",
                requirement_name=slot_map["hosting_deployment"].requirement_name,
                statement_a=stmt_a,
                evidence_a=sp_a.text,
                span_a=sp_a,
                statement_b=stmt_b,
                evidence_b=sp_b.text,
                span_b=sp_b,
                explanation=(
                    f'Multiple conflicting hosting targets stated: "{sp_a.text}" vs "{sp_b.text}".'
                ),
                clarification_question=(
                    f'You referenced both "{sp_a.text}" and "{sp_b.text}" for hosting. '
                    "Which single hosting platform should we deploy to?"
                ),
            )

    return conflicts


def detect_cross_statement_conflict(
    slot: DecisionSlotDefinition,
    original_request: str,
    existing_spans: List[EvidenceSpan],
    client_reply: str,
    previously_conflicting: bool = False,
) -> Optional[DetectedConflict]:
    """Check whether client_reply introduces an internal contradiction or contradicts existing_spans."""
    slot_map = {slot.slot_id: slot}
    internal = detect_conflicting_statements_in_text(
        client_reply, slot_map, source_type=SourceType.CLIENT_REPLY, span_prefix="rep-conf"
    )
    if slot.slot_id in internal:
        return internal[slot.slot_id]

    if not existing_spans or not client_reply.strip():
        return None

    # Check if existing spans and client reply assert opposite polarities for the same rule
    orig_joined = " ".join(sp.text for sp in existing_spans)
    reply_lower = client_reply.lower()

    # If the slot was already conflicting and the reply explicitly resolves/chooses one, don't auto-flag
    # a cross-conflict just for picking one of the two options unless reply itself says "actually / changed"
    resolution_markers = (
        "let's stick to",
        "stick to",
        "we decided",
        "confirmed:",
        "final decision",
        "go with",
        "choose",
        "we want",
    )
    is_explicit_resolution = previously_conflicting and any(
        m in reply_lower for m in resolution_markers
    )

    for rule_slot, topic, pos_re, neg_re in _POLARITY_CONFLICT_RULES:
        if rule_slot != slot.slot_id:
            continue
        orig_has_pos = bool(pos_re.search(orig_joined) or pos_re.search(original_request))
        orig_has_neg = bool(neg_re.search(orig_joined) or neg_re.search(original_request))
        rep_has_pos = bool(pos_re.search(client_reply))
        rep_has_neg = bool(neg_re.search(client_reply))
        if not is_explicit_resolution and ((orig_has_pos and rep_has_neg) or (orig_has_neg and rep_has_pos)):
            stmt_a = extract_context_snippet(
                original_request,
                existing_spans[0].start_offset,
                existing_spans[0].end_offset,
            ) or existing_spans[0].text
            return DetectedConflict(
                slot_id=slot.slot_id,
                requirement_name=slot.requirement_name,
                statement_a=stmt_a,
                evidence_a=existing_spans[0].text,
                span_a=existing_spans[0],
                statement_b=client_reply.strip(),
                evidence_b=client_reply.strip()[:90],
                span_b=None,
                explanation=(
                    f'Client reply contradicts earlier evidence regarding {topic}: '
                    f'"{existing_spans[0].text}" vs "{client_reply.strip()}".'
                ),
                clarification_question=(
                    f'Your earlier note stated "{existing_spans[0].text}", while your latest reply says '
                    f'"{client_reply.strip()}". Please confirm which statement reflects your final requirement.'
                ),
            )

    # Page count numeric conflict against previously non-conflicting evidence
    if slot.slot_id == "page_count" and not is_explicit_resolution:
        orig_nums = [
            m.group(1) or "1"
            for sp in existing_spans
            for m in _PAGE_MENTION_RE.finditer(sp.text)
        ]
        rep_nums = [
            m.group(1) or "1"
            for m in _PAGE_MENTION_RE.finditer(client_reply)
        ]
        if orig_nums and rep_nums and set(orig_nums) != set(rep_nums):
            stmt_a = extract_context_snippet(
                original_request,
                existing_spans[0].start_offset,
                existing_spans[0].end_offset,
            ) or existing_spans[0].text
            return DetectedConflict(
                slot_id=slot.slot_id,
                requirement_name=slot.requirement_name,
                statement_a=stmt_a,
                evidence_a=existing_spans[0].text,
                span_a=existing_spans[0],
                statement_b=client_reply.strip(),
                evidence_b=f"{rep_nums[0]} pages",
                span_b=None,
                explanation=(
                    f'Reply specifies {rep_nums[0]} page(s), conflicting with earlier statement "{existing_spans[0].text}".'
                ),
                clarification_question=(
                    f'Earlier text mentioned "{existing_spans[0].text}" while your reply mentions {rep_nums[0]} page(s). '
                    "Which page count is final?"
                ),
            )

    return None


def enrich_slot_validation(
    slot: EvaluatedDecisionSlot,
    source_texts: Dict[SourceType, str],
    detected_conflict: Optional[DetectedConflict] = None,
) -> EvaluatedDecisionSlot:
    """Attach EvidenceClassification, supporting context, missing info, conflict & assumption metadata."""
    # Supporting context around every verified span
    contexts: List[str] = []
    for sp in slot.verified_spans:
        src = source_texts.get(sp.source_type, "")
        snippet = extract_context_snippet(src, sp.start_offset, sp.end_offset)
        if snippet and snippet not in contexts:
            contexts.append(snippet)

    assumption_cands = [
        c
        for c in slot.candidate_interpretations
        if c.is_assumption or c.is_unknown_other
    ]
    grounded_non_assumptions = [
        c
        for c in slot.candidate_interpretations
        if not c.is_assumption
        and not c.is_unknown_other
        and c.candidate_id.lower() != "unknown_other"
        and c.supporting_span_ids
    ]

    conflict_dict: Optional[Dict[str, Any]] = slot.conflict_details
    if detected_conflict is not None:
        conflict_dict = detected_conflict.to_dict()
    elif slot.has_conflicting_evidence and conflict_dict is None:
        ev_a = slot.verified_spans[0].text if len(slot.verified_spans) >= 1 else slot.exact_evidence
        ev_b = slot.verified_spans[1].text if len(slot.verified_spans) >= 2 else "Conflicting statement"
        stmt_a = contexts[0] if len(contexts) >= 1 else ev_a
        stmt_b = contexts[1] if len(contexts) >= 2 else ev_b
        conflict_dict = {
            "slot_id": slot.slot_id,
            "requirement_name": slot.requirement_name,
            "statement_a": stmt_a,
            "evidence_a": ev_a,
            "statement_b": stmt_b,
            "evidence_b": ev_b,
            "explanation": slot.reason_for_classification,
            "clarification_question": (
                slot.clarification_question
                or f'Conflicting statements exist for {slot.requirement_name} ("{ev_a}" vs "{ev_b}"). Which should apply?'
            ),
        }

    assumption_dict: Optional[Dict[str, Any]] = None
    missing_info: Optional[str] = None
    clarification_q = slot.clarification_question

    # 4-way EvidenceClassification assignment
    if slot.has_conflicting_evidence or detected_conflict is not None:
        classification = EvidenceClassification.CONFLICTING.value
        missing_info = (
            conflict_dict.get("explanation")
            if conflict_dict
            else "Client statements contradict each other; client must confirm which statement stands."
        )
        if detected_conflict is not None:
            clarification_q = detected_conflict.clarification_question
    elif slot.status == RequirementStatus.CONFIRMED:
        classification = EvidenceClassification.CONFIRMED.value
        missing_info = None
        conflict_dict = None
    elif (
        slot.status == RequirementStatus.MISSING
        or (assumption_cands and not grounded_non_assumptions and not slot.vague_terms)
        or (slot.rejected_spans and not slot.verified_spans)
    ):
        classification = EvidenceClassification.UNSUPPORTED.value
        if assumption_cands:
            inferred_desc = "; ".join(c.interpretation for c in assumption_cands)
            avail = slot.exact_evidence if slot.verified_spans else None
            reason_unsup = (
                f'Inferred "{inferred_desc}" is not explicitly confirmed by verified client evidence.'
            )
            assumption_dict = {
                "inferred_requirement": inferred_desc,
                "reason_unsupported": reason_unsup,
                "available_evidence": avail,
            }
            missing_info = reason_unsup
        elif slot.rejected_spans:
            rej_text = ", ".join(f'"{r.span.text}"' for r in slot.rejected_spans)
            reason_unsup = f"Candidate claim ({rej_text}) could not be verified verbatim in client text."
            assumption_dict = {
                "inferred_requirement": slot.rejected_spans[0].span.text,
                "reason_unsupported": reason_unsup,
                "available_evidence": None,
            }
            missing_info = reason_unsup
        else:
            missing_info = (
                f"No supporting statement for {slot.requirement_name.lower()} appears in client text; "
                "assuming this requirement without confirmation is unsupported."
            )
    else:
        classification = EvidenceClassification.UNCLEAR.value
        if slot.vague_terms:
            missing_info = " ".join(
                dict.fromkeys(vt.what_needs_clarification for vt in slot.vague_terms)
            )
        elif any(
            c.effective_pass1_verdict() == CandidateVerdict.ENTAILED
            and c.effective_pass2_verdict() != CandidateVerdict.ENTAILED
            for c in grounded_non_assumptions
        ):
            missing_info = "Statements are ambiguous and did not pass independent verification."
        else:
            missing_info = (
                f"Existing phrasing ({slot.exact_evidence}) lacks concrete measurable details needed to confirm scope."
            )

    return EvaluatedDecisionSlot(
        slot_id=slot.slot_id,
        requirement_name=slot.requirement_name,
        category=slot.category,
        status=slot.status,
        exact_evidence=slot.exact_evidence,
        evidence_span_ids=list(slot.evidence_span_ids),
        verified_spans=list(slot.verified_spans),
        rejected_spans=list(slot.rejected_spans),
        candidate_interpretations=list(slot.candidate_interpretations),
        vague_terms=list(slot.vague_terms),
        has_conflicting_evidence=slot.has_conflicting_evidence or (detected_conflict is not None),
        reason_for_classification=slot.reason_for_classification,
        ambiguity_score=slot.ambiguity_score,
        scope_impact_score=slot.scope_impact_score,
        relative_effort_score=slot.relative_effort_score,
        priority_score=slot.priority_score,
        clarification_question=clarification_q,
        why_it_matters=slot.why_it_matters,
        suggested_options=list(slot.suggested_options),
        unknown_other_guard_active=slot.unknown_other_guard_active,
        evidence_classification=classification,
        supporting_context=contexts,
        missing_information=missing_info,
        conflict_details=conflict_dict,
        assumption_details=assumption_dict,
    )


def build_scope_validation_report(
    slots: List[EvaluatedDecisionSlot],
    working_assumptions: List[str],
    clarifications: List[ClarificationItem],
    rejected_spans: Optional[List[Any]] = None,
) -> Dict[str, Any]:
    """Compile structured Improvement 2 scope validation report from evaluated slots."""
    q_by_slot = {q.slot_id: q.question for q in clarifications}

    confirmed_items: List[Dict[str, Any]] = []
    unsupported_items: List[Dict[str, Any]] = []
    unclear_items: List[Dict[str, Any]] = []
    conflicting_items: List[Dict[str, Any]] = []

    counts = {
        EvidenceClassification.CONFIRMED.value: 0,
        EvidenceClassification.UNSUPPORTED.value: 0,
        EvidenceClassification.UNCLEAR.value: 0,
        EvidenceClassification.CONFLICTING.value: 0,
        "total": len(slots),
    }

    for slot in slots:
        cls = slot.evidence_classification or EvidenceClassification.UNSUPPORTED.value
        if cls in counts:
            counts[cls] += 1

        if cls == EvidenceClassification.CONFIRMED.value:
            confirmed_items.append(
                {
                    "slot_id": slot.slot_id,
                    "requirement_name": slot.requirement_name,
                    "exact_evidence": slot.exact_evidence,
                    "supporting_context": list(slot.supporting_context),
                    "reason": slot.reason_for_classification,
                }
            )
        elif cls == EvidenceClassification.CONFLICTING.value:
            cd = slot.conflict_details or {}
            conflicting_items.append(
                {
                    "slot_id": slot.slot_id,
                    "requirement_name": slot.requirement_name,
                    "statement_a": cd.get("statement_a", slot.exact_evidence),
                    "evidence_a": cd.get("evidence_a", slot.exact_evidence),
                    "statement_b": cd.get("statement_b", ""),
                    "evidence_b": cd.get("evidence_b", ""),
                    "explanation": cd.get("explanation", slot.reason_for_classification),
                    "clarification_question": (
                        cd.get("clarification_question")
                        or slot.clarification_question
                        or q_by_slot.get(slot.slot_id, "")
                    ),
                }
            )
        elif cls == EvidenceClassification.UNCLEAR.value:
            unclear_items.append(
                {
                    "slot_id": slot.slot_id,
                    "requirement_name": slot.requirement_name,
                    "original_statement": slot.exact_evidence,
                    "supporting_context": list(slot.supporting_context),
                    "missing_information": slot.missing_information or slot.reason_for_classification,
                    "vague_terms": [vt.phrase for vt in slot.vague_terms],
                    "clarification_question": (
                        slot.clarification_question or q_by_slot.get(slot.slot_id, "")
                    ),
                }
            )
        else:
            ad = slot.assumption_details or {}
            inferred_req = ad.get("inferred_requirement") or slot.requirement_name
            reason_unsup = (
                ad.get("reason_unsupported")
                or slot.missing_information
                or slot.reason_for_classification
            )
            unsupported_items.append(
                {
                    "id": f"unsup-{slot.slot_id}",
                    "slot_id": slot.slot_id,
                    "requirement_name": slot.requirement_name,
                    "inferred_requirement": inferred_req,
                    "reason_unsupported": reason_unsup,
                    "available_evidence": (
                        ad.get("available_evidence")
                        if "available_evidence" in ad
                        else (slot.exact_evidence if slot.verified_spans else None)
                    ),
                    "clarification_question": (
                        slot.clarification_question or q_by_slot.get(slot.slot_id, "")
                    ),
                }
            )

        # Also catch any explicit assumption candidates even on slots classified UNCLEAR
        if cls != EvidenceClassification.UNSUPPORTED.value:
            for cand in slot.candidate_interpretations:
                if cand.is_assumption or cand.is_unknown_other:
                    unsupported_items.append(
                        {
                            "id": f"unsup-cand-{slot.slot_id}-{cand.candidate_id}",
                            "slot_id": slot.slot_id,
                            "requirement_name": slot.requirement_name,
                            "inferred_requirement": cand.interpretation,
                            "reason_unsupported": (
                                "Inferred assumption without explicit client confirmation; excluded from confirmed scope."
                            ),
                            "available_evidence": slot.exact_evidence if slot.verified_spans else None,
                            "clarification_question": (
                                slot.clarification_question or q_by_slot.get(slot.slot_id, "")
                            ),
                        }
                    )

    # Include any rejected spans as unsupported claims if not already covered
    for r_idx, rej in enumerate(rejected_spans or [], start=1):
        already = any(
            u["slot_id"] == rej.span.slot_id and rej.span.text in u["inferred_requirement"]
            for u in unsupported_items
        )
        if not already:
            unsupported_items.append(
                {
                    "id": f"unsup-rej-{r_idx}",
                    "slot_id": rej.span.slot_id,
                    "requirement_name": rej.span.slot_id,
                    "inferred_requirement": rej.span.text,
                    "reason_unsupported": (
                        f"Rejected unverified evidence: {rej.failure_reason or 'Phrase does not match verbatim client text.'}"
                    ),
                    "available_evidence": None,
                    "clarification_question": q_by_slot.get(rej.span.slot_id, ""),
                }
            )

    # Include explicit working assumptions as unsupported/unconfirmed assumptions
    for w_idx, assumption_text in enumerate(working_assumptions, start=1):
        unsupported_items.append(
            {
                "id": f"unsup-wa-{w_idx}",
                "slot_id": "working_assumption",
                "requirement_name": "Working Assumption",
                "inferred_requirement": assumption_text,
                "reason_unsupported": (
                    "Logged as a working assumption without verified client confirmation; excluded from confirmed scope."
                ),
                "available_evidence": None,
                "clarification_question": "",
            }
        )

    return {
        "classification_counts": counts,
        "confirmed_requirements": confirmed_items,
        "unsupported_assumptions": unsupported_items,
        "unclear_statements": unclear_items,
        "conflicting_information": conflicting_items,
        "is_scope_ready_for_lock": (
            counts[EvidenceClassification.CONFLICTING.value] == 0
            and counts[EvidenceClassification.UNCLEAR.value] == 0
            and counts[EvidenceClassification.CONFIRMED.value] > 0
        ),
        "validation_rules": {
            "confirmed_only_in_scope": True,
            "assumptions_excluded_from_confirmed_scope": True,
            "conflicts_require_client_clarification": True,
            "prior_evidence_and_history_preserved": True,
        },
    }
