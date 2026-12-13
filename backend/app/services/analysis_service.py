"""Core analysis and reply resolution orchestration service."""

from __future__ import annotations

import copy
import inspect
import threading
import uuid
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.config import Settings
from app.core.classification_engine import classify_decision_slot
from app.core.decision_slots import load_decision_slots, slots_by_id
from app.core.evidence_verifier import verify_evidence_spans
from app.core.prioritization import build_priority_ranking, compute_priority_score
from app.core.vague_terms import detect_vague_terms, load_vague_term_rules
from app.domain.models import (
    AnalysisSession,
    ClarificationItem,
    DecisionSlotDefinition,
    EvaluatedDecisionSlot,
    EvidenceSpan,
    QuestionWorkflowStatus,
    RequirementStatus,
    SourceType,
    SpanVerificationResult,
    VagueTermMatch,
)
from app.services.ai_provider import (
    AIExtractionOutput,
    AIProvider,
    AIProviderError,
    AIReplyEvaluationOutput,
    AISlotProposal,
    ConservativeFallbackExtractor,
)
from app.services.clarification_service import generate_clarifications
from app.services.reply_evaluation_service import (
    ReplyEvaluationOutcome,
    evaluate_reply_against_question,
)
from app.services.scope_validation_service import (
    build_scope_validation_report,
    detect_conflicting_statements_in_text,
    detect_cross_statement_conflict,
    enrich_slot_validation,
)


class AnalysisService:
    """Coordinates AI extraction/fallback with deterministic verification and rules."""

    _MAX_CACHE_ENTRIES = 64

    def __init__(self, settings: Settings, ai_provider: Optional[AIProvider] = None) -> None:
        self._settings = settings
        self._ai_provider = ai_provider
        self._fallback = ConservativeFallbackExtractor()
        self._slot_defs = load_decision_slots(settings.decision_slots_config_path or None)
        self._slot_map = slots_by_id(self._slot_defs)
        self._vague_rules = load_vague_term_rules(settings.vague_terms_config_path or None)
        self._cache_lock = threading.Lock()
        self._analysis_cache: OrderedDict[Tuple[str, str, bool], Dict[str, Any]] = OrderedDict()

    @property
    def slot_definitions(self) -> List[DecisionSlotDefinition]:
        return list(self._slot_defs)

    def clear_cache(self) -> None:
        with self._cache_lock:
            self._analysis_cache.clear()

    def analyze_request(
        self,
        raw_request: str,
        title: Optional[str] = None,
        client_name: Optional[str] = None,
    ) -> AnalysisSession:
        now = datetime.now(timezone.utc).isoformat()
        session_id = f"an-{uuid.uuid4().hex[:12]}"
        clean_title = (title or "").strip() or "Website Scope Analysis"
        clean_client = (client_name or "").strip() or "Client Inquiry"

        ai_configured = bool(self._ai_provider and self._ai_provider.is_configured())
        provider_key = self._ai_provider.name if self._ai_provider else "none"
        cache_key = (raw_request, provider_key, ai_configured)

        with self._cache_lock:
            cached = self._analysis_cache.get(cache_key)
            if cached is not None:
                self._analysis_cache.move_to_end(cache_key)
                return AnalysisSession(
                    session_id=session_id,
                    title=clean_title,
                    client_name=clean_client,
                    original_request=raw_request,
                    created_at=now,
                    updated_at=now,
                    ai_provider_used=cached["ai_provider_used"],
                    ai_fallback_mode=cached["ai_fallback_mode"],
                    ai_status_message=cached["ai_status_message"],
                    slots=copy.deepcopy(cached["slots"]),
                    verified_spans=list(cached["verified_spans"]),
                    rejected_spans=list(cached["rejected_spans"]),
                    vague_terms=list(cached["vague_terms"]),
                    priority_ranking=list(cached["priority_ranking"]),
                    clarifications=copy.deepcopy(cached["clarifications"]),
                    scope_validation=copy.deepcopy(cached["scope_validation"]),
                )

        ai_fallback_mode = False
        ai_provider_used = "conservative-fallback"
        ai_status_message = "AI provider not configured; running deterministic fallback mode."
        had_transient_ai_error = False

        extraction: Optional[AIExtractionOutput] = None
        if ai_configured and self._ai_provider is not None:
            # Overlap deterministic vague-term and conflict scanning with the AI network call
            with ThreadPoolExecutor(max_workers=2) as pool:
                vague_future = pool.submit(
                    detect_vague_terms,
                    raw_request,
                    SourceType.ORIGINAL_REQUEST,
                    self._vague_rules,
                )
                conflict_future = pool.submit(
                    detect_conflicting_statements_in_text,
                    raw_request,
                    self._slot_map,
                    SourceType.ORIGINAL_REQUEST,
                )
                try:
                    extraction = self._ai_provider.extract_candidates(raw_request, self._slot_defs)
                    ai_provider_used = extraction.provider_name
                    ai_status_message = "AI extraction completed and verified deterministically."
                except AIProviderError as exc:
                    ai_fallback_mode = True
                    had_transient_ai_error = True
                    ai_provider_used = "conservative-fallback"
                    ai_status_message = f"Fallback mode active: {exc}"
                vague_matches = vague_future.result()
                detected_conflicts = conflict_future.result()
        else:
            ai_fallback_mode = True
            vague_matches = detect_vague_terms(
                raw_request, SourceType.ORIGINAL_REQUEST, self._vague_rules
            )
            detected_conflicts = detect_conflicting_statements_in_text(
                raw_request, self._slot_map, source_type=SourceType.ORIGINAL_REQUEST
            )

        if extraction is None:
            extraction = self._fallback.extract_candidates(raw_request, self._slot_defs)

        vague_by_slot: Dict[str, List[VagueTermMatch]] = {}
        for vt in vague_matches:
            vague_by_slot.setdefault(vt.slot_id, []).append(vt)

        source_texts = {SourceType.ORIGINAL_REQUEST: raw_request}
        evaluated_slots: List[EvaluatedDecisionSlot] = []
        all_verified_spans: List[EvidenceSpan] = []
        all_rejected_spans: List[SpanVerificationResult] = []

        for slot_def in self._slot_defs:
            proposal = extraction.proposals_by_slot.get(
                slot_def.slot_id, AISlotProposal(slot_id=slot_def.slot_id)
            )
            verified_spans, rejected_spans = verify_evidence_spans(
                spans=proposal.spans,
                source_texts=source_texts,
                valid_slots=self._slot_map,
                expected_slot_id=slot_def.slot_id,
            )
            all_verified_spans.extend(verified_spans)
            all_rejected_spans.extend(rejected_spans)

            slot_vague_terms = vague_by_slot.get(slot_def.slot_id, [])

            # If vague terms exist for this slot without already-captured verified spans,
            # attach verified spans from the exact vague phrase offsets so Evidence Breakdown displays them!
            for vt in slot_vague_terms:
                already_covered = any(
                    sp.start_offset <= vt.start_offset and sp.end_offset >= vt.end_offset
                    for sp in verified_spans
                )
                if not already_covered:
                    vt_span = EvidenceSpan(
                        span_id=f"vt-{slot_def.slot_id}-{vt.start_offset}",
                        text=vt.phrase,
                        start_offset=vt.start_offset,
                        end_offset=vt.end_offset,
                        slot_id=slot_def.slot_id,
                        source_type=SourceType.ORIGINAL_REQUEST,
                    )
                    vt_verified, _ = verify_evidence_spans(
                        [vt_span], source_texts, self._slot_map, slot_def.slot_id
                    )
                    verified_spans.extend(vt_verified)
                    all_verified_spans.extend(vt_verified)

            conflict_obj = detected_conflicts.get(slot_def.slot_id)
            if conflict_obj is not None:
                for c_span in (conflict_obj.span_a, conflict_obj.span_b):
                    if c_span is None:
                        continue
                    already_present = any(
                        sp.start_offset <= c_span.start_offset and sp.end_offset >= c_span.end_offset
                        for sp in verified_spans
                    )
                    if not already_present:
                        c_verified, _ = verify_evidence_spans(
                            [c_span], source_texts, self._slot_map, slot_def.slot_id
                        )
                        verified_spans.extend(c_verified)
                        all_verified_spans.extend(c_verified)

            effective_conflict = proposal.has_conflicting_evidence or (conflict_obj is not None)

            status, exact_evidence, reason, ambiguity = classify_decision_slot(
                slot=slot_def,
                verified_spans=verified_spans,
                rejected_spans=rejected_spans,
                candidates=proposal.candidates,
                vague_terms=slot_vague_terms,
                has_conflicting_evidence=effective_conflict,
            )

            priority = compute_priority_score(
                ambiguity=ambiguity,
                scope_impact=slot_def.default_scope_impact,
                relative_effort=slot_def.default_relative_effort,
            )

            clarification_q = (
                None if status == RequirementStatus.CONFIRMED else slot_def.clarification_question
            )

            raw_slot = EvaluatedDecisionSlot(
                slot_id=slot_def.slot_id,
                requirement_name=slot_def.requirement_name,
                category=slot_def.category,
                status=status,
                exact_evidence=exact_evidence,
                evidence_span_ids=[s.span_id for s in verified_spans],
                verified_spans=verified_spans,
                rejected_spans=rejected_spans,
                candidate_interpretations=proposal.candidates,
                vague_terms=slot_vague_terms,
                has_conflicting_evidence=effective_conflict,
                reason_for_classification=reason,
                ambiguity_score=ambiguity,
                scope_impact_score=slot_def.default_scope_impact,
                relative_effort_score=slot_def.default_relative_effort,
                priority_score=priority,
                clarification_question=clarification_q,
                why_it_matters=slot_def.why_it_matters,
                suggested_options=list(slot_def.suggested_options),
            )
            evaluated_slots.append(
                enrich_slot_validation(
                    raw_slot,
                    source_texts,
                    detected_conflict=conflict_obj,
                )
            )

        priority_ranking = build_priority_ranking(evaluated_slots)
        clarifications = generate_clarifications(evaluated_slots, self._slot_map)
        scope_validation = build_scope_validation_report(
            evaluated_slots, [], clarifications, all_rejected_spans
        )

        session = AnalysisSession(
            session_id=session_id,
            title=clean_title,
            client_name=clean_client,
            original_request=raw_request,
            created_at=now,
            updated_at=now,
            ai_provider_used=ai_provider_used,
            ai_fallback_mode=ai_fallback_mode,
            ai_status_message=ai_status_message,
            slots=evaluated_slots,
            verified_spans=all_verified_spans,
            rejected_spans=all_rejected_spans,
            vague_terms=vague_matches,
            priority_ranking=priority_ranking,
            clarifications=clarifications,
            scope_validation=scope_validation,
        )

        if not had_transient_ai_error:
            with self._cache_lock:
                self._analysis_cache[cache_key] = {
                    "ai_provider_used": ai_provider_used,
                    "ai_fallback_mode": ai_fallback_mode,
                    "ai_status_message": ai_status_message,
                    "slots": copy.deepcopy(evaluated_slots),
                    "verified_spans": list(all_verified_spans),
                    "rejected_spans": list(all_rejected_spans),
                    "vague_terms": list(vague_matches),
                    "priority_ranking": list(priority_ranking),
                    "clarifications": copy.deepcopy(clarifications),
                    "scope_validation": copy.deepcopy(scope_validation),
                }
                while len(self._analysis_cache) > self._MAX_CACHE_ENTRIES:
                    self._analysis_cache.popitem(last=False)

        return session

    def resolve_reply(
        self,
        session: AnalysisSession,
        slot_id: str,
        client_reply: str,
        working_assumption: Optional[str] = None,
        question_id: Optional[str] = None,
        clarification_question: Optional[str] = None,
        evaluation_mode: str = "legacy",
    ) -> tuple[AnalysisSession, List[EvidenceSpan], List[SpanVerificationResult]]:
        """Re-evaluate affected decision slot using verified reply spans only.

        Working assumptions are stored separately and NEVER confirm a requirement.
        """
        if slot_id not in self._slot_map:
            raise ValueError(f"Unknown decision slot '{slot_id}'.")

        slot_def = self._slot_map[slot_id]
        target_slot = next((s for s in session.slots if s.slot_id == slot_id), None)
        if target_slot is None:
            raise ValueError(f"Decision slot '{slot_id}' not found in session.")

        target_question = next(
            (
                q
                for q in session.clarifications
                if (question_id and q.question_id == question_id) or (not question_id and q.slot_id == slot_id)
            ),
            None,
        )
        effective_question_id = question_id or (target_question.question_id if target_question else f"q-{slot_id}")
        effective_question_text = (
            (clarification_question or "").strip()
            or (target_question.question if target_question else "")
            or target_slot.clarification_question
            or slot_def.clarification_question
        )

        now = datetime.now(timezone.utc).isoformat()
        updated_assumptions = list(session.working_assumptions)
        if working_assumption and working_assumption.strip():
            note = working_assumption.strip()
            if note not in updated_assumptions:
                updated_assumptions.append(note)

        asked_history: List[str] = []
        if target_question:
            for item in target_question.asked_questions or []:
                if item and item not in asked_history:
                    asked_history.append(item)
            if target_question.question and target_question.question not in asked_history:
                asked_history.append(target_question.question)
        if effective_question_text and effective_question_text not in asked_history:
            asked_history.append(effective_question_text)
        for rep in session.client_replies:
            qt = rep.get("question_text")
            if rep.get("slot_id") == slot_id and isinstance(qt, str) and qt and qt not in asked_history:
                asked_history.append(qt)

        prior_context_texts: List[str] = [
            sp.text
            for sp in target_slot.verified_spans
            if not any(vt.phrase.lower() == sp.text.lower() for vt in target_slot.vague_terms)
        ]
        for rep in session.client_replies:
            if (
                rep.get("slot_id") == slot_id
                and rep.get("evaluation_outcome") not in ("unanswered",)
                and "contradictory" not in (rep.get("detected_issues") or [])
                and "vague" not in (rep.get("detected_issues") or [])
                and isinstance(rep.get("client_reply"), str)
                and rep["client_reply"].strip()
            ):
                prior_context_texts.append(rep["client_reply"].strip())

        # If only a working assumption was provided with an empty reply, do NOT modify slot status!
        if not client_reply.strip():
            eval_details = evaluate_reply_against_question(
                question_id=effective_question_id,
                question_text=effective_question_text,
                slot=slot_def,
                client_reply="",
                original_request=session.original_request,
                existing_spans=target_slot.verified_spans,
                reply_verified=[],
                reply_vague_terms=[],
                conflicts_with_original=False,
                resulting_slot_status=target_slot.status,
                ai_fallback_mode=session.ai_fallback_mode,
                prior_context_texts=prior_context_texts,
                asked_questions=asked_history,
            )
            eval_dict = eval_details.to_dict()
            scope_validation = build_scope_validation_report(
                list(session.slots),
                updated_assumptions,
                list(session.clarifications),
                list(session.rejected_spans),
            )
            updated_session = AnalysisSession(
                session_id=session.session_id,
                title=session.title,
                client_name=session.client_name,
                original_request=session.original_request,
                created_at=session.created_at,
                updated_at=now,
                ai_provider_used=session.ai_provider_used,
                ai_fallback_mode=session.ai_fallback_mode,
                ai_status_message=session.ai_status_message,
                slots=list(session.slots),
                verified_spans=list(session.verified_spans),
                rejected_spans=list(session.rejected_spans),
                vague_terms=list(session.vague_terms),
                priority_ranking=list(session.priority_ranking),
                clarifications=list(session.clarifications),
                working_assumptions=updated_assumptions,
                client_replies=list(session.client_replies),
                latest_reply_evaluation=eval_dict,
                scope_validation=scope_validation,
            )
            return updated_session, [], []

        ai_fallback_mode = session.ai_fallback_mode
        ai_provider_used = session.ai_provider_used
        ai_status_message = session.ai_status_message

        reply_eval: Optional[AIReplyEvaluationOutput] = None
        if self._ai_provider and self._ai_provider.is_configured():
            try:
                if evaluation_mode == "interactive" and hasattr(
                    self._ai_provider, "evaluate_clarification_reply"
                ):
                    eval_fn = self._ai_provider.evaluate_clarification_reply  # type: ignore[attr-defined]
                    eval_kwargs: Dict[str, object] = {
                        "original_request": session.original_request,
                        "clarification_question": effective_question_text,
                        "client_reply": client_reply,
                        "slot": slot_def,
                        "existing_spans": target_slot.verified_spans,
                    }
                    if "asked_questions" in inspect.signature(eval_fn).parameters:
                        eval_kwargs["asked_questions"] = asked_history
                    reply_eval = eval_fn(**eval_kwargs)
                else:
                    reply_eval = self._ai_provider.evaluate_reply(
                        original_request=session.original_request,
                        client_reply=client_reply,
                        slot=slot_def,
                        existing_spans=target_slot.verified_spans,
                    )
                ai_provider_used = reply_eval.provider_name
                ai_fallback_mode = False
                ai_status_message = "Reply evaluated with Gemini and verified deterministically."
            except AIProviderError as exc:
                ai_fallback_mode = True
                ai_provider_used = "conservative-fallback"
                ai_status_message = f"Fallback mode active during reply resolution: {exc}"
        else:
            ai_fallback_mode = True

        if reply_eval is None:
            reply_eval = self._fallback.evaluate_reply(
                original_request=session.original_request,
                client_reply=client_reply,
                slot=slot_def,
                existing_spans=target_slot.verified_spans,
            )

        reply_source_texts = {SourceType.CLIENT_REPLY: client_reply}
        reply_verified, reply_rejected = verify_evidence_spans(
            spans=reply_eval.spans,
            source_texts=reply_source_texts,
            valid_slots=self._slot_map,
            expected_slot_id=slot_id,
        )

        reply_vague_all = detect_vague_terms(client_reply, SourceType.CLIENT_REPLY, self._vague_rules)
        reply_vague_for_slot = [vt for vt in reply_vague_all if vt.slot_id == slot_id]

        # Ensure any vague term in the reply is also recorded as a verified span so it shows in evidence
        for vt in reply_vague_for_slot:
            covered = any(
                sp.start_offset <= vt.start_offset and sp.end_offset >= vt.end_offset
                for sp in reply_verified
            )
            if not covered:
                vt_span = EvidenceSpan(
                    span_id=f"vt-rep-{slot_id}-{vt.start_offset}",
                    text=vt.phrase,
                    start_offset=vt.start_offset,
                    end_offset=vt.end_offset,
                    slot_id=slot_id,
                    source_type=SourceType.CLIENT_REPLY,
                )
                vt_ok, _ = verify_evidence_spans(
                    [vt_span], reply_source_texts, self._slot_map, slot_id
                )
                reply_verified.extend(vt_ok)

        cross_conflict = detect_cross_statement_conflict(
            slot=slot_def,
            original_request=session.original_request,
            existing_spans=target_slot.verified_spans,
            client_reply=client_reply,
            previously_conflicting=target_slot.has_conflicting_evidence,
        )
        if cross_conflict and cross_conflict.span_b is not None:
            c_ok, _ = verify_evidence_spans(
                [cross_conflict.span_b], reply_source_texts, self._slot_map, slot_id
            )
            for sp in c_ok:
                if not any(
                    r.start_offset <= sp.start_offset and r.end_offset >= sp.end_offset
                    for r in reply_verified
                ):
                    reply_verified.append(sp)

        effective_reply_conflict = reply_eval.conflicts_with_original or (cross_conflict is not None)

        # Combine verified spans: if reply adds valid concrete evidence and no conflict,
        # resolve prior vague-only or prior conflict blockers if the reply itself has no vague blockers!
        if effective_reply_conflict:
            combined_spans = list(target_slot.verified_spans) + reply_verified
            combined_vague = list(target_slot.vague_terms) + reply_vague_for_slot
            combined_candidates = reply_eval.candidates
            has_conflict = True
        elif reply_verified and not reply_vague_for_slot:
            # New non-vague reply evidence supersedes earlier vague-only or conflict blockers for this slot
            if target_slot.has_conflicting_evidence:
                combined_spans = list(reply_verified)
            else:
                non_vague_orig_spans = [
                    sp
                    for sp in target_slot.verified_spans
                    if not any(vt.phrase.lower() == sp.text.lower() for vt in target_slot.vague_terms)
                ]
                combined_spans = non_vague_orig_spans + reply_verified
            combined_vague = []
            combined_candidates = reply_eval.candidates
            has_conflict = False
        else:
            combined_spans = list(target_slot.verified_spans) + reply_verified
            combined_vague = list(target_slot.vague_terms) + reply_vague_for_slot
            combined_candidates = list(target_slot.candidate_interpretations) + reply_eval.candidates
            has_conflict = target_slot.has_conflicting_evidence or effective_reply_conflict

        status, exact_evidence, reason, ambiguity = classify_decision_slot(
            slot=slot_def,
            verified_spans=combined_spans,
            rejected_spans=list(target_slot.rejected_spans) + reply_rejected,
            candidates=combined_candidates,
            vague_terms=combined_vague,
            has_conflicting_evidence=has_conflict,
        )

        effective_contradiction_reason = reply_eval.ai_contradiction_reason or (
            cross_conflict.explanation if cross_conflict else None
        )

        eval_details = evaluate_reply_against_question(
            question_id=effective_question_id,
            question_text=effective_question_text,
            slot=slot_def,
            client_reply=client_reply,
            original_request=session.original_request,
            existing_spans=target_slot.verified_spans,
            reply_verified=reply_verified,
            reply_vague_terms=reply_vague_for_slot,
            conflicts_with_original=has_conflict,
            resulting_slot_status=status,
            ai_fallback_mode=ai_fallback_mode,
            ai_addresses_question=reply_eval.ai_addresses_question,
            ai_is_complete=reply_eval.ai_is_complete,
            ai_addressed_aspects=reply_eval.ai_addressed_aspects,
            ai_missing_aspects=reply_eval.ai_missing_aspects,
            ai_contradiction_reason=effective_contradiction_reason,
            prior_context_texts=prior_context_texts,
            asked_questions=asked_history,
            ai_follow_up_question=getattr(reply_eval, "ai_follow_up_question", None),
        )

        if evaluation_mode == "interactive" and not eval_details.scope_updated:
            if eval_details.evaluation_outcome == ReplyEvaluationOutcome.UNANSWERED:
                status = target_slot.status if target_slot.status != RequirementStatus.CONFIRMED else RequirementStatus.UNCLEAR
                exact_evidence = target_slot.exact_evidence
                ambiguity = target_slot.ambiguity_score
                reason = eval_details.summary
            elif status == RequirementStatus.CONFIRMED:
                status = RequirementStatus.UNCLEAR
                ambiguity = max(ambiguity, 2)
                reason = f"{reason} Blocked from Confirmed scope: {eval_details.summary}"

        priority = compute_priority_score(
            ambiguity=ambiguity,
            scope_impact=target_slot.scope_impact_score,
            relative_effort=target_slot.relative_effort_score,
        )

        next_slot_question = (
            None
            if status == RequirementStatus.CONFIRMED
            else (
                eval_details.follow_up_question
                if (evaluation_mode == "interactive" and not eval_details.scope_updated and eval_details.follow_up_question)
                else slot_def.clarification_question
            )
        )

        raw_updated_slot = EvaluatedDecisionSlot(
            slot_id=target_slot.slot_id,
            requirement_name=target_slot.requirement_name,
            category=target_slot.category,
            status=status,
            exact_evidence=exact_evidence,
            evidence_span_ids=[s.span_id for s in combined_spans],
            verified_spans=combined_spans,
            rejected_spans=list(target_slot.rejected_spans) + reply_rejected,
            candidate_interpretations=combined_candidates,
            vague_terms=combined_vague,
            has_conflicting_evidence=has_conflict,
            reason_for_classification=reason,
            ambiguity_score=ambiguity,
            scope_impact_score=target_slot.scope_impact_score,
            relative_effort_score=target_slot.relative_effort_score,
            priority_score=priority,
            clarification_question=next_slot_question,
            why_it_matters=target_slot.why_it_matters,
            suggested_options=list(target_slot.suggested_options),
        )
        updated_slot = enrich_slot_validation(
            raw_updated_slot,
            {
                SourceType.ORIGINAL_REQUEST: session.original_request,
                SourceType.CLIENT_REPLY: client_reply,
            },
            detected_conflict=cross_conflict,
        )

        updated_slots = [
            updated_slot if s.slot_id == slot_id else s for s in session.slots
        ]

        # In interactive evaluation mode, update status and adaptive follow-up question based on actual evaluation outcome.
        # In legacy mode, preserve existing behavior where any non-empty reply sets ANSWERED.
        updated_clarifications_input: List[ClarificationItem] = []
        for q in session.clarifications:
            matches_question = (
                (question_id and q.question_id == question_id)
                or (not question_id and q.slot_id == slot_id)
            )
            if matches_question:
                next_workflow_status = (
                    eval_details.recommended_workflow_status
                    if evaluation_mode == "interactive"
                    else QuestionWorkflowStatus.ANSWERED
                )
                next_q_text = (
                    eval_details.follow_up_question
                    if (
                        evaluation_mode == "interactive"
                        and not eval_details.scope_updated
                        and eval_details.follow_up_question
                    )
                    else q.question
                )
                next_asked = list(dict.fromkeys([*asked_history, next_q_text]))
                updated_clarifications_input.append(
                    ClarificationItem(
                        question_id=q.question_id,
                        slot_id=q.slot_id,
                        requirement_name=q.requirement_name,
                        question=next_q_text,
                        why_it_matters=q.why_it_matters,
                        suggested_options=list(q.suggested_options),
                        workflow_status=next_workflow_status,
                        priority_score=priority,
                        evaluation_outcome=eval_details.evaluation_outcome.value,
                        evaluation_issues=[i.value for i in eval_details.detected_issues],
                        evaluation_summary=eval_details.summary,
                        last_evaluated_at=eval_details.evaluated_at,
                        asked_questions=next_asked,
                        next_action=eval_details.next_action,
                    )
                )
            else:
                updated_clarifications_input.append(q)

        new_priority_ranking = build_priority_ranking(updated_slots)
        new_clarifications = generate_clarifications(
            updated_slots, self._slot_map, updated_clarifications_input
        )

        eval_dict = eval_details.to_dict()
        updated_replies = list(session.client_replies) + [
            {
                "id": f"rep-{uuid.uuid4().hex[:10]}",
                "slot_id": slot_id,
                "requirement_name": target_slot.requirement_name,
                "question_id": effective_question_id,
                "question_text": effective_question_text,
                "client_reply": client_reply,
                "previous_status": target_slot.status.value,
                "new_status": status.value,
                "verified_reply_spans": [s.text for s in reply_verified],
                "evaluation_outcome": eval_details.evaluation_outcome.value,
                "detected_issues": [i.value for i in eval_details.detected_issues],
                "issue_details": list(eval_details.issue_details),
                "addressed_aspects": list(eval_details.addressed_aspects),
                "missing_aspects": list(eval_details.missing_aspects),
                "clarification_status_after": eval_details.clarification_status_label
                if evaluation_mode == "interactive"
                else QuestionWorkflowStatus.ANSWERED.value,
                "scope_updated": eval_details.scope_updated,
                "summary": eval_details.summary,
                "follow_up_question": eval_details.follow_up_question,
                "next_action": eval_details.next_action,
                "timestamp": now,
            }
        ]

        all_rejected = list(session.rejected_spans) + reply_rejected
        scope_validation = build_scope_validation_report(
            updated_slots, updated_assumptions, new_clarifications, all_rejected
        )

        updated_session = AnalysisSession(
            session_id=session.session_id,
            title=session.title,
            client_name=session.client_name,
            original_request=session.original_request,
            created_at=session.created_at,
            updated_at=now,
            ai_provider_used=ai_provider_used,
            ai_fallback_mode=ai_fallback_mode,
            ai_status_message=ai_status_message,
            slots=updated_slots,
            verified_spans=list(session.verified_spans) + reply_verified,
            rejected_spans=all_rejected,
            vague_terms=list(session.vague_terms) + reply_vague_for_slot,
            priority_ranking=new_priority_ranking,
            clarifications=new_clarifications,
            working_assumptions=updated_assumptions,
            client_replies=updated_replies,
            latest_reply_evaluation=eval_dict,
            scope_validation=scope_validation,
        )
        return updated_session, reply_verified, reply_rejected
