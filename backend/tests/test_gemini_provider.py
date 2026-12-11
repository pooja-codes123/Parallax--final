"""Comprehensive GeminiProvider tests covering REST, SDK path, error modes, shuffling, and fallback."""

from __future__ import annotations

import io
import json
import random
import urllib.error
from unittest.mock import MagicMock, patch

import pytest

from app.config import Settings
from app.domain.models import DecisionSlotDefinition, EvidenceSpan, RequirementStatus, SourceType
from app.services.ai_provider import (
    AIInvalidResponseError,
    AIRateLimitError,
    AITimeoutError,
    AIUnavailableError,
)
from app.services.analysis_service import AnalysisService
from app.services.gemini_provider import GeminiProvider


class _FakeHTTPResponse:
    def __init__(self, body: dict) -> None:
        self._raw = json.dumps(body).encode("utf-8")

    def read(self) -> bytes:
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


def test_gemini_rest_success_two_pass_and_reply_flow():
    raw = "Build a modern, mobile-friendly website quickly."
    reply = "We need 5 pages: Home, About, Services, Blog, and Contact."

    pass1_extract = {
        "slots": [
            {
                "slot_id": "website_purpose",
                "has_conflicting_evidence": False,
                "spans": [{"span_id": "s1", "text": "website", "start_offset": raw.index("website") - 1, "end_offset": raw.index("website") + 6}],
                "candidates": [{"candidate_id": "c1", "interpretation": "Website requested", "entailed": True, "supporting_span_ids": ["s1"], "is_assumption": False}],
            },
            {
                "slot_id": "design_style",
                "has_conflicting_evidence": False,
                "spans": [{"span_id": "s2", "text": "modern", "start_offset": raw.index("modern"), "end_offset": raw.index("modern") + 6}],
                "candidates": [{"candidate_id": "c1", "interpretation": "Minimalist style", "entailed": True, "supporting_span_ids": ["s2"], "is_assumption": False}],
            },
        ]
    }
    pass1_reply = {
        "conflicts_with_original": False,
        "spans": [{"span_id": "r1", "text": "5 pages", "start_offset": reply.index("5 pages"), "end_offset": reply.index("5 pages") + 7}],
        "candidates": [{"candidate_id": "rc1", "interpretation": "5 pages requested", "entailed": True, "supporting_span_ids": ["r1"], "is_assumption": False}],
    }

    def fake_urlopen(req, timeout=25.0):
        del timeout
        assert req.headers.get("X-goog-api-key") == "secret-test-key"
        body = json.loads(req.data.decode("utf-8"))
        user_payload = json.loads(body["contents"][0]["parts"][0]["text"])
        if "candidates" in user_payload:
            judgments = [
                {
                    "candidate_id": c["candidate_id"],
                    "slot_id": c["slot_id"],
                    "entailed": c["slot_id"] in ("website_purpose", "page_count"),
                }
                for c in user_payload["candidates"]
            ]
            out = {"judgments": judgments}
        elif "client_reply" in user_payload:
            out = pass1_reply
        else:
            out = pass1_extract
        return _FakeHTTPResponse({"candidates": [{"content": {"parts": [{"text": json.dumps(out)}]}}]})

    provider = GeminiProvider(Settings(gemini_api_key="secret-test-key"), rng=random.Random(42))
    service = AnalysisService(settings=Settings(gemini_api_key="secret-test-key"), ai_provider=provider)

    # Force REST path to verify full REST serialization & offset re-alignment
    with patch("builtins.__import__", side_effect=lambda name, *a, **kw: (_ for _ in ()).throw(ImportError()) if name == "google" else __import__(name, *a, **kw)):
        pass

    with patch("urllib.request.urlopen", side_effect=fake_urlopen):
        with patch.object(provider, "_call_gemini_json", side_effect=provider._call_gemini_rest):
            session = service.analyze_request(raw)
            assert session.ai_fallback_mode is False
            by_id = {s.slot_id: s for s in session.slots}
            # Off-by-one span offset was aligned and confirmed
            assert by_id["website_purpose"].status == RequirementStatus.CONFIRMED
            assert by_id["design_style"].status == RequirementStatus.UNCLEAR

            updated, verified_reply, _ = service.resolve_reply(session, "page_count", reply)
            assert updated.ai_fallback_mode is False
            assert len(verified_reply) == 1
            pg = next(s for s in updated.slots if s.slot_id == "page_count")
            assert pg.status == RequirementStatus.CONFIRMED


def test_gemini_sdk_path_sets_telemetry_header_and_thinking_level():
    provider = GeminiProvider(Settings(gemini_api_key="test-key", gemini_model="gemini-4-hydrogen"))
    mock_response = MagicMock()
    mock_response.text = json.dumps({"slots": []})
    mock_client = MagicMock()
    mock_client.models.generate_content.return_value = mock_response

    with patch("google.genai.Client", return_value=mock_client) as client_cls:
        out = provider._call_gemini_json("system", "prompt")
        assert out == {"slots": []}
        assert client_cls.call_count == 1
        _, kwargs = client_cls.call_args
        assert kwargs["http_options"].headers == {"User-Agent": "aistudio-build"}
        _, gen_kwargs = mock_client.models.generate_content.call_args
        assert gen_kwargs["model"] == "gemini-4-hydrogen"
        assert gen_kwargs["config"].thinking_config is not None


def test_gemini_rest_error_codes_and_503_retry():
    provider = GeminiProvider(Settings(gemini_api_key="test-key"))

    def http_err(code: int) -> urllib.error.HTTPError:
        return urllib.error.HTTPError("https://example.com", code, "err", {}, io.BytesIO(b""))

    with patch("urllib.request.urlopen", side_effect=http_err(429)):
        with pytest.raises(AIRateLimitError):
            provider._call_gemini_rest("sys", "prompt")

    with patch("urllib.request.urlopen", side_effect=http_err(403)):
        with pytest.raises(AIUnavailableError):
            provider._call_gemini_rest("sys", "prompt")

    with patch("urllib.request.urlopen", side_effect=TimeoutError("timed out")):
        with pytest.raises(AITimeoutError):
            provider._call_gemini_rest("sys", "prompt")

    # 503 retries once and succeeds
    calls = {"n": 0}

    def retry_503(req, timeout=25.0):
        del req, timeout
        calls["n"] += 1
        if calls["n"] == 1:
            raise http_err(503)
        return _FakeHTTPResponse({"candidates": [{"content": {"parts": [{"text": '{"ok": true}'}]}}]})

    with patch("urllib.request.urlopen", side_effect=retry_503):
        with patch("time.sleep"):
            assert provider._call_gemini_rest("sys", "prompt") == {"ok": True}
            assert calls["n"] == 2


def test_gemini_invalid_json_or_missing_pass2_judgments_triggers_fallback():
    provider = GeminiProvider(Settings(gemini_api_key="test-key"))
    with pytest.raises(AIInvalidResponseError):
        provider._parse_json_dict("```json\nnot-json\n```")
    with pytest.raises(AIInvalidResponseError):
        provider._parse_json_dict("[]")

    # Pass 2 returns object without 'judgments' -> fallback with 0 Confirmed
    raw = "Build a modern, mobile-friendly website quickly."

    def bad_pass2(_sys, user_prompt):
        data = json.loads(user_prompt)
        if "candidates" in data:
            return {"wrong_key": []}
        return {
            "slots": [
                {
                    "slot_id": "website_purpose",
                    "has_conflicting_evidence": False,
                    "spans": [{"span_id": "s1", "text": "website", "start_offset": raw.index("website"), "end_offset": raw.index("website") + 7}],
                    "candidates": [{"candidate_id": "c1", "interpretation": "Website", "entailed": True, "supporting_span_ids": ["s1"], "is_assumption": False}],
                }
            ]
        }

    with patch.object(provider, "_call_gemini_json", side_effect=bad_pass2):
        service = AnalysisService(settings=Settings(gemini_api_key="test-key"), ai_provider=provider)
        session = service.analyze_request(raw)
        assert session.ai_fallback_mode is True
        assert all(s.status != RequirementStatus.CONFIRMED for s in session.slots)


def test_evaluate_reply_shuffles_pass2_candidates():
    from app.core.decision_slots import load_decision_slots, slots_by_id

    reply = "We need 5 pages and a contact form."
    slot = slots_by_id(load_decision_slots())["page_count"]

    captured_orders = []

    def run_seed(seed: int):
        captured_orders.clear()

        def fake_call(_sys, user_prompt):
            payload = json.loads(user_prompt)
            if "candidates" in payload:
                captured_orders.append([c["candidate_id"] for c in payload["candidates"]])
                return {
                    "judgments": [
                        {"candidate_id": c["candidate_id"], "slot_id": c["slot_id"], "entailed": "::0::" in c["candidate_id"]}
                        for c in payload["candidates"]
                    ]
                }
            return {
                "conflicts_with_original": False,
                "spans": [{"span_id": "r1", "text": "5 pages", "start_offset": reply.index("5 pages"), "end_offset": reply.index("5 pages") + 7}],
                "candidates": [
                    {"candidate_id": "c1", "interpretation": "5 pages", "entailed": True, "supporting_span_ids": ["r1"], "is_assumption": False},
                    {"candidate_id": "c2", "interpretation": "Contact form", "entailed": False, "supporting_span_ids": ["r1"], "is_assumption": False},
                    {"candidate_id": "c3", "interpretation": "Blog section", "entailed": False, "supporting_span_ids": ["r1"], "is_assumption": False},
                ],
            }

        provider = GeminiProvider(Settings(gemini_api_key="test-key"), rng=random.Random(seed))
        with patch.object(provider, "_call_gemini_json", side_effect=fake_call):
            out = provider.evaluate_reply("Build a website.", reply, slot, [])
        return list(captured_orders[0]), [(c.candidate_id, c.pass2_entailed) for c in out.candidates]

    order1, res1 = run_seed(42)
    order2, res2 = run_seed(7)
    assert order1 != ["page_count::0::c1", "page_count::1::c2", "page_count::2::c3"]
    assert order1 != order2
    assert res1 == [("c1", True), ("c2", False), ("c3", False)]
    assert res2 == [("c1", True), ("c2", False), ("c3", False)]


def test_invalid_or_off_schema_json_retries_once_and_recovers():
    raw = "Build a website for our dental practice."
    calls = {"extract": 0}

    def retry_extract(_sys, user_prompt):
        payload = json.loads(user_prompt)
        if "candidates" in payload:
            return {
                "judgments": [
                    {
                        "candidate_id": c["candidate_id"],
                        "slot_id": c["slot_id"],
                        "verdict": "entailed",
                    }
                    for c in payload["candidates"]
                ]
            }
        calls["extract"] += 1
        if calls["extract"] == 1:
            raise AIInvalidResponseError("Malformed JSON on first attempt")
        return {
            "slots": [
                {
                    "slot_id": "website_purpose",
                    "has_conflicting_evidence": False,
                    "spans": [{"span_id": "s1", "text": "website", "start_offset": raw.index("website"), "end_offset": raw.index("website") + 7}],
                    "candidates": [{"candidate_id": "c1", "interpretation": "Dental practice website", "verdict": "entailed", "supporting_span_ids": ["s1"], "is_assumption": False}],
                }
            ]
        }

    provider = GeminiProvider(Settings(gemini_api_key="test-key"), rng=random.Random(11))
    with patch.object(provider, "_call_gemini_json", side_effect=retry_extract):
        session = AnalysisService(Settings(gemini_api_key="test-key"), ai_provider=provider).analyze_request(raw)

    assert calls["extract"] == 2
    assert session.ai_fallback_mode is False
    by_id = {s.slot_id: s for s in session.slots}
    assert by_id["website_purpose"].status == RequirementStatus.CONFIRMED

