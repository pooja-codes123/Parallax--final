"""Zero-dependency Python 3.11 unittest suite verifying all PARALLAX backend rules.

Executes directly with `python3 -m unittest backend/tests/run_stdlib_tests.py`
even when FastAPI/Pydantic/pytest are not installed in the host container.
"""

from __future__ import annotations

import io
import json
import random
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import Settings
from app.core.classification_engine import classify_decision_slot
from app.core.decision_slots import load_decision_slots, slots_by_id
from app.core.evidence_verifier import verify_evidence_span, verify_evidence_spans
from app.core.prioritization import build_priority_ranking, compute_priority_score
from app.core.vague_terms import detect_vague_terms
from app.domain.models import (
    CandidateInterpretation,
    DeliverableItem,
    EvidenceSpan,
    QuestionWorkflowStatus,
    RequirementStatus,
    SourceType,
)
from app.services.ai_provider import (
    AIExtractionOutput,
    AIInvalidResponseError,
    AIProvider,
    AIReplyEvaluationOutput,
    AISlotProposal,
    AITimeoutError,
    AIUnavailableError,
)
from app.services.analysis_service import AnalysisService
from app.services.brief_service import generate_project_brief
from app.services.clarification_service import update_question_workflow_status
from app.services.gemini_provider import GeminiProvider
from app.services.serializer import (
    hydrate_session_from_payload,
    serialize_analyze_response,
    serialize_brief_response,
    session_to_frontend_analysis,
)


class _FailingAIProvider(AIProvider):
    def __init__(self, exc: Exception) -> None:
        self._exc = exc

    @property
    def name(self) -> str:
        return "mock-failing-ai"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request, slots):
        raise self._exc

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        raise self._exc


class _ConfirmedMockAIProvider(AIProvider):
    @property
    def name(self) -> str:
        return "mock-gemini"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request, slots):
        proposals = {}
        if "website" in raw_request.lower():
            idx = raw_request.lower().index("website")
            sp = EvidenceSpan("sp-web", raw_request[idx : idx + 7], idx, idx + 7, "website_purpose", SourceType.ORIGINAL_REQUEST)
            proposals["website_purpose"] = AISlotProposal(
                slot_id="website_purpose",
                spans=[sp],
                candidates=[CandidateInterpretation("c-web", "website_purpose", "Website requested", True, True, ["sp-web"])],
            )
        if "mobile-friendly" in raw_request.lower():
            idx = raw_request.lower().index("mobile-friendly")
            sp = EvidenceSpan("sp-mob", raw_request[idx : idx + 15], idx, idx + 15, "mobile_responsiveness", SourceType.ORIGINAL_REQUEST)
            proposals["mobile_responsiveness"] = AISlotProposal(
                slot_id="mobile_responsiveness",
                spans=[sp],
                candidates=[CandidateInterpretation("c-mob", "mobile_responsiveness", "Mobile responsive", True, True, ["sp-mob"])],
            )
        if "5 pages" in raw_request.lower():
            idx = raw_request.lower().index("5 pages")
            sp = EvidenceSpan("sp-pg", raw_request[idx : idx + 7], idx, idx + 7, "page_count", SourceType.ORIGINAL_REQUEST)
            proposals["page_count"] = AISlotProposal(
                slot_id="page_count",
                spans=[sp],
                candidates=[CandidateInterpretation("c-pg", "page_count", "5 pages", True, True, ["sp-pg"])],
            )
        return AIExtractionOutput(provider_name=self.name, proposals_by_slot=proposals)

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        if slot.slot_id == "page_count" and "5 pages" in client_reply.lower():
            idx = client_reply.lower().index("5 pages")
            sp = EvidenceSpan("rep-pg", client_reply[idx : idx + 7], idx, idx + 7, "page_count", SourceType.CLIENT_REPLY)
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="page_count",
                spans=[sp],
                candidates=[CandidateInterpretation("rc-pg", "page_count", "5 pages", True, True, ["rep-pg"])],
            )
        if slot.slot_id == "page_count" and "12 pages" in client_reply.lower():
            idx = client_reply.lower().index("12 pages")
            sp = EvidenceSpan("rep-pg2", client_reply[idx : idx + 8], idx, idx + 8, "page_count", SourceType.CLIENT_REPLY)
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="page_count",
                spans=[sp],
                candidates=[CandidateInterpretation("rc-pg2", "page_count", "12 pages", True, True, ["rep-pg2"])],
                conflicts_with_original=True,
            )
        if slot.slot_id == "content_responsibility" and "internal team" in client_reply.lower():
            idx = client_reply.lower().index("our internal team") if "our internal team" in client_reply.lower() else 0
            phrase = client_reply[idx : idx + 38]
            sp = EvidenceSpan("rep-cr", phrase, idx, idx + len(phrase), "content_responsibility", SourceType.CLIENT_REPLY)
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="content_responsibility",
                spans=[sp],
                candidates=[CandidateInterpretation("rc-cr", "content_responsibility", "Client internal team handles copy", True, True, ["rep-cr"])],
            )
        return AIReplyEvaluationOutput(provider_name=self.name, slot_id=slot.slot_id)


class TestClassificationRules(unittest.TestCase):
    def setUp(self):
        self.slots = slots_by_id(load_decision_slots())

    def test_explicit_entailed_confirmed(self):
        text = "Build a modern, mobile-friendly website quickly."
        idx = text.index("website")
        span = EvidenceSpan("s1", "website", idx, idx + 7, "website_purpose", SourceType.ORIGINAL_REQUEST)
        cand = CandidateInterpretation("c1", "website_purpose", "Website requested", True, True, ["s1"])
        status, ev, _, amb = classify_decision_slot(self.slots["website_purpose"], [span], [], [cand], [])
        self.assertEqual(status, RequirementStatus.CONFIRMED)
        self.assertEqual(ev, '"website"')
        self.assertEqual(amb, 1)

    def test_vague_wording_blocks_confirmation(self):
        text = "Build a modern website quickly."
        idx = text.index("modern")
        span = EvidenceSpan("s1", "modern", idx, idx + 6, "design_style", SourceType.ORIGINAL_REQUEST)
        vague = [v for v in detect_vague_terms(text, SourceType.ORIGINAL_REQUEST) if v.slot_id == "design_style"]
        cand = CandidateInterpretation("c1", "design_style", "Minimalist", True, True, ["s1"])
        status, ev, reason, _ = classify_decision_slot(self.slots["design_style"], [span], [], [cand], vague)
        self.assertEqual(status, RequirementStatus.UNCLEAR)
        self.assertEqual(ev, '"modern"')
        self.assertIn("vague", reason.lower())

    def test_no_evidence_is_missing(self):
        status, ev, _, amb = classify_decision_slot(self.slots["page_count"], [], [], [], [])
        self.assertEqual(status, RequirementStatus.MISSING)
        self.assertEqual(ev, "No evidence")
        self.assertEqual(amb, 3)

    def test_multiple_interpretations_is_unclear(self):
        span = EvidenceSpan("s1", "portal or store", 0, 15, "website_purpose", SourceType.ORIGINAL_REQUEST)
        c1 = CandidateInterpretation("c1", "website_purpose", "Portal", True, True, ["s1"])
        c2 = CandidateInterpretation("c2", "website_purpose", "Store", True, True, ["s1"])
        status, _, _, _ = classify_decision_slot(self.slots["website_purpose"], [span], [], [c1, c2], [])
        self.assertEqual(status, RequirementStatus.UNCLEAR)

    def test_conflicting_evidence_is_unclear(self):
        span = EvidenceSpan("s1", "5 pages", 0, 7, "page_count", SourceType.ORIGINAL_REQUEST)
        c1 = CandidateInterpretation("c1", "page_count", "5 pages", True, True, ["s1"])
        status, _, _, _ = classify_decision_slot(
            self.slots["page_count"], [span], [], [c1], [], has_conflicting_evidence=True
        )
        self.assertEqual(status, RequirementStatus.UNCLEAR)

    def test_pass_disagreement_is_unclear(self):
        span = EvidenceSpan("s1", "soon", 0, 4, "deadline", SourceType.ORIGINAL_REQUEST)
        c1 = CandidateInterpretation("c1", "deadline", "2 weeks", True, False, ["s1"])
        status, _, reason, _ = classify_decision_slot(self.slots["deadline"], [span], [], [c1], [])
        self.assertEqual(status, RequirementStatus.UNCLEAR)
        self.assertIn("disagreed", reason.lower())

    def test_related_but_insufficient_evidence_is_unclear(self):
        span = EvidenceSpan("s1", "some animations", 0, 15, "required_features", SourceType.ORIGINAL_REQUEST)
        c1 = CandidateInterpretation("c1", "required_features", "Custom animations", False, False, ["s1"])
        status, _, reason, _ = classify_decision_slot(self.slots["required_features"], [span], [], [c1], [])
        self.assertEqual(status, RequirementStatus.UNCLEAR)
        self.assertIn("insufficient", reason.lower())


class TestEvidenceVerifier(unittest.TestCase):
    def setUp(self):
        self.slots = slots_by_id(load_decision_slots())
        self.orig = "Build a modern, mobile-friendly website quickly."
        self.reply = "We need 5 pages and launch on June 15."

    def test_valid_exact_span(self):
        idx = self.orig.index("website")
        span = EvidenceSpan("sp1", "website", idx, idx + 7, "website_purpose", SourceType.ORIGINAL_REQUEST)
        res = verify_evidence_span(span, {SourceType.ORIGINAL_REQUEST: self.orig}, self.slots)
        self.assertTrue(res.is_valid)

    def test_incorrect_offsets(self):
        span = EvidenceSpan("sp2", "website", 0, 7, "website_purpose", SourceType.ORIGINAL_REQUEST)
        res = verify_evidence_span(span, {SourceType.ORIGINAL_REQUEST: self.orig}, self.slots)
        self.assertFalse(res.is_valid)

    def test_invented_phrase(self):
        span = EvidenceSpan("sp3", "Stripe payments", 0, 15, "integrations", SourceType.ORIGINAL_REQUEST)
        res = verify_evidence_span(span, {SourceType.ORIGINAL_REQUEST: self.orig}, self.slots)
        self.assertFalse(res.is_valid)

    def test_paraphrased_phrase(self):
        idx = self.orig.index("mobile-friendly")
        span = EvidenceSpan("sp4", "responsive layout", idx, idx + 15, "mobile_responsiveness", SourceType.ORIGINAL_REQUEST)
        verified, rejected = verify_evidence_spans([span], {SourceType.ORIGINAL_REQUEST: self.orig}, self.slots)
        self.assertEqual(len(verified), 0)
        self.assertEqual(len(rejected), 1)

    def test_wrong_source_rejected(self):
        idx = self.reply.index("5 pages")
        span = EvidenceSpan("sp5", "5 pages", idx, idx + 7, "page_count", SourceType.ORIGINAL_REQUEST)
        res = verify_evidence_span(
            span,
            {SourceType.ORIGINAL_REQUEST: self.orig, SourceType.CLIENT_REPLY: self.reply},
            self.slots,
        )
        self.assertFalse(res.is_valid)


class TestReplyResolutionAndWorkflow(unittest.TestCase):
    def setUp(self):
        self.fallback_service = AnalysisService(settings=Settings(gemini_api_key=""))
        self.ai_service = AnalysisService(
            settings=Settings(gemini_api_key="dummy"),
            ai_provider=_ConfirmedMockAIProvider(),
        )

    def test_reply_answers_missing_question(self):
        session = self.ai_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        updated, verified_reply, _ = self.ai_service.resolve_reply(
            session, "page_count", "We need 5 pages: Home, About, Services, Work, Contact."
        )
        slot = next(s for s in updated.slots if s.slot_id == "page_count")
        self.assertEqual(slot.status, RequirementStatus.CONFIRMED)
        self.assertIn("5 pages", slot.exact_evidence)
        self.assertGreaterEqual(len(verified_reply), 1)
        clar = next(q for q in updated.clarifications if q.slot_id == "page_count")
        self.assertEqual(clar.workflow_status, QuestionWorkflowStatus.ANSWERED)
        frontend = session_to_frontend_analysis(updated)
        fe_clar = next(q for q in frontend["clarifications"] if q["requirementId"] == "page_count")
        self.assertEqual(fe_clar["status"], "Answered")

    def test_fallback_reply_never_confirms_but_updates_clarification_answered(self):
        session = self.fallback_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        updated, verified_reply, _ = self.fallback_service.resolve_reply(
            session, "page_count", "We need 5 pages: Home, About, Services, Work, Contact."
        )
        slot = next(s for s in updated.slots if s.slot_id == "page_count")
        self.assertEqual(slot.status, RequirementStatus.UNCLEAR)
        self.assertIn("5 pages", slot.exact_evidence)
        self.assertGreaterEqual(len(verified_reply), 1)
        clar = next(q for q in updated.clarifications if q.slot_id == "page_count")
        self.assertEqual(clar.workflow_status, QuestionWorkflowStatus.ANSWERED)

    def test_vague_reply_remains_unclear(self):
        session = self.fallback_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        updated, _, _ = self.fallback_service.resolve_reply(session, "deadline", "We need it asap!")
        slot = next(s for s in updated.slots if s.slot_id == "deadline")
        self.assertEqual(slot.status, RequirementStatus.UNCLEAR)
        clar = next(q for q in updated.clarifications if q.slot_id == "deadline")
        self.assertEqual(clar.workflow_status, QuestionWorkflowStatus.ANSWERED)

    def test_conflicting_reply_is_unclear(self):
        session = self.ai_service.analyze_request("Build a 5 pages website.")
        updated, _, _ = self.ai_service.resolve_reply(session, "page_count", "Actually make it 12 pages.")
        slot = next(s for s in updated.slots if s.slot_id == "page_count")
        self.assertEqual(slot.status, RequirementStatus.UNCLEAR)
        self.assertTrue(slot.has_conflicting_evidence)

    def test_unrelated_reply_does_not_confirm(self):
        session = self.fallback_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        updated, _, _ = self.fallback_service.resolve_reply(session, "content_responsibility", "Sounds great, thanks!")
        slot = next(s for s in updated.slots if s.slot_id == "content_responsibility")
        self.assertEqual(slot.status, RequirementStatus.MISSING)

    def test_working_assumption_never_confirms(self):
        session = self.fallback_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        updated, _, _ = self.fallback_service.resolve_reply(
            session, "hosting_deployment", "", working_assumption="Assume client uses Vercel."
        )
        slot = next(s for s in updated.slots if s.slot_id == "hosting_deployment")
        self.assertEqual(slot.status, RequirementStatus.MISSING)
        self.assertIn("Assume client uses Vercel.", updated.working_assumptions)
        clar = next(q for q in updated.clarifications if q.slot_id == "hosting_deployment")
        self.assertNotEqual(clar.workflow_status, QuestionWorkflowStatus.ANSWERED)

    def test_workflow_transitions_open_asked_answered_deferred(self):
        session = self.fallback_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        q = session.clarifications[0]
        self.assertEqual(q.workflow_status, QuestionWorkflowStatus.OPEN)
        asked = update_question_workflow_status(session.clarifications, q.question_id, QuestionWorkflowStatus.ASKED)
        self.assertEqual(asked[0].workflow_status, QuestionWorkflowStatus.ASKED)
        answered = update_question_workflow_status(asked, q.question_id, QuestionWorkflowStatus.ANSWERED)
        self.assertEqual(answered[0].workflow_status, QuestionWorkflowStatus.ANSWERED)
        deferred = update_question_workflow_status(answered, q.question_id, QuestionWorkflowStatus.DEFERRED)
        self.assertEqual(deferred[0].workflow_status, QuestionWorkflowStatus.DEFERRED)


class TestPrioritizationAndBrief(unittest.TestCase):
    def test_priority_formula_and_brief_rules(self):
        self.assertEqual(compute_priority_score(3, 3, 2), 15)
        self.assertEqual(compute_priority_score(5, 5, 4), 18)
        self.assertEqual(compute_priority_score(1, 1, 1), 2)
        service = AnalysisService(
            settings=Settings(gemini_api_key="dummy"),
            ai_provider=_ConfirmedMockAIProvider(),
        )
        session = service.analyze_request("Build a modern, mobile-friendly website quickly.")
        session.working_assumptions.append("Assume English copy only.")

        ranking = build_priority_ranking(session.slots)
        scores = [item.priority_score for item in ranking]
        self.assertEqual(scores, sorted(scores, reverse=True))
        self.assertTrue(all(1 <= item.ambiguity_score <= 3 for item in ranking))
        self.assertTrue(all(1 <= item.scope_impact_score <= 3 for item in ranking))
        self.assertTrue(all(1 <= item.relative_effort_score <= 3 for item in ranking))

        brief = generate_project_brief(
            session,
            edited_deliverables=[
                DeliverableItem("d1", "Website requested", False, "website_purpose", '"website"'),
                DeliverableItem("d2", "Sneaky unconfirmed page count", False, "page_count", ""),
            ],
        )
        confirmed_ids = {s.slot_id for s in brief.confirmed_requirements}
        self.assertEqual(confirmed_ids, {"website_purpose", "mobile_responsiveness"})
        self.assertEqual([d.linked_slot_id for d in brief.deliverables_checklist], ["website_purpose"])
        self.assertEqual(brief.working_assumptions, ["Assume English copy only."])
        self.assertEqual(len(brief.to_be_confirmed), 13)


class TestFallbackAndPass2Shuffling(unittest.TestCase):
    def test_fallback_never_confirms_website_or_mobile_friendly(self):
        service = AnalysisService(settings=Settings(gemini_api_key=""))
        session = service.analyze_request("Build a modern, mobile-friendly website quickly.")
        self.assertTrue(session.ai_fallback_mode)
        by_id = {s.slot_id: s for s in session.slots}
        self.assertNotEqual(by_id["website_purpose"].status, RequirementStatus.CONFIRMED)
        self.assertNotEqual(by_id["mobile_responsiveness"].status, RequirementStatus.CONFIRMED)
        self.assertEqual(by_id["website_purpose"].status, RequirementStatus.UNCLEAR)
        self.assertEqual(by_id["mobile_responsiveness"].status, RequirementStatus.UNCLEAR)
        self.assertEqual(by_id["design_style"].status, RequirementStatus.UNCLEAR)
        self.assertEqual(by_id["deadline"].status, RequirementStatus.UNCLEAR)
        self.assertEqual(by_id["page_count"].status, RequirementStatus.MISSING)
        payload = serialize_analyze_response(session)
        self.assertEqual(payload["summary_counts"]["Confirmed"], 0)
        self.assertEqual(payload["summary_counts"]["Unclear"], 4)
        self.assertEqual(payload["summary_counts"]["Missing"], 11)

    def test_ai_errors_trigger_conservative_fallback_with_zero_confirmed(self):
        for exc in (
            AIUnavailableError("No key"),
            AIInvalidResponseError("Bad JSON"),
            AITimeoutError("Timeout"),
        ):
            service = AnalysisService(
                settings=Settings(gemini_api_key="dummy"),
                ai_provider=_FailingAIProvider(exc),
            )
            session = service.analyze_request("Build a modern, mobile-friendly website quickly.")
            self.assertTrue(session.ai_fallback_mode)
            payload = serialize_analyze_response(session)
            self.assertEqual(payload["summary_counts"]["Confirmed"], 0)
            self.assertEqual(payload["summary_counts"]["Unclear"], 4)
            self.assertEqual(payload["summary_counts"]["Missing"], 11)
            self.assertEqual(len(payload["analysis"]["requirements"]), 15)

    def test_pass2_shuffles_candidates_and_preserves_slot_mapping(self):
        raw = "Build a modern, mobile-friendly website quickly."
        slots = load_decision_slots()

        # Pass 1 emits duplicate candidate_id "c1" across slots to test collision-free slot mapping
        pass1_payload = {
            "slots": [
                {
                    "slot_id": "website_purpose",
                    "has_conflicting_evidence": False,
                    "spans": [{"span_id": "s1", "text": "website", "start_offset": raw.index("website"), "end_offset": raw.index("website") + 7}],
                    "candidates": [{"candidate_id": "c1", "interpretation": "A website is requested", "entailed": True, "supporting_span_ids": ["s1"], "is_assumption": False}],
                },
                {
                    "slot_id": "mobile_responsiveness",
                    "has_conflicting_evidence": False,
                    "spans": [{"span_id": "s2", "text": "mobile-friendly", "start_offset": raw.index("mobile-friendly"), "end_offset": raw.index("mobile-friendly") + 15}],
                    "candidates": [{"candidate_id": "c1", "interpretation": "Mobile responsiveness required", "entailed": True, "supporting_span_ids": ["s2"], "is_assumption": False}],
                },
                {
                    "slot_id": "design_style",
                    "has_conflicting_evidence": False,
                    "spans": [{"span_id": "s3", "text": "modern", "start_offset": raw.index("modern"), "end_offset": raw.index("modern") + 6}],
                    "candidates": [{"candidate_id": "c1", "interpretation": "Minimalist style", "entailed": True, "supporting_span_ids": ["s3"], "is_assumption": False}],
                },
            ]
        }

        def run_with_seed(seed: int):
            captured_orders = []

            def fake_call(system_instruction: str, user_prompt: str):
                data = json.loads(user_prompt)
                if "candidates" in data:
                    cands = data["candidates"]
                    captured_orders.append([c["slot_id"] for c in cands])
                    judgments = []
                    for c in cands:
                        # Entail website_purpose and mobile_responsiveness, reject design_style in Pass 2
                        entailed = c["slot_id"] in ("website_purpose", "mobile_responsiveness")
                        judgments.append({"candidate_id": c["candidate_id"], "slot_id": c["slot_id"], "entailed": entailed})
                    return {"judgments": judgments}
                return pass1_payload

            provider = GeminiProvider(Settings(gemini_api_key="test-key"), rng=random.Random(seed))
            with patch.object(provider, "_call_gemini_json", side_effect=fake_call):
                service = AnalysisService(settings=Settings(gemini_api_key="test-key"), ai_provider=provider)
                session = service.analyze_request(raw)
            return captured_orders[0], {s.slot_id: s.status for s in session.slots}

        order_a, statuses_a = run_with_seed(42)
        order_b, statuses_b = run_with_seed(7)
        # Seed 42 reorders candidates relative to Pass 1 input order
        self.assertNotEqual(order_a, ["website_purpose", "mobile_responsiveness", "design_style"])
        # Different shuffle seeds produce identical final slot classifications
        self.assertEqual(statuses_a, statuses_b)
        self.assertEqual(statuses_a["website_purpose"], RequirementStatus.CONFIRMED)
        self.assertEqual(statuses_a["mobile_responsiveness"], RequirementStatus.CONFIRMED)
        self.assertEqual(statuses_a["design_style"], RequirementStatus.UNCLEAR)

    def test_gemini_provider_handles_invalid_json(self):
        provider = GeminiProvider(Settings(gemini_api_key="test-key"))
        with self.assertRaises(AIInvalidResponseError):
            provider._parse_json_dict("not valid json {")
        with self.assertRaises(AIInvalidResponseError):
            provider._parse_json_dict("[]")

    def test_gemini_provider_handles_timeout(self):
        provider = GeminiProvider(Settings(gemini_api_key="test-key", ai_timeout_seconds=0.1))
        with patch("urllib.request.urlopen", side_effect=TimeoutError("timed out")):
            with self.assertRaises(AITimeoutError):
                provider._call_gemini_rest("sys", "user")

    def test_stateless_session_hydration_and_brief_serialization(self):
        service = AnalysisService(
            settings=Settings(gemini_api_key="dummy"),
            ai_provider=_ConfirmedMockAIProvider(),
        )
        session = service.analyze_request("Build a modern, mobile-friendly website quickly.")
        payload = serialize_analyze_response(session)
        rehydrated = hydrate_session_from_payload(payload["session"], service)
        self.assertEqual(rehydrated.session_id, session.session_id)
        brief_resp = serialize_brief_response(generate_project_brief(rehydrated), rehydrated)
        self.assertEqual(len(brief_resp["confirmed_requirements"]), 2)
        self.assertEqual(brief_resp["to_be_confirmed_label"], "To be confirmed")
        # Ensure JSON-serializable end-to-end
        json.dumps(payload)
        json.dumps(brief_resp)

    def test_gemini_rest_rate_limit_auth_and_503_retry(self):
        from app.services.ai_provider import AIRateLimitError

        provider = GeminiProvider(Settings(gemini_api_key="test-key"))

        def http_err(code: int):
            return urllib.error.HTTPError("https://example.com", code, "err", {}, io.BytesIO(b""))

        with patch("urllib.request.urlopen", side_effect=http_err(429)):
            with self.assertRaises(AIRateLimitError):
                provider._call_gemini_rest("sys", "user")

        with patch("urllib.request.urlopen", side_effect=http_err(403)):
            with self.assertRaises(AIUnavailableError):
                provider._call_gemini_rest("sys", "user")

        class _FakeResp:
            def __init__(self, body):
                self._raw = json.dumps(body).encode("utf-8")

            def read(self):
                return self._raw

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        calls = {"n": 0}

        def retry_503(req, timeout=25.0):
            del req, timeout
            calls["n"] += 1
            if calls["n"] == 1:
                raise http_err(503)
            return _FakeResp({"candidates": [{"content": {"parts": [{"text": '{"ok": true}'}]}}]})

        with patch("urllib.request.urlopen", side_effect=retry_503):
            with patch("time.sleep"):
                self.assertEqual(provider._call_gemini_rest("sys", "user"), {"ok": True})
                self.assertEqual(calls["n"], 2)

    def test_stdlib_http_server_analyze_resolve_brief_roundtrip(self):
        from app.stdlib_server import ParallaxHTTPHandler

        server = ThreadingHTTPServer(("127.0.0.1", 0), ParallaxHTTPHandler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()

        def http_call(method: str, path: str, body=None):
            data = None if body is None else json.dumps(body).encode("utf-8")
            headers = {"Content-Type": "application/json"} if body is not None else {}
            req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=5) as resp:
                    return resp.status, json.loads(resp.read().decode("utf-8"))
            except urllib.error.HTTPError as exc:
                return exc.code, json.loads(exc.read().decode("utf-8"))

        try:
            st, health = http_call("GET", "/health")
            self.assertEqual(st, 200)
            self.assertEqual(health["status"], "ok")

            st_bad, _ = http_call("POST", "/api/v1/analyze", {"raw_request": "hi"})
            self.assertEqual(st_bad, 422)

            st_an, analyzed = http_call(
                "POST",
                "/api/v1/analyze",
                {"raw_request": "Build a modern, mobile-friendly website quickly."},
            )
            self.assertEqual(st_an, 200)
            self.assertEqual(analyzed["summary_counts"]["Confirmed"], 0)

            st_404, _ = http_call(
                "POST",
                "/api/v1/resolve",
                {"session": analyzed["session"], "slot_id": "unknown_slot", "client_reply": "Yes"},
            )
            self.assertEqual(st_404, 404)

            st_res, resolved = http_call(
                "POST",
                "/api/v1/resolve",
                {
                    "session": analyzed["session"],
                    "slot_id": "page_count",
                    "client_reply": "We need 5 pages.",
                    "working_assumption": "Assume 5 standard pages.",
                },
            )
            self.assertEqual(st_res, 200)
            self.assertEqual(resolved["updated_workflow_state"]["page_count"], "Answered")

            st_br, brief = http_call("POST", "/api/v1/brief", {"session": resolved["session"]})
            self.assertEqual(st_br, 200)
            self.assertEqual(brief["source"], "api")
            self.assertNotIn("page_count", [q["slot_id"] for q in brief["open_questions"]])

            st_clr, cleared_brief = http_call(
                "POST",
                "/api/v1/brief",
                {
                    "session": resolved["session"],
                    "edited_deliverables": [],
                    "edited_working_assumptions": [],
                },
            )
            self.assertEqual(st_clr, 200)
            self.assertEqual(cleared_brief["working_assumptions"], [])
            self.assertEqual(cleared_brief["deliverables_checklist"], [])

            # Interactive evaluation mode roundtrip (vague reply stays Pending, preserves history)
            target_q = next(
                q for q in analyzed["analysis"]["clarifications"] if q["requirementId"] == "deadline"
            )
            st_int, resolved_int = http_call(
                "POST",
                "/api/v1/resolve",
                {
                    "session": analyzed["session"],
                    "slot_id": "deadline",
                    "question_id": target_q["id"],
                    "clarification_question": target_q["question"],
                    "evaluation_mode": "interactive",
                    "client_reply": "We need it asap!",
                },
            )
            self.assertEqual(st_int, 200)
            self.assertEqual(resolved_int["reply_evaluation"]["evaluation_outcome"], "unclear")
            self.assertIn("vague", resolved_int["reply_evaluation"]["detected_issues"])
            self.assertFalse(resolved_int["reply_evaluation"]["scope_updated"])
            self.assertEqual(resolved_int["updated_workflow_state"]["deadline"], "Open")
            self.assertEqual(len(resolved_int["reply_history"]), 1)
        finally:
            server.shutdown()
            server.server_close()


class TestInteractiveClientReplyEvaluation(unittest.TestCase):
    def setUp(self):
        self.fallback_service = AnalysisService(settings=Settings(gemini_api_key=""))
        self.ai_service = AnalysisService(
            settings=Settings(gemini_api_key="dummy"),
            ai_provider=_ConfirmedMockAIProvider(),
        )

    def test_interactive_answered_updates_scope_and_brief(self):
        session = self.ai_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        q = next(c for c in session.clarifications if c.slot_id == "page_count")
        updated, _, _ = self.ai_service.resolve_reply(
            session=session,
            slot_id="page_count",
            client_reply="We need 5 pages: Home, About, Services, Work, Contact.",
            question_id=q.question_id,
            clarification_question=q.question,
            evaluation_mode="interactive",
        )
        ev = updated.latest_reply_evaluation
        self.assertIsNotNone(ev)
        self.assertEqual(ev["evaluation_outcome"], "answered")
        self.assertEqual(ev["detected_issues"], [])
        self.assertTrue(ev["scope_updated"])
        self.assertEqual(ev["clarification_status_label"], "Answered")
        updated_q = next(c for c in updated.clarifications if c.question_id == q.question_id)
        self.assertEqual(updated_q.workflow_status, QuestionWorkflowStatus.ANSWERED)
        brief = generate_project_brief(updated)
        self.assertIn("page_count", {s.slot_id for s in brief.confirmed_requirements})

    def test_interactive_partial_incomplete_keeps_pending_and_blocks_brief(self):
        session = self.ai_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        q = next(c for c in session.clarifications if c.slot_id == "content_responsibility")
        updated, _, _ = self.ai_service.resolve_reply(
            session=session,
            slot_id="content_responsibility",
            client_reply="Our internal team will write the copy.",
            question_id=q.question_id,
            clarification_question=q.question,
            evaluation_mode="interactive",
        )
        ev = updated.latest_reply_evaluation
        self.assertEqual(ev["evaluation_outcome"], "partially_answered")
        self.assertIn("incomplete", ev["detected_issues"])
        self.assertFalse(ev["scope_updated"])
        self.assertEqual(ev["clarification_status_label"], "Pending")
        slot = next(s for s in updated.slots if s.slot_id == "content_responsibility")
        self.assertEqual(slot.status, RequirementStatus.UNCLEAR)
        updated_q = next(c for c in updated.clarifications if c.question_id == q.question_id)
        self.assertEqual(updated_q.workflow_status, QuestionWorkflowStatus.OPEN)
        brief = generate_project_brief(updated)
        self.assertNotIn("content_responsibility", {s.slot_id for s in brief.confirmed_requirements})

    def test_interactive_vague_irrelevant_contradictory_and_history_preserved(self):
        # 1. Vague
        s1 = self.fallback_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        q_dead = next(c for c in s1.clarifications if c.slot_id == "deadline")
        s1_vague, _, _ = self.fallback_service.resolve_reply(
            session=s1,
            slot_id="deadline",
            client_reply="Maybe sometime next month or asap.",
            question_id=q_dead.question_id,
            clarification_question=q_dead.question,
            evaluation_mode="interactive",
        )
        self.assertEqual(s1_vague.latest_reply_evaluation["evaluation_outcome"], "unclear")
        self.assertIn("vague", s1_vague.latest_reply_evaluation["detected_issues"])
        self.assertEqual(
            next(c for c in s1_vague.clarifications if c.question_id == q_dead.question_id).workflow_status,
            QuestionWorkflowStatus.OPEN,
        )

        # 2. Irrelevant / Unanswered follow-up preserves prior history
        s1_irrel, _, _ = self.fallback_service.resolve_reply(
            session=s1_vague,
            slot_id="deadline",
            client_reply="Thanks, looking forward to coffee!",
            question_id=q_dead.question_id,
            clarification_question=q_dead.question,
            evaluation_mode="interactive",
        )
        self.assertEqual(s1_irrel.latest_reply_evaluation["evaluation_outcome"], "unanswered")
        self.assertIn("irrelevant", s1_irrel.latest_reply_evaluation["detected_issues"])
        self.assertEqual(len(s1_irrel.client_replies), 2)
        self.assertEqual(
            next(c for c in s1_irrel.clarifications if c.question_id == q_dead.question_id).workflow_status,
            QuestionWorkflowStatus.OPEN,
        )

        # 3. Contradictory
        s2 = self.ai_service.analyze_request("Build a 5 pages website.")
        s2_conflict, _, _ = self.ai_service.resolve_reply(
            session=s2,
            slot_id="page_count",
            client_reply="Actually make it 12 pages instead.",
            evaluation_mode="interactive",
        )
        self.assertEqual(s2_conflict.latest_reply_evaluation["evaluation_outcome"], "unclear")
        self.assertIn("contradictory", s2_conflict.latest_reply_evaluation["detected_issues"])
        self.assertFalse(s2_conflict.latest_reply_evaluation["scope_updated"])
        slot_pg = next(s for s in s2_conflict.slots if s.slot_id == "page_count")
        self.assertEqual(slot_pg.status, RequirementStatus.UNCLEAR)
        self.assertTrue(slot_pg.has_conflicting_evidence)


class _Improvement2MockAIProvider(AIProvider):
    """Mock provider supporting UPI confirmation, loyalty assumption, conflict, and reply resolution."""

    @property
    def name(self) -> str:
        return "mock-gemini-imp2"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request, slots):
        proposals = {}
        lower = raw_request.lower()

        if "upi payments" in lower:
            idx = lower.index("upi payments")
            sp = EvidenceSpan(
                "sp-upi",
                raw_request[idx : idx + len("UPI payments")],
                idx,
                idx + len("UPI payments"),
                "integrations",
                SourceType.ORIGINAL_REQUEST,
            )
            proposals["integrations"] = AISlotProposal(
                slot_id="integrations",
                spans=[sp],
                candidates=[
                    CandidateInterpretation(
                        "c-upi",
                        "integrations",
                        "Supports UPI payments",
                        True,
                        True,
                        ["sp-upi"],
                    )
                ],
            )

        if "online shopping website" in lower and "loyalty" not in lower:
            idx = lower.index("online shopping website")
            sp_shop = EvidenceSpan(
                "sp-shop",
                raw_request[idx : idx + len("online shopping website")],
                idx,
                idx + len("online shopping website"),
                "website_purpose",
                SourceType.ORIGINAL_REQUEST,
            )
            proposals["website_purpose"] = AISlotProposal(
                slot_id="website_purpose",
                spans=[sp_shop],
                candidates=[
                    CandidateInterpretation(
                        "c-shop",
                        "website_purpose",
                        "Online shopping website",
                        True,
                        True,
                        ["sp-shop"],
                    )
                ],
            )
            # Simulate LLM attempting to infer an unmentioned "loyalty points" feature
            proposals["required_features"] = AISlotProposal(
                slot_id="required_features",
                spans=[
                    EvidenceSpan(
                        "sp-loyalty-hallucinated",
                        "loyalty points",
                        0,
                        14,
                        "required_features",
                        SourceType.ORIGINAL_REQUEST,
                    )
                ],
                candidates=[
                    CandidateInterpretation(
                        "c-loyalty-assumed",
                        "required_features",
                        "Loyalty points reward program",
                        False,
                        False,
                        [],
                        is_assumption=True,
                    )
                ],
            )

        if "fast and modern" in lower:
            idx_m = lower.index("modern")
            proposals["design_style"] = AISlotProposal(
                slot_id="design_style",
                spans=[
                    EvidenceSpan(
                        "sp-mod",
                        raw_request[idx_m : idx_m + 6],
                        idx_m,
                        idx_m + 6,
                        "design_style",
                        SourceType.ORIGINAL_REQUEST,
                    )
                ],
                candidates=[
                    CandidateInterpretation(
                        "c-mod", "design_style", "Modern design", True, True, ["sp-mod"]
                    )
                ],
            )
            idx_f = lower.index("fast")
            proposals["deadline"] = AISlotProposal(
                slot_id="deadline",
                spans=[
                    EvidenceSpan(
                        "sp-fast",
                        raw_request[idx_f : idx_f + 4],
                        idx_f,
                        idx_f + 4,
                        "deadline",
                        SourceType.ORIGINAL_REQUEST,
                    )
                ],
                candidates=[
                    CandidateInterpretation(
                        "c-fast", "deadline", "Fast delivery", True, True, ["sp-fast"]
                    )
                ],
            )

        return AIExtractionOutput(provider_name=self.name, proposals_by_slot=proposals)

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        lower = client_reply.lower()
        if slot.slot_id == "required_features" and (
            "registration is required" in lower or "registration is not required" in lower
        ):
            phrase = (
                "registration is required"
                if "registration is required" in lower
                else "registration is not required"
            )
            idx = lower.index(phrase)
            sp = EvidenceSpan(
                "rep-reg",
                client_reply[idx : idx + len(phrase)],
                idx,
                idx + len(phrase),
                "required_features",
                SourceType.CLIENT_REPLY,
            )
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="required_features",
                spans=[sp],
                candidates=[
                    CandidateInterpretation(
                        "c-reg-resolved",
                        "required_features",
                        phrase,
                        True,
                        True,
                        ["rep-reg"],
                    )
                ],
            )
        if slot.slot_id == "design_style" and "figma" in lower:
            idx = lower.index("figma")
            sp = EvidenceSpan(
                "rep-figma",
                client_reply[idx : idx + 5],
                idx,
                idx + 5,
                "design_style",
                SourceType.CLIENT_REPLY,
            )
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="design_style",
                spans=[sp],
                candidates=[
                    CandidateInterpretation(
                        "c-figma", "design_style", "Figma brand kit", True, True, ["rep-figma"]
                    )
                ],
            )
        return AIReplyEvaluationOutput(provider_name=self.name, slot_id=slot.slot_id)


class TestScopeValidationImprovement2(unittest.TestCase):
    def setUp(self) -> None:
        self.settings = Settings(gemini_api_key="")
        self.ai_service = AnalysisService(
            self.settings,
            ai_provider=_Improvement2MockAIProvider(),
        )
        self.fallback_service = AnalysisService(
            self.settings,
            ai_provider=None,
        )

    def test_case_1_explicit_upi_payments_confirmed_in_scope(self):
        session = self.ai_service.analyze_request("Build a website that supports UPI payments.")
        integ = next(s for s in session.slots if s.slot_id == "integrations")
        self.assertEqual(integ.status, RequirementStatus.CONFIRMED)
        self.assertEqual(integ.evidence_classification, "CONFIRMED")
        self.assertIn("UPI payments", integ.exact_evidence)
        self.assertTrue(any("UPI payments" in ctx for ctx in integ.supporting_context))
        self.assertEqual(session.scope_validation["classification_counts"]["CONFIRMED"], 1)

        brief = generate_project_brief(session)
        self.assertIn("integrations", {s.slot_id for s in brief.confirmed_requirements})
        self.assertTrue(any("UPI payments" in item for item in brief.confirmed_scope))

    def test_case_2_online_shopping_inferred_loyalty_points_marked_unsupported(self):
        session = self.ai_service.analyze_request("We want an online shopping website.")
        req_slot = next(s for s in session.slots if s.slot_id == "required_features")
        self.assertNotEqual(req_slot.status, RequirementStatus.CONFIRMED)
        self.assertEqual(req_slot.evidence_classification, "UNSUPPORTED")
        self.assertIsNotNone(req_slot.assumption_details)
        self.assertIn("Loyalty points", req_slot.assumption_details["inferred_requirement"])

        unsupported = session.scope_validation["unsupported_assumptions"]
        self.assertTrue(
            any("Loyalty points" in u["inferred_requirement"] or "loyalty points" in u["inferred_requirement"] for u in unsupported)
        )
        brief = generate_project_brief(session)
        self.assertNotIn("required_features", {s.slot_id for s in brief.confirmed_requirements})
        self.assertFalse(any("loyalty" in item.lower() for item in brief.confirmed_scope))

    def test_case_3_fast_and_modern_marked_unclear_with_missing_info(self):
        session = self.ai_service.analyze_request("Website should be fast and modern.")
        design = next(s for s in session.slots if s.slot_id == "design_style")
        deadline = next(s for s in session.slots if s.slot_id == "deadline")
        self.assertEqual(design.status, RequirementStatus.UNCLEAR)
        self.assertEqual(design.evidence_classification, "UNCLEAR")
        self.assertIsNotNone(design.missing_information)
        self.assertEqual(deadline.status, RequirementStatus.UNCLEAR)
        self.assertEqual(deadline.evidence_classification, "UNCLEAR")

        unclear_list = session.scope_validation["unclear_statements"]
        self.assertGreaterEqual(len(unclear_list), 2)
        self.assertTrue(all(item["clarification_question"] for item in unclear_list))

    def test_case_4_conflicting_registration_statements_detected_and_not_auto_chosen(self):
        request = (
            "User registration is required for member accounts. "
            "Users can browse without registration and registration is not required."
        )
        session = self.fallback_service.analyze_request(request)
        reg_slot = next(s for s in session.slots if s.slot_id == "required_features")
        self.assertEqual(reg_slot.status, RequirementStatus.UNCLEAR)
        self.assertEqual(reg_slot.evidence_classification, "CONFLICTING")
        self.assertTrue(reg_slot.has_conflicting_evidence)
        self.assertIsNotNone(reg_slot.conflict_details)
        self.assertIn("registration is required", reg_slot.conflict_details["statement_a"].lower())
        self.assertIn("not required", reg_slot.conflict_details["statement_b"].lower())
        self.assertIn("conflicting statements", reg_slot.conflict_details["clarification_question"].lower())

        conflicts = session.scope_validation["conflicting_information"]
        self.assertEqual(len(conflicts), 1)
        self.assertEqual(conflicts[0]["slot_id"], "required_features")

        brief = generate_project_brief(session)
        self.assertNotIn("required_features", {s.slot_id for s in brief.confirmed_requirements})

    def test_case_5_new_client_evidence_resolves_conflict_and_preserves_history(self):
        request = (
            "User registration is required for member accounts. "
            "Users can browse without registration and registration is not required."
        )
        session = self.ai_service.analyze_request(request)
        q = next(c for c in session.clarifications if c.slot_id == "required_features")

        # First follow-up is vague -> stays CONFLICTING/UNCLEAR and preserves history
        s_vague, _, _ = self.ai_service.resolve_reply(
            session=session,
            slot_id="required_features",
            client_reply="Maybe we will decide later.",
            question_id=q.question_id,
            clarification_question=q.question,
            evaluation_mode="interactive",
        )
        slot_after_vague = next(s for s in s_vague.slots if s.slot_id == "required_features")
        self.assertNotEqual(slot_after_vague.status, RequirementStatus.CONFIRMED)
        self.assertEqual(len(s_vague.client_replies), 1)

        # Second follow-up explicitly resolves the conflict
        s_resolved, _, _ = self.ai_service.resolve_reply(
            session=s_vague,
            slot_id="required_features",
            client_reply="Final decision: let's stick to user registration is required for checkout.",
            question_id=q.question_id,
            clarification_question=q.question,
            evaluation_mode="interactive",
        )
        slot_final = next(s for s in s_resolved.slots if s.slot_id == "required_features")
        self.assertEqual(slot_final.status, RequirementStatus.CONFIRMED)
        self.assertEqual(slot_final.evidence_classification, "CONFIRMED")
        self.assertFalse(slot_final.has_conflicting_evidence)
        self.assertEqual(len(s_resolved.client_replies), 2)
        self.assertEqual(s_resolved.scope_validation["classification_counts"]["CONFLICTING"], 0)
        brief = generate_project_brief(s_resolved)
        self.assertIn("required_features", {s.slot_id for s in brief.confirmed_requirements})

    def test_http_conflict_and_validation_roundtrip(self):
        from app.stdlib_server import ParallaxHTTPHandler

        server = ThreadingHTTPServer(("127.0.0.1", 0), ParallaxHTTPHandler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/v1/analyze",
                data=json.dumps({
                    "raw_request": "Build a 4-page website. Actually it needs 10 pages total.",
                    "title": "Conflict Roundtrip",
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                self.assertIn("scope_validation", data)
                self.assertEqual(data["scope_validation"]["classification_counts"]["CONFLICTING"], 1)
                self.assertEqual(data["scope_validation"]["conflicting_information"][0]["slot_id"], "page_count")
                self.assertEqual(data["analysis"]["scopeValidation"]["classification_counts"]["CONFLICTING"], 1)
        finally:
            server.shutdown()
            server.server_close()


class _UnentailedOnlyMockAIProvider(AIProvider):
    def __init__(self) -> None:
        self.extract_calls = 0

    @property
    def name(self) -> str:
        return "mock-unentailed-ai"

    def is_configured(self) -> bool:
        return True

    def extract_candidates(self, raw_request, slots):
        self.extract_calls += 1
        proposals = {}
        if "modern" in raw_request.lower():
            idx = raw_request.lower().index("modern")
            sp = EvidenceSpan("s1", raw_request[idx : idx + 6], idx, idx + 6, "design_style", SourceType.ORIGINAL_REQUEST)
            proposals["design_style"] = AISlotProposal(
                slot_id="design_style",
                spans=[sp],
                candidates=[CandidateInterpretation("c1", "design_style", "Modern look", False, False, ["s1"], is_assumption=False)],
            )
        return AIExtractionOutput(provider_name=self.name, proposals_by_slot=proposals)

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        return AIReplyEvaluationOutput(provider_name=self.name, slot_id=slot.slot_id)


class TestExportableBriefAndPerformanceImprovement3(unittest.TestCase):
    def setUp(self) -> None:
        self.settings = Settings(gemini_api_key="")
        self.ai_service = AnalysisService(
            self.settings,
            ai_provider=_Improvement2MockAIProvider(),
        )

    def test_structured_brief_separates_four_categories_and_confirmed_only_deliverables(self):
        request = (
            "We want an online shopping website with UPI payments. "
            "Website should be fast and modern. "
            "User registration is required. Actually registration is not required."
        )
        session = self.ai_service.analyze_request(request, title="Shop Brief", client_name="Acme Retail")
        brief = generate_project_brief(session)
        sb = brief.structured_brief
        self.assertIsNotNone(sb)
        self.assertEqual(sb["project_title"], "Shop Brief")
        self.assertEqual(sb["client_name"], "Acme Retail")

        # Only verified slots (website_purpose, integrations) enter confirmed scope and deliverables
        confirmed_ids = {item["slot_id"] for item in sb["confirmed_requirements"]}
        self.assertEqual(confirmed_ids, {"website_purpose", "integrations"})
        deliverable_slots = {d["linked_slot_id"] for d in sb["deliverables"]}
        self.assertEqual(deliverable_slots, {"website_purpose", "integrations"})
        for d in sb["deliverables"]:
            self.assertEqual(d["status"], "Pending")
            self.assertFalse(d["completed"])
            self.assertTrue(d["name"])
            self.assertTrue(d["description"])
            self.assertTrue(d["related_requirement"])

        # Clear 4-way separation in structured brief
        cats = sb["information_categories"]
        self.assertEqual({x["slot_id"] for x in cats["CONFIRMED"]}, {"website_purpose", "integrations"})
        self.assertTrue(len(cats["INFORMATION_NEEDING_CLARIFICATION"]) >= 1)
        self.assertTrue(any("Loyalty points" in u["inferred_requirement"] for u in cats["UNSUPPORTED_ASSUMPTIONS"]))
        self.assertTrue(any(c["slot_id"] == "required_features" for c in cats["CONFLICTING_INFORMATION"]))

        # Unconfirmed client responsibilities must not be invented
        self.assertEqual(sb["client_responsibilities"], [])

    def test_deliverable_status_tracking_preserved_across_brief_http_endpoint(self):
        from app.stdlib_server import ParallaxHTTPHandler

        server = ThreadingHTTPServer(("127.0.0.1", 0), ParallaxHTTPHandler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            analyze_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/v1/analyze",
                data=json.dumps({
                    "raw_request": "Build a modern, mobile-friendly website quickly.",
                    "title": "Brief Sync Test",
                    "client_name": "Client Co",
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(analyze_req, timeout=5) as resp:
                analyzed = json.loads(resp.read().decode("utf-8"))

            # Resolve page_count so we have a Confirmed deliverable via HTTP
            res_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/v1/resolve",
                data=json.dumps({
                    "session": analyzed["session"],
                    "slot_id": "page_count",
                    "client_reply": "We need 5 pages: Home, About, Services, Blog, Contact.",
                    "evaluation_mode": "interactive",
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            # In fallback mode without AI, deterministic resolve preserves conservative behavior;
            # inject a custom confirmed deliverable or verify brief sync contract directly
            with urllib.request.urlopen(res_req, timeout=5) as resp:
                _ = json.loads(resp.read().decode("utf-8"))

            brief_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/v1/brief",
                data=json.dumps({
                    "session": analyzed["session"],
                    "edited_overview": "Verified overview.",
                    "edited_deliverables": [
                        {
                            "id": "del-custom-1",
                            "text": "Custom confirmed workshop",
                            "completed": False,
                            "status": "In Progress",
                            "name": "Workshop",
                            "description": "Kickoff scope workshop",
                            "relatedRequirement": "Custom Confirmed Deliverable",
                            "linkedRequirementId": "",
                        },
                        {
                            "id": "del-smuggled",
                            "text": "Unconfirmed SEO",
                            "completed": False,
                            "status": "Pending",
                            "linkedRequirementId": "seo_requirements",
                        },
                    ],
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(brief_req, timeout=5) as resp:
                brief_data = json.loads(resp.read().decode("utf-8"))
                self.assertIn("structured_brief", brief_data)
                delivs = brief_data["deliverables_checklist"]
                self.assertEqual(len(delivs), 1)
                self.assertEqual(delivs[0]["status"], "In Progress")
                self.assertEqual(delivs[0]["name"], "Workshop")
                self.assertFalse(delivs[0]["completed"])
                self.assertEqual(brief_data["brief"]["structuredBrief"]["project_overview"], "Verified overview.")
        finally:
            server.shutdown()
            server.server_close()

    def test_gemini_skips_pass2_when_zero_pass1_entailed(self):
        from app.services.gemini_provider import GeminiProvider
        from unittest.mock import patch

        provider = GeminiProvider(Settings(gemini_api_key="test-key"))
        calls = {"n": 0}

        def fake_call(_sys, user_prompt):
            calls["n"] += 1
            payload = json.loads(user_prompt)
            self.assertNotIn("candidates", payload, "Pass 2 should not be called when zero Pass 1 candidates are entailed")
            return {
                "slots": [
                    {
                        "slot_id": "design_style",
                        "has_conflicting_evidence": False,
                        "spans": [{"span_id": "s1", "text": "modern", "start_offset": 0, "end_offset": 6}],
                        "candidates": [{"candidate_id": "c1", "interpretation": "Modern", "entailed": False, "supporting_span_ids": ["s1"], "is_assumption": False}],
                    }
                ]
            }

        with patch.object(provider, "_call_gemini_json", side_effect=fake_call):
            out = provider.extract_candidates("modern website", self.ai_service.slot_definitions)
            self.assertEqual(calls["n"], 1)
            self.assertFalse(out.proposals_by_slot["design_style"].candidates[0].pass2_entailed)

    def test_analysis_cache_preserves_unique_sessions_and_meets_latency_budget(self):
        mock_ai = _UnentailedOnlyMockAIProvider()
        svc = AnalysisService(Settings(gemini_api_key="test"), ai_provider=mock_ai)
        req = "Build a modern mobile website with contact form."

        t0 = time.perf_counter()
        s1 = svc.analyze_request(req, title="Run 1", client_name="A")
        first_ms = (time.perf_counter() - t0) * 1000
        self.assertEqual(mock_ai.extract_calls, 1)

        t1 = time.perf_counter()
        s2 = svc.analyze_request(req, title="Run 2", client_name="B")
        cached_ms = (time.perf_counter() - t1) * 1000
        self.assertEqual(mock_ai.extract_calls, 1)
        self.assertNotEqual(s1.session_id, s2.session_id)
        self.assertEqual(s2.title, "Run 2")
        self.assertEqual(s2.client_name, "B")
        self.assertLess(first_ms, 5000.0)
        self.assertLess(cached_ms, 50.0)


class _MultiTurnMockAIProvider(_ConfirmedMockAIProvider):
    """Supports both Turn 1 and Turn 2 partial-to-complete clarification turns cleanly."""

    def evaluate_reply(self, original_request, client_reply, slot, existing_spans):
        lower = client_reply.lower()
        if slot.slot_id == "content_responsibility" and "by may 25" in lower:
            idx = lower.index("by may 25")
            phrase = client_reply[idx : idx + len("by May 25")]
            sp = EvidenceSpan(
                "rep-cr-date",
                phrase,
                idx,
                idx + len(phrase),
                "content_responsibility",
                SourceType.CLIENT_REPLY,
            )
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="content_responsibility",
                spans=[sp],
                candidates=[
                    CandidateInterpretation(
                        "rc-cr-date",
                        "content_responsibility",
                        "Copy ready by May 25",
                        True,
                        True,
                        ["rep-cr-date"],
                    )
                ],
            )
        if slot.slot_id == "required_features" and "hallucinated" in lower:
            sp = EvidenceSpan(
                "rep-fake",
                "User accounts and SSO guaranteed",
                0,
                32,
                "required_features",
                SourceType.CLIENT_REPLY,
            )
            return AIReplyEvaluationOutput(
                provider_name=self.name,
                slot_id="required_features",
                spans=[sp],
                candidates=[
                    CandidateInterpretation(
                        "rc-fake",
                        "required_features",
                        "User accounts and SSO guaranteed",
                        True,
                        True,
                        ["rep-fake"],
                    )
                ],
            )
        return super().evaluate_reply(original_request, client_reply, slot, existing_spans)


class TestAdvancedClarificationIntelligence(unittest.TestCase):
    def setUp(self):
        self.fallback_service = AnalysisService(settings=Settings(gemini_api_key=""))
        self.ai_service = AnalysisService(
            settings=Settings(gemini_api_key="dummy"),
            ai_provider=_MultiTurnMockAIProvider(),
        )

    def test_vague_reply_triggers_measurable_follow_up_and_never_confirms(self):
        session = self.fallback_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        q_dead = next(c for c in session.clarifications if c.slot_id == "deadline")
        updated, _, _ = self.fallback_service.resolve_reply(
            session=session,
            slot_id="deadline",
            client_reply="Maybe sometime next month or asap.",
            question_id=q_dead.question_id,
            clarification_question=q_dead.question,
            evaluation_mode="interactive",
        )
        ev = updated.latest_reply_evaluation
        self.assertEqual(ev["evaluation_outcome"], "unclear")
        self.assertIn("vague", ev["detected_issues"])
        self.assertFalse(ev["scope_updated"])
        self.assertTrue(ev["follow_up_question"])
        self.assertNotEqual(ev["follow_up_question"].strip().lower(), q_dead.question.strip().lower())
        self.assertTrue(ev["next_action"])
        updated_q = next(c for c in updated.clarifications if c.slot_id == "deadline")
        self.assertEqual(updated_q.question, ev["follow_up_question"])
        self.assertGreaterEqual(len(updated_q.asked_questions), 2)

    def test_partial_reply_and_multiturn_cumulative_resolution_avoids_repeating_question(self):
        session = self.ai_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        q_cr = next(c for c in session.clarifications if c.slot_id == "content_responsibility")

        # Turn 1: Partial answer (only who handles copy, missing when it will be ready)
        turn1, _, _ = self.ai_service.resolve_reply(
            session=session,
            slot_id="content_responsibility",
            client_reply="Our internal team will write the copy.",
            question_id=q_cr.question_id,
            clarification_question=q_cr.question,
            evaluation_mode="interactive",
        )
        ev1 = turn1.latest_reply_evaluation
        self.assertEqual(ev1["evaluation_outcome"], "partially_answered")
        self.assertIn("incomplete", ev1["detected_issues"])
        self.assertFalse(ev1["scope_updated"])
        follow_up = ev1["follow_up_question"]
        self.assertIsNotNone(follow_up)
        self.assertIn("when", follow_up.lower())
        self.assertNotIn("who will provide", follow_up.lower())
        self.assertNotEqual(follow_up.strip().lower(), q_cr.question.strip().lower())

        # Turn 2: Client answers ONLY the remaining missing timing part without restating owner
        q_cr_t2 = next(c for c in turn1.clarifications if c.slot_id == "content_responsibility")
        turn2, _, _ = self.ai_service.resolve_reply(
            session=turn1,
            slot_id="content_responsibility",
            client_reply="Written copy will be ready by May 25.",
            question_id=q_cr_t2.question_id,
            clarification_question=q_cr_t2.question,
            evaluation_mode="interactive",
        )
        ev2 = turn2.latest_reply_evaluation
        self.assertEqual(ev2["evaluation_outcome"], "answered")
        self.assertEqual(ev2["detected_issues"], [])
        self.assertTrue(ev2["scope_updated"])
        self.assertEqual(ev2["clarification_status_label"], "Answered")
        slot = next(s for s in turn2.slots if s.slot_id == "content_responsibility")
        self.assertEqual(slot.status, RequirementStatus.CONFIRMED)
        brief = generate_project_brief(turn2)
        self.assertIn("content_responsibility", {s.slot_id for s in brief.confirmed_requirements})

    def test_conflicting_reply_generates_conflict_resolution_follow_up_and_blocks_scope(self):
        session = self.ai_service.analyze_request("Build a 5 pages website.")
        q_pg = next((c for c in session.clarifications if c.slot_id == "page_count"), None)
        updated, _, _ = self.ai_service.resolve_reply(
            session=session,
            slot_id="page_count",
            client_reply="Actually make it 12 pages instead.",
            question_id=q_pg.question_id if q_pg else None,
            clarification_question=q_pg.question if q_pg else None,
            evaluation_mode="interactive",
        )
        ev = updated.latest_reply_evaluation
        self.assertEqual(ev["evaluation_outcome"], "unclear")
        self.assertIn("contradictory", ev["detected_issues"])
        self.assertFalse(ev["scope_updated"])
        self.assertIn("conflict", ev["follow_up_question"].lower())
        self.assertIn("conflict", ev["next_action"].lower())

    def test_repeated_question_avoidance_across_successive_offtopic_turns(self):
        s = self.fallback_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        asked_sequence = []
        for off_topic in ("Thanks, sounds good!", "How is everyone doing today?", "Sunny weather in the city!"):
            q = next(c for c in s.clarifications if c.slot_id == "deadline")
            asked_sequence.append(q.question.strip().lower())
            s, _, _ = self.fallback_service.resolve_reply(
                session=s,
                slot_id="deadline",
                client_reply=off_topic,
                question_id=q.question_id,
                clarification_question=q.question,
                evaluation_mode="interactive",
            )
            ev = s.latest_reply_evaluation
            self.assertEqual(ev["evaluation_outcome"], "unanswered")
            self.assertIn("irrelevant", ev["detected_issues"])
            next_q = ev["follow_up_question"].strip().lower()
            self.assertNotIn(next_q, asked_sequence)
        final_q = next(c for c in s.clarifications if c.slot_id == "deadline")
        self.assertGreaterEqual(len(final_q.asked_questions), 4)
        self.assertEqual(len(final_q.asked_questions), len(set(q.strip().lower() for q in final_q.asked_questions)))

    def test_unsupported_evidence_rejected_even_in_clarification_flow(self):
        session = self.ai_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        q_feat = next(c for c in session.clarifications if c.slot_id == "required_features")
        updated, reply_verified, reply_rejected = self.ai_service.resolve_reply(
            session=session,
            slot_id="required_features",
            client_reply="Still checking with team about hallucinated features.",
            question_id=q_feat.question_id,
            clarification_question=q_feat.question,
            evaluation_mode="interactive",
        )
        self.assertEqual(reply_verified, [])
        self.assertEqual(len(reply_rejected), 1)
        slot = next(s for s in updated.slots if s.slot_id == "required_features")
        self.assertNotEqual(slot.status, RequirementStatus.CONFIRMED)
        self.assertFalse(updated.latest_reply_evaluation["scope_updated"])

    def test_gemini_failure_falls_back_conservatively_with_adaptive_follow_up(self):
        svc = AnalysisService(
            settings=Settings(gemini_api_key="dummy"),
            ai_provider=_FailingAIProvider(AITimeoutError("Simulated timeout")),
        )
        session = self.fallback_service.analyze_request("Build a modern, mobile-friendly website quickly.")
        q_page = next(c for c in session.clarifications if c.slot_id == "page_count")
        updated, _, _ = svc.resolve_reply(
            session=session,
            slot_id="page_count",
            client_reply="We need 5 pages: Home, About, Services, Work, Contact.",
            question_id=q_page.question_id,
            clarification_question=q_page.question,
            evaluation_mode="interactive",
        )
        self.assertTrue(updated.ai_fallback_mode)
        self.assertIn("Fallback mode active", updated.ai_status_message)
        slot = next(s for s in updated.slots if s.slot_id == "page_count")
        self.assertNotEqual(slot.status, RequirementStatus.CONFIRMED)
        ev = updated.latest_reply_evaluation
        self.assertFalse(ev["scope_updated"])
        self.assertTrue(ev["follow_up_question"])
        self.assertTrue(ev["next_action"])

    def test_gemini_follow_up_parsed_and_multiturn_http_roundtrip(self):
        from app.stdlib_server import ParallaxHTTPHandler

        # 1. Verify GeminiProvider.evaluate_clarification_reply parses optional follow_up_question
        provider = GeminiProvider(Settings(gemini_api_key="test-key"))
        reply_text = "Maybe launch in Q3 depending on budget."

        def fake_call(_sys, user_prompt):
            data = json.loads(user_prompt)
            self.assertIn("clarification_question", data)
            return {
                "conflicts_with_original": False,
                "contradiction_reason": None,
                "addresses_question": True,
                "is_complete": False,
                "addressed_aspects": ["Target quarter Q3 mentioned"],
                "missing_aspects": ["Confirm fixed launch calendar date"],
                "follow_up_question": "What exact calendar date in Q3 should we set as the target launch date?",
                "spans": [],
                "candidates": [],
            }

        slot_def = slots_by_id(load_decision_slots())["deadline"]
        with patch.object(provider, "_call_gemini_json", side_effect=fake_call):
            out = provider.evaluate_clarification_reply(
                original_request="Need website.",
                clarification_question=slot_def.clarification_question,
                client_reply=reply_text,
                slot=slot_def,
                existing_spans=[],
            )
            self.assertEqual(
                out.ai_follow_up_question,
                "What exact calendar date in Q3 should we set as the target launch date?",
            )

        # 2. Verify live HTTP server multi-turn partial -> adaptive follow-up contract
        server = ThreadingHTTPServer(("127.0.0.1", 0), ParallaxHTTPHandler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()

        def http_call(path: str, payload: dict):
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}{path}",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))

        try:
            st_a, analyzed = http_call(
                "/api/v1/analyze",
                {"raw_request": "Build a modern, mobile-friendly website quickly.", "title": "MultiTurn HTTP"},
            )
            self.assertEqual(st_a, 200)
            target_q = next(
                q for q in analyzed["analysis"]["clarifications"] if q["requirementId"] == "content_responsibility"
            )
            st_r1, res1 = http_call(
                "/api/v1/resolve",
                {
                    "session": analyzed["session"],
                    "slot_id": "content_responsibility",
                    "question_id": target_q["id"],
                    "clarification_question": target_q["question"],
                    "evaluation_mode": "interactive",
                    "client_reply": "Our internal team will write the copy.",
                },
            )
            self.assertEqual(st_r1, 200)
            self.assertEqual(res1["reply_evaluation"]["evaluation_outcome"], "partially_answered")
            next_q = res1["reply_evaluation"]["follow_up_question"]
            self.assertIn("when", next_q.lower())
            updated_fe_q = next(
                q for q in res1["analysis"]["clarifications"] if q["requirementId"] == "content_responsibility"
            )
            self.assertEqual(updated_fe_q["question"], next_q)
            self.assertGreaterEqual(len(updated_fe_q["askedQuestions"]), 2)
        finally:
            server.shutdown()
            server.server_close()

    def test_dotenv_loading_and_gemini_multiturn_cumulative_confirmation(self):
        import os
        import tempfile
        from pathlib import Path
        from app import config as config_mod

        # 1. Verify _load_dotenv_if_present loads missing vars without overwriting os.environ
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_path = Path(tmpdir)
            (tmp_path / "backend" / "app").mkdir(parents=True)
            fake_cfg_file = tmp_path / "backend" / "app" / "config.py"
            fake_cfg_file.write_text("# stub", encoding="utf-8")
            (tmp_path / ".env").write_text(
                'GEMINI_API_KEY="from-dotenv-key"\nGEMINI_MODEL=gemini-4-hydrogen\n',
                encoding="utf-8",
            )
            orig_file = config_mod.__file__
            try:
                config_mod.__file__ = str(fake_cfg_file)
                with patch.dict(os.environ, {"GEMINI_MODEL": "override-model"}, clear=False):
                    os.environ.pop("GEMINI_API_KEY", None)
                    settings = config_mod.get_settings()
                    self.assertEqual(settings.gemini_api_key, "from-dotenv-key")
                    self.assertEqual(settings.gemini_model, "override-model")
                    os.environ.pop("GEMINI_API_KEY", None)
            finally:
                config_mod.__file__ = orig_file

        # 2. Verify GeminiProvider forwards asked_questions and cumulative multi-turn resolves cleanly
        provider = GeminiProvider(Settings(gemini_api_key="test-key"))
        service = AnalysisService(settings=Settings(gemini_api_key="test-key"), ai_provider=provider)
        turn = {"n": 0}
        seen_asked = []

        def fake_gemini(_sys, user_prompt):
            payload = json.loads(user_prompt)
            if "candidates" in payload:
                return {
                    "judgments": [
                        {"candidate_id": c["candidate_id"], "slot_id": c["slot_id"], "entailed": True}
                        for c in payload["candidates"]
                    ]
                }
            if "client_reply" in payload:
                seen_asked.append(list(payload.get("asked_questions") or []))
                reply = payload["client_reply"]
                turn["n"] += 1
                if turn["n"] == 1:
                    return {
                        "conflicts_with_original": False,
                        "contradiction_reason": None,
                        "addresses_question": True,
                        "is_complete": False,
                        "addressed_aspects": ["Content ownership identified"],
                        "missing_aspects": ["When the written copy will be ready"],
                        "follow_up_question": "Thanks—when will your team have the written copy ready?",
                        "spans": [
                            {
                                "span_id": "sp-1",
                                "text": reply,
                                "start_offset": 0,
                                "end_offset": len(reply),
                            }
                        ],
                        "candidates": [
                            {
                                "candidate_id": "c1",
                                "interpretation": "Client internal team will write all copy",
                                "entailed": True,
                                "supporting_span_ids": ["sp-1"],
                                "is_assumption": False,
                            }
                        ],
                    }
                # Even if Turn 2 AI conservatively flags who-will-write as still missing from isolated reply,
                # cumulative check confirms Turn 1 + Turn 2 together answer both aspects!
                return {
                    "conflicts_with_original": False,
                    "contradiction_reason": None,
                    "addresses_question": True,
                    "is_complete": False,
                    "addressed_aspects": ["Content readiness / handoff timing stated"],
                    "missing_aspects": ["Who will write or supply the copy"],
                    "follow_up_question": None,
                    "spans": [
                        {
                            "span_id": "sp-2",
                            "text": reply,
                            "start_offset": 0,
                            "end_offset": len(reply),
                        }
                    ],
                    "candidates": [
                        {
                            "candidate_id": "c2",
                            "interpretation": "Written copy will be ready by May 10",
                            "entailed": True,
                            "supporting_span_ids": ["sp-2"],
                            "is_assumption": False,
                        }
                    ],
                }
            return {"slots": []}

        with patch.object(provider, "_call_gemini_json", side_effect=fake_gemini):
            sess = service.analyze_request("Need a website.")
            s1, _, _ = service.resolve_reply(
                sess,
                "content_responsibility",
                "Our internal team will write the copy.",
                evaluation_mode="interactive",
            )
            self.assertEqual(s1.latest_reply_evaluation["evaluation_outcome"], "partially_answered")
            slot1 = next(s for s in s1.slots if s.slot_id == "content_responsibility")
            self.assertEqual(slot1.status, RequirementStatus.UNCLEAR)

            s2, _, _ = service.resolve_reply(
                s1,
                "content_responsibility",
                "All copy will be ready by May 10.",
                evaluation_mode="interactive",
            )
            self.assertEqual(s2.latest_reply_evaluation["evaluation_outcome"], "answered")
            self.assertTrue(s2.latest_reply_evaluation["scope_updated"])
            slot2 = next(s for s in s2.slots if s.slot_id == "content_responsibility")
            self.assertEqual(slot2.status, RequirementStatus.CONFIRMED)
            self.assertGreaterEqual(len(seen_asked[1]), 2)


class TestDemoAuthenticationAndRateLimiting(unittest.TestCase):
    def setUp(self) -> None:
        from app.core.demo_auth import clear_revoked_tokens, get_auth_rate_limiter

        clear_revoked_tokens()
        get_auth_rate_limiter().reset()

    @staticmethod
    def _make_scrypt_hash(password: str, salt_hex: str = "101112131415161718191a1b1c1d1e1f") -> str:
        import hashlib

        salt = bytes.fromhex(salt_hex)
        derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
        return f"scrypt${salt_hex}${derived.hex()}"

    def test_sliding_window_rate_limiter_bounds_and_resets(self):
        from app.core.rate_limit import SlidingWindowRateLimiter

        now = [100.0]
        limiter = SlidingWindowRateLimiter(clock=lambda: now[0], max_buckets=64)

        allowed1, _ = limiter.check_and_consume("ip:1", limit=2, window_seconds=30)
        allowed2, _ = limiter.check_and_consume("ip:1", limit=2, window_seconds=30)
        allowed3, retry_after = limiter.check_and_consume("ip:1", limit=2, window_seconds=30)
        self.assertTrue(allowed1)
        self.assertTrue(allowed2)
        self.assertFalse(allowed3)
        self.assertGreaterEqual(retry_after, 1)

        # Separate key succeeds cleanly; original key unlocks after window expires
        allowed_other, _ = limiter.check_and_consume("ip:2", limit=2, window_seconds=30)
        self.assertTrue(allowed_other)
        now[0] += 31.0
        allowed4, _ = limiter.check_and_consume("ip:1", limit=2, window_seconds=30)
        self.assertTrue(allowed4)

    def test_fail_closed_signing_key_and_scrypt_verification(self):
        from app.core.demo_auth import (
            DemoAuthError,
            issue_demo_token,
            verify_demo_credentials,
            verify_demo_token,
        )

        missing_settings = Settings(
            demo_auth_signing_key="",
            demo_account_email="judge@parallax.example",
            demo_account_password_hash=self._make_scrypt_hash("JudgePass!2026"),
        )
        self.assertFalse(missing_settings.demo_auth_configured)
        self.assertFalse(missing_settings.credential_login_enabled)
        with self.assertRaises(DemoAuthError) as ctx:
            issue_demo_token(missing_settings)
        self.assertEqual(ctx.exception.status_code, 503)

        short_settings = Settings(demo_auth_signing_key="short-key")
        self.assertFalse(short_settings.demo_auth_configured)
        with self.assertRaises(DemoAuthError) as ctx2:
            verify_demo_token("abc.def", short_settings)
        self.assertEqual(ctx2.exception.status_code, 503)

        valid_settings = Settings(
            demo_auth_signing_key="stable-signing-secret-with-more-than-32-characters",
            demo_account_email="judge@parallax.example",
            demo_account_password_hash=self._make_scrypt_hash("JudgePass!2026"),
        )
        self.assertTrue(verify_demo_credentials("JUDGE@parallax.example", "JudgePass!2026", valid_settings))
        self.assertFalse(verify_demo_credentials("judge@parallax.example", "WrongPass", valid_settings))

    def test_stdlib_server_auth_end_to_end_and_normal_route_isolation(self):
        import os
        from app.stdlib_server import ParallaxHTTPHandler

        server = ThreadingHTTPServer(("127.0.0.1", 0), ParallaxHTTPHandler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()

        def http_call(method: str, path: str, body=None, headers=None):
            data = None if body is None else json.dumps(body).encode("utf-8")
            req_headers = dict(headers or {})
            if body is not None:
                req_headers.setdefault("Content-Type", "application/json")
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}{path}",
                data=data,
                headers=req_headers,
                method=method,
            )
            try:
                with urllib.request.urlopen(req, timeout=5) as resp:
                    raw = resp.read().decode("utf-8")
                    return resp.status, dict(resp.headers.items()), (json.loads(raw) if raw else {})
            except urllib.error.HTTPError as exc:
                raw = exc.read().decode("utf-8")
                return exc.code, dict(exc.headers.items()), (json.loads(raw) if raw else {})

        try:
            # 1. Fail closed (503) when signing key & credentials are not configured
            with patch.dict(
                os.environ,
                {
                    "DEMO_AUTH_SIGNING_KEY": "",
                    "DEMO_ACCOUNT_EMAIL": "",
                    "DEMO_ACCOUNT_PASSWORD": "",
                    "DEMO_ACCOUNT_PASSWORD_HASH": "",
                    "ALLOW_PUBLIC_DEMO_SESSION": "false",
                },
                clear=False,
            ):
                st_status, _, body_status = http_call("GET", "/api/v1/auth/status")
                self.assertEqual(st_status, 200)
                self.assertFalse(body_status["demo_auth_configured"])
                self.assertFalse(body_status["credential_login_enabled"])

                st_login_unconf, _, _ = http_call(
                    "POST",
                    "/api/v1/auth/login",
                    {"email": "judge@parallax.example", "password": "test"},
                )
                self.assertEqual(st_login_unconf, 503)

            # 2. Configure signing key + hashed credentials, temporary session disabled by default
            env_cfg = {
                "DEMO_AUTH_SIGNING_KEY": "stable-production-signing-key-min-32-chars",
                "DEMO_ACCOUNT_EMAIL": "judge@parallax.example",
                "DEMO_ACCOUNT_PASSWORD_HASH": self._make_scrypt_hash("JudgeSecret#2026"),
                "ALLOW_PUBLIC_DEMO_SESSION": "false",
                "DEMO_SESSION_TTL_SECONDS": "3600",
                "DEMO_AUTH_RATE_LIMIT_MAX": "3",
                "DEMO_AUTH_RATE_LIMIT_WINDOW_SECONDS": "60",
                "CORS_ORIGINS": "*,http://localhost:3000",
            }
            with patch.dict(os.environ, env_cfg, clear=False):
                # Disabled temporary session returns 403
                st_temp_off, _, _ = http_call("POST", "/api/v1/auth/demo-session", {})
                self.assertEqual(st_temp_off, 403)

                # Non-wildcard CORS enforced on auth routes even when CORS_ORIGINS includes "*"
                st_opt, opt_headers, _ = http_call(
                    "OPTIONS",
                    "/api/v1/auth/login",
                    headers={"Origin": "https://untrusted.example"},
                )
                self.assertEqual(st_opt, 204)
                self.assertNotEqual(opt_headers.get("Access-Control-Allow-Origin"), "*")

                # Wrong password -> 401 (consumes 1 rate-limit attempt)
                st_bad, _, _ = http_call(
                    "POST",
                    "/api/v1/auth/login",
                    {"email": "judge@parallax.example", "password": "wrong"},
                )
                self.assertEqual(st_bad, 401)

                # Valid pre-created demo login -> 200 (attempt 2)
                st_ok, ok_headers, login_body = http_call(
                    "POST",
                    "/api/v1/auth/login",
                    {"email": "judge@parallax.example", "password": "JudgeSecret#2026"},
                )
                self.assertEqual(st_ok, 200)
                self.assertEqual(ok_headers.get("Cache-Control"), "no-store")
                token = login_body["access_token"]
                self.assertEqual(login_body["session"]["role"], "demo_judge")
                self.assertFalse(login_body["session"]["is_admin"])
                self.assertEqual(login_body["session"]["auth_mode"], "credentialed")

                auth_hdr = {"Authorization": f"Bearer {token}"}

                # Protected endpoints succeed with valid Bearer token
                st_sess, _, sess_body = http_call("GET", "/api/v1/auth/session", headers=auth_hdr)
                self.assertEqual(st_sess, 200)
                self.assertTrue(sess_body["authenticated"])

                st_ws, _, ws_body = http_call("GET", "/api/v1/auth/demo-workspace", headers=auth_hdr)
                self.assertEqual(st_ws, 200)
                self.assertEqual(ws_body["analysis"]["id"], "demo-acct-northstar")
                self.assertEqual(ws_body["ai_provider"], "predefined-demo-fixture")

                # Privilege escalation to admin-check denied with 403
                st_adm, _, _ = http_call("GET", "/api/v1/auth/admin-check", headers=auth_hdr)
                self.assertEqual(st_adm, 403)

                # Rate limit triggers after 3rd login attempt -> 429 with Retry-After
                http_call(
                    "POST",
                    "/api/v1/auth/login",
                    {"email": "judge@parallax.example", "password": "wrong-2"},
                )
                st_429, hdr_429, _ = http_call(
                    "POST",
                    "/api/v1/auth/login",
                    {"email": "judge@parallax.example", "password": "JudgeSecret#2026"},
                )
                self.assertEqual(st_429, 429)
                self.assertGreaterEqual(int(hdr_429.get("Retry-After", "0")), 1)

                # Logout revokes active session immediately (even with empty body)
                st_out, _, out_body = http_call("POST", "/api/v1/auth/logout", headers=auth_hdr)
                self.assertEqual(st_out, 200)
                self.assertEqual(out_body["status"], "logged_out")

                # Post-logout reuse fails closed (401) everywhere
                st_after_sess, _, _ = http_call("GET", "/api/v1/auth/session", headers=auth_hdr)
                self.assertEqual(st_after_sess, 401)
                st_after_ws, _, _ = http_call("GET", "/api/v1/auth/demo-workspace", headers=auth_hdr)
                self.assertEqual(st_after_ws, 401)
                st_revoked_analyze, _, _ = http_call(
                    "POST",
                    "/api/v1/analyze",
                    {"raw_request": "Build a modern 5-page mobile-friendly website quickly."},
                    headers=auth_hdr,
                )
                self.assertEqual(st_revoked_analyze, 401)

                # Normal unauthenticated user workflow remains completely intact
                st_anon_analyze, _, anon_body = http_call(
                    "POST",
                    "/api/v1/analyze",
                    {"raw_request": "Build a modern 5-page mobile-friendly website quickly."},
                )
                self.assertEqual(st_anon_analyze, 200)
                self.assertEqual(len(anon_body["analysis"]["requirements"]), 15)
        finally:
            server.shutdown()
            server.server_close()

    def test_dotenv_empty_shadowing_and_app_url_cors_normalization(self):
        import hashlib
        import os
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        from app.core.demo_auth import _verify_password_hash
        import app.config as cfg_mod

        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            (root / "backend" / "app").mkdir(parents=True)
            fake_cfg_file = root / "backend" / "app" / "config.py"
            fake_cfg_file.write_text("# test marker", encoding="utf-8")
            (root / ".env").write_text(
                'DEMO_AUTH_SIGNING_KEY="loaded-from-dotenv-over-empty-env-var-32plus"\n'
                'DEMO_ACCOUNT_EMAIL=judge@dotenv.example\n',
                encoding="utf-8",
            )
            with patch.object(cfg_mod, "__file__", str(fake_cfg_file)), patch.dict(
                os.environ,
                {
                    "DEMO_AUTH_SIGNING_KEY": "",
                    "DEMO_ACCOUNT_EMAIL": "",
                    "APP_URL": "https://ais-dev-example.run.app/",
                    "CORS_ORIGINS": "",
                },
                clear=False,
            ):
                settings = cfg_mod.get_settings()
                self.assertEqual(
                    settings.demo_auth_signing_key,
                    "loaded-from-dotenv-over-empty-env-var-32plus",
                )
                self.assertEqual(settings.demo_account_email, "judge@dotenv.example")
                self.assertIn("https://ais-dev-example.run.app", settings.cors_origins)

        salt = b"0123456789abcdef"
        dk = hashlib.scrypt(b"JudgePass#2026", salt=salt, n=16384, r=8, p=1, dklen=32)
        six_part = f"scrypt$16384$8$1${salt.hex()}${dk.hex()}"
        self.assertTrue(_verify_password_hash("JudgePass#2026", six_part))
        self.assertFalse(_verify_password_hash("WrongPass", six_part))


if __name__ == "__main__":
    unittest.main(verbosity=2)
