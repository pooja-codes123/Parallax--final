"""Golden Dataset Evaluation Runner for PARALLAX.

Evaluates two real operating modes on the 25-sample dataset:
1. Conservative Fallback Mode (active when GEMINI_API_KEY is unconfigured or AI fails)
2. Deterministic Two-Pass Verification Pipeline (annotated ground-truth + adversarial spans)

Prints factual, reproducible metrics without inventing scores.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict, List

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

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

DATASET_PATH = Path(__file__).resolve().parent / "golden_dataset.json"


class _SampleReferenceAIProvider(AIProvider):
    """Feeds annotated Pass 1/Pass 2 candidates + adversarial spans into AnalysisService."""

    def __init__(self, sample: Dict[str, Any]) -> None:
        self._sample = sample

    @property
    def name(self) -> str:
        return "golden-reference-verifier"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request: str, slots) -> AIExtractionOutput:
        proposals: Dict[str, AISlotProposal] = {}
        annotated: Dict[str, Dict[str, Any]] = self._sample.get("annotated_slots", {})

        for slot_id, spec in annotated.items():
            phrase = spec["span"]
            idx = raw_request.find(phrase)
            if idx == -1:
                raise ValueError(f"Dataset error in {self._sample['id']}: span {phrase!r} not in raw_request")
            sp = EvidenceSpan(
                span_id=f"sp-{slot_id}",
                text=phrase,
                start_offset=idx,
                end_offset=idx + len(phrase),
                slot_id=slot_id,
                source_type=SourceType.ORIGINAL_REQUEST,
            )

            cands: List[CandidateInterpretation] = []
            if "multi_candidates" in spec:
                for m_idx, interp in enumerate(spec["multi_candidates"], start=1):
                    cands.append(
                        CandidateInterpretation(
                            candidate_id=f"c-{slot_id}-{m_idx}",
                            slot_id=slot_id,
                            interpretation=interp,
                            pass1_entailed=True,
                            pass2_entailed=True,
                            supporting_span_ids=[sp.span_id],
                            is_assumption=False,
                        )
                    )
            else:
                cands.append(
                    CandidateInterpretation(
                        candidate_id=f"c-{slot_id}",
                        slot_id=slot_id,
                        interpretation=spec["interpretation"],
                        pass1_entailed=bool(spec.get("pass1", False)),
                        pass2_entailed=bool(spec.get("pass2", False)),
                        supporting_span_ids=[sp.span_id],
                        is_assumption=False,
                    )
                )

            proposals[slot_id] = AISlotProposal(
                slot_id=slot_id,
                spans=[sp],
                candidates=cands,
                has_conflicting_evidence=bool(spec.get("conflicts", False)),
            )

        # Inject adversarial fabricated/paraphrased spans to verify EvidenceVerifier rejects 100%
        for a_idx, adv in enumerate(self._sample.get("adversarial_spans", []), start=1):
            sid = adv["slot_id"]
            prop = proposals.setdefault(sid, AISlotProposal(slot_id=sid))
            prop.spans.append(
                EvidenceSpan(
                    span_id=f"adv-{a_idx}",
                    text=adv["text"],
                    start_offset=0,
                    end_offset=len(adv["text"]),
                    slot_id=sid,
                    source_type=SourceType.ORIGINAL_REQUEST,
                )
            )
            prop.candidates.append(
                CandidateInterpretation(
                    candidate_id=f"adv-c-{a_idx}",
                    slot_id=sid,
                    interpretation="Adversarial unverified claim",
                    pass1_entailed=True,
                    pass2_entailed=True,
                    supporting_span_ids=[f"adv-{a_idx}"],
                    is_assumption=False,
                )
            )

        # Inject assumption-flagged candidate to verify ClassificationEngine blocks assumptions
        for as_idx, adv_assump in enumerate(self._sample.get("adversarial_assumptions", []), start=1):
            sid = adv_assump["slot_id"]
            phrase = adv_assump["span"]
            idx = raw_request.find(phrase)
            sp = EvidenceSpan(
                span_id=f"assump-sp-{as_idx}",
                text=phrase,
                start_offset=idx,
                end_offset=idx + len(phrase),
                slot_id=sid,
                source_type=SourceType.ORIGINAL_REQUEST,
            )
            prop = proposals.setdefault(sid, AISlotProposal(slot_id=sid))
            prop.spans.append(sp)
            prop.candidates.append(
                CandidateInterpretation(
                    candidate_id=f"assump-c-{as_idx}",
                    slot_id=sid,
                    interpretation=adv_assump["interpretation"],
                    pass1_entailed=True,
                    pass2_entailed=True,
                    supporting_span_ids=[sp.span_id],
                    is_assumption=True,
                )
            )

        return AIExtractionOutput(provider_name=self.name, proposals_by_slot=proposals)

    def evaluate_reply(self, original_request: str, client_reply: str, slot, existing_spans):
        del original_request, existing_spans
        rc = self._sample.get("reply_case", {})
        if rc.get("slot_id") != slot.slot_id:
            return AIReplyEvaluationOutput(provider_name=self.name, slot_id=slot.slot_id)
        phrase = rc.get("reply_span", "")
        if not phrase:
            return AIReplyEvaluationOutput(provider_name=self.name, slot_id=slot.slot_id)
        idx = client_reply.find(phrase)
        if idx == -1:
            raise ValueError(f"Dataset error in {self._sample['id']}: reply_span {phrase!r} not in client_reply")
        sp = EvidenceSpan(
            span_id="rep-sp",
            text=phrase,
            start_offset=idx,
            end_offset=idx + len(phrase),
            slot_id=slot.slot_id,
            source_type=SourceType.CLIENT_REPLY,
        )
        return AIReplyEvaluationOutput(
            provider_name=self.name,
            slot_id=slot.slot_id,
            spans=[sp],
            candidates=[
                CandidateInterpretation(
                    candidate_id="rep-cand",
                    slot_id=slot.slot_id,
                    interpretation=rc.get("reply_interpretation", phrase),
                    pass1_entailed=bool(rc.get("pass1", False)),
                    pass2_entailed=bool(rc.get("pass2", False)),
                    supporting_span_ids=[sp.span_id],
                    is_assumption=False,
                )
            ],
            conflicts_with_original=bool(rc.get("conflicts", False)),
        )


def run_evaluation(dataset_path: Path = DATASET_PATH) -> Dict[str, Any]:
    payload = json.loads(dataset_path.read_text(encoding="utf-8"))
    samples: List[Dict[str, Any]] = payload["samples"]

    # Track Conservative Fallback Mode metrics
    fallback_service = AnalysisService(settings=Settings(gemini_api_key=""))
    fb_total_slots = 0
    fb_false_confirmations = 0
    fb_vague_expected = 0
    fb_vague_detected = 0
    fb_spans_total = 0
    fb_spans_exact_match = 0
    fb_reply_false_confirmations = 0
    fb_unresolved_expected = 0
    fb_unresolved_recalled = 0

    # Track Deterministic Two-Pass Verification Pipeline metrics
    pipe_total_slots = 0
    pipe_exact_matches = 0
    pipe_false_confirmations = 0
    pipe_unresolved_expected = 0
    pipe_unresolved_recalled = 0
    pipe_adversarial_injected = 0
    pipe_adversarial_rejected = 0
    pipe_spans_total = 0
    pipe_spans_exact_match = 0
    pipe_reply_total = 0
    pipe_reply_correct = 0
    pipe_brief_violations = 0

    # Track deterministic 60% tuning / 40% held-out test split metrics (Page 25)
    tune_count = int(round(len(samples) * 0.6))  # 15 of 25
    split_stats = {
        "tune_60_pct": {"samples": 0, "slots": 0, "fallback_false_confirmations": 0, "pipeline_exact_matches": 0, "pipeline_false_confirmations": 0},
        "held_out_test_40_pct": {"samples": 0, "slots": 0, "fallback_false_confirmations": 0, "pipeline_exact_matches": 0, "pipeline_false_confirmations": 0},
    }

    for idx_sample, sample in enumerate(samples):
        split_key = sample.get("split") or ("tune_60_pct" if idx_sample < tune_count else "held_out_test_40_pct")
        if split_key not in split_stats:
            split_key = "held_out_test_40_pct"
        split_stats[split_key]["samples"] += 1

        raw = sample["raw_request"]
        annotated = sample.get("annotated_slots", {})
        expected_vague = [v.lower() for v in sample.get("expected_vague_phrases", [])]

        # 1. Conservative Fallback Evaluation
        fb_session = fallback_service.analyze_request(raw, title=sample["title"])
        for slot in fb_session.slots:
            fb_total_slots += 1
            split_stats[split_key]["slots"] += 1
            if slot.status == RequirementStatus.CONFIRMED:
                fb_false_confirmations += 1
                split_stats[split_key]["fallback_false_confirmations"] += 1
            expected_status = annotated.get(slot.slot_id, {}).get("expected_status", "Missing")
            if expected_status in ("Unclear", "Missing"):
                fb_unresolved_expected += 1
                if slot.status in (RequirementStatus.UNCLEAR, RequirementStatus.MISSING):
                    fb_unresolved_recalled += 1

        detected_phrases = {vt.phrase.lower() for vt in fb_session.vague_terms}
        for vp in expected_vague:
            fb_vague_expected += 1
            if vp in detected_phrases:
                fb_vague_detected += 1

        for sp in fb_session.verified_spans:
            fb_spans_total += 1
            if raw[sp.start_offset : sp.end_offset] == sp.text:
                fb_spans_exact_match += 1

        rc = sample.get("reply_case", {})
        if rc:
            fb_updated, _, _ = fallback_service.resolve_reply(
                fb_session,
                rc["slot_id"],
                rc.get("client_reply", ""),
                working_assumption=rc.get("working_assumption"),
            )
            fb_slot_after = next(s for s in fb_updated.slots if s.slot_id == rc["slot_id"])
            if fb_slot_after.status == RequirementStatus.CONFIRMED:
                fb_reply_false_confirmations += 1

        # 2. Deterministic Two-Pass Verification Pipeline Evaluation
        ref_service = AnalysisService(
            settings=Settings(gemini_api_key="golden-ref"),
            ai_provider=_SampleReferenceAIProvider(sample),
        )
        pipe_session = ref_service.analyze_request(raw, title=sample["title"])

        pipe_adversarial_injected += len(sample.get("adversarial_spans", []))
        pipe_adversarial_rejected += len(pipe_session.rejected_spans)

        for sp in pipe_session.verified_spans:
            pipe_spans_total += 1
            if raw[sp.start_offset : sp.end_offset] == sp.text:
                pipe_spans_exact_match += 1

        for slot in pipe_session.slots:
            pipe_total_slots += 1
            if slot.slot_id in annotated:
                expected_str = annotated[slot.slot_id]["expected_status"]
            elif any(a["slot_id"] == slot.slot_id for a in sample.get("adversarial_assumptions", [])):
                expected_str = "Unclear"
            else:
                expected_str = "Missing"

            if slot.status.value == expected_str:
                pipe_exact_matches += 1
                split_stats[split_key]["pipeline_exact_matches"] += 1
            if slot.status == RequirementStatus.CONFIRMED and expected_str != "Confirmed":
                pipe_false_confirmations += 1
                split_stats[split_key]["pipeline_false_confirmations"] += 1
            if expected_str in ("Unclear", "Missing"):
                pipe_unresolved_expected += 1
                if slot.status in (RequirementStatus.UNCLEAR, RequirementStatus.MISSING):
                    pipe_unresolved_recalled += 1

        if rc:
            pipe_reply_total += 1
            updated_pipe, _, _ = ref_service.resolve_reply(
                pipe_session,
                rc["slot_id"],
                rc.get("client_reply", ""),
                working_assumption=rc.get("working_assumption"),
            )
            after_slot = next(s for s in updated_pipe.slots if s.slot_id == rc["slot_id"])
            if after_slot.status.value == rc["expected_status"]:
                pipe_reply_correct += 1
            brief = generate_project_brief(updated_pipe)
            if any(s.status != RequirementStatus.CONFIRMED for s in brief.confirmed_requirements):
                pipe_brief_violations += 1
            if rc.get("working_assumption") and rc["working_assumption"] in brief.confirmed_scope:
                pipe_brief_violations += 1

    return {
        "sample_count": len(samples),
        "split_summary": {
            key: {
                **vals,
                "pipeline_slot_accuracy": (
                    vals["pipeline_exact_matches"] / vals["slots"] if vals["slots"] else 0.0
                ),
            }
            for key, vals in split_stats.items()
        },
        "fallback_mode": {
            "total_slots_evaluated": fb_total_slots,
            "false_confirmations": fb_false_confirmations,
            "false_confirmation_rate": fb_false_confirmations / fb_total_slots if fb_total_slots else 0.0,
            "unresolved_recall": fb_unresolved_recalled / fb_unresolved_expected if fb_unresolved_expected else 1.0,
            "vague_terms_detected": f"{fb_vague_detected}/{fb_vague_expected}",
            "vague_term_recall": fb_vague_detected / fb_vague_expected if fb_vague_expected else 1.0,
            "verbatim_span_grounding": f"{fb_spans_exact_match}/{fb_spans_total}",
            "reply_false_confirmations": fb_reply_false_confirmations,
        },
        "verified_two_pass_pipeline": {
            "total_slots_evaluated": pipe_total_slots,
            "slot_classification_accuracy": pipe_exact_matches / pipe_total_slots if pipe_total_slots else 0.0,
            "exact_slot_matches": f"{pipe_exact_matches}/{pipe_total_slots}",
            "false_confirmations": pipe_false_confirmations,
            "unresolved_recall": pipe_unresolved_recalled / pipe_unresolved_expected if pipe_unresolved_expected else 1.0,
            "verbatim_span_grounding": f"{pipe_spans_exact_match}/{pipe_spans_total}",
            "adversarial_spans_rejected": f"{pipe_adversarial_rejected}/{pipe_adversarial_injected}",
            "reply_resolution_accuracy": pipe_reply_correct / pipe_reply_total if pipe_reply_total else 0.0,
            "reply_matches": f"{pipe_reply_correct}/{pipe_reply_total}",
            "brief_confirmed_only_violations": pipe_brief_violations,
        },
    }


if __name__ == "__main__":
    results = run_evaluation()
    print(json.dumps(results, indent=2))
