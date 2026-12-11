"""Pytest suite asserting invariants on the 25-sample Golden Dataset."""

from __future__ import annotations

from tests.evaluate_golden_dataset import run_evaluation


def test_golden_dataset_25_samples_invariants():
    metrics = run_evaluation()
    assert metrics["sample_count"] == 25

    fb = metrics["fallback_mode"]
    assert fb["total_slots_evaluated"] == 375
    assert fb["false_confirmations"] == 0
    assert fb["reply_false_confirmations"] == 0
    assert fb["unresolved_recall"] == 1.0
    assert fb["vague_term_recall"] == 1.0

    pipe = metrics["verified_two_pass_pipeline"]
    assert pipe["total_slots_evaluated"] == 375
    assert pipe["false_confirmations"] == 0
    assert pipe["slot_classification_accuracy"] == 1.0
    assert pipe["unresolved_recall"] == 1.0
    assert pipe["reply_resolution_accuracy"] == 1.0
    assert pipe["brief_confirmed_only_violations"] == 0
    assert pipe["adversarial_spans_rejected"] == "2/2"

    splits = metrics["split_summary"]
    assert splits["tune_60_pct"]["samples"] == 15
    assert splits["held_out_test_40_pct"]["samples"] == 10
    assert splits["tune_60_pct"]["fallback_false_confirmations"] == 0
    assert splits["held_out_test_40_pct"]["fallback_false_confirmations"] == 0
    assert splits["held_out_test_40_pct"]["pipeline_slot_accuracy"] == 1.0
