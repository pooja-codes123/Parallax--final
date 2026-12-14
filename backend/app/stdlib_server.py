"""Zero-dependency Python 3.11 HTTP server entrypoint for environments without FastAPI/Uvicorn.

Routes HTTP requests directly into the production PARALLAX services
(AnalysisService, GeminiProvider, brief_service, and serializer) with identical
input validation, CORS headers, and JSON contracts as FastAPI (`app.main:app`).
"""

from __future__ import annotations

import json
import sys
import threading
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Tuple

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import Settings, get_settings
from app.core.demo_auth import (
    DemoAuthError,
    authenticate_demo_request,
    build_auth_status_payload,
    build_predefined_demo_workspace,
    get_auth_rate_limiter,
    issue_demo_token,
    resolve_client_ip,
    revoke_demo_token,
    validate_optional_bearer_header,
    verify_demo_credentials,
)
from app.domain.models import DeliverableItem, RequirementStatus
from app.services.analysis_service import AnalysisService
from app.services.brief_service import generate_project_brief
from app.services.gemini_provider import GeminiProvider
from app.services.serializer import (
    compute_summary_counts,
    hydrate_session_from_payload,
    serialize_analyze_response,
    serialize_brief_response,
    serialize_clarification,
    serialize_priority_item,
    serialize_rejected_span,
    serialize_session_state,
    serialize_slot,
    serialize_span,
    session_to_frontend_analysis,
)


_SERVICE_LOCK = threading.Lock()
_CACHED_SERVICE_KEY: Tuple[Any, ...] | None = None
_CACHED_SERVICE: AnalysisService | None = None


def _get_cached_service(settings: Settings) -> AnalysisService:
    global _CACHED_SERVICE_KEY, _CACHED_SERVICE
    key = (
        settings.gemini_api_key,
        settings.gemini_model,
        settings.ai_timeout_seconds,
        settings.decision_slots_config_path,
        settings.vague_terms_config_path,
    )
    with _SERVICE_LOCK:
        if _CACHED_SERVICE is None or _CACHED_SERVICE_KEY != key:
            _CACHED_SERVICE = AnalysisService(
                settings=settings,
                ai_provider=GeminiProvider(settings),
            )
            _CACHED_SERVICE_KEY = key
        return _CACHED_SERVICE


def _validate_analyze_payload(body: Dict[str, Any], settings: Settings) -> Tuple[str, str | None, str | None]:
    if not isinstance(body, dict):
        raise ValueError("Request body must be a JSON object.")
    raw = body.get("raw_request")
    if raw is None:
        raw = body.get("rawRequest")
    if not isinstance(raw, str):
        raise ValueError("Field 'raw_request' is required and must be a string.")
    trimmed = raw.strip()
    if not trimmed:
        raise ValueError("Client request text cannot be empty.")
    if len(trimmed) < 10:
        raise ValueError("Client request must contain at least 10 characters.")
    if len(trimmed) > settings.max_request_chars:
        raise ValueError(f"Client request exceeds maximum length of {settings.max_request_chars} characters.")

    title = body.get("title")
    client_name = body.get("client_name") or body.get("clientName")
    return trimmed, str(title) if title else None, str(client_name) if client_name else None


def _validate_resolve_payload(
    body: Dict[str, Any], settings: Settings
) -> Tuple[Dict[str, Any], str, str, str | None, str | None, str | None, str]:
    if not isinstance(body, dict):
        raise ValueError("Request body must be a JSON object.")
    session_data = body.get("session") or body.get("analysis")
    if not isinstance(session_data, dict):
        raise ValueError("Stateless resolve requires existing session or analysis data.")
    slot_id = body.get("slot_id") or body.get("requirementId")
    if not isinstance(slot_id, str) or not slot_id.strip():
        raise ValueError("Field 'slot_id' (or 'requirementId') is required.")
    client_reply = body.get("client_reply")
    if client_reply is None:
        client_reply = body.get("replyText", "")
    if not isinstance(client_reply, str):
        raise ValueError("Field 'client_reply' must be a string.")
    if len(client_reply) > settings.max_reply_chars:
        raise ValueError(f"Client reply exceeds maximum length of {settings.max_reply_chars} characters.")
    working_assumption = body.get("working_assumption") or body.get("workingAssumption")
    if working_assumption is not None and not isinstance(working_assumption, str):
        raise ValueError("Field 'working_assumption' must be a string.")
    if not client_reply.strip() and not (working_assumption and working_assumption.strip()):
        raise ValueError("Provide either a client reply or a working assumption.")
    question_id = body.get("question_id") or body.get("questionId")
    clarification_question = body.get("clarification_question") or body.get("clarificationQuestion")
    evaluation_mode = body.get("evaluation_mode") or body.get("evaluationMode") or "legacy"
    return (
        session_data,
        slot_id.strip(),
        client_reply,
        working_assumption,
        str(question_id).strip() if isinstance(question_id, str) and question_id.strip() else None,
        str(clarification_question).strip()
        if isinstance(clarification_question, str) and clarification_question.strip()
        else None,
        str(evaluation_mode).strip() if isinstance(evaluation_mode, str) and evaluation_mode.strip() else "legacy",
    )


class ParallaxHTTPHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        # Never log request bodies or raw client text
        return

    def _is_auth_route(self) -> bool:
        path = self.path.split("?", 1)[0]
        return path.startswith("/api/v1/auth/")

    def _send_cors_headers(self, is_auth_route: bool = False) -> None:
        settings = get_settings()
        origin = self.headers.get("Origin", "").strip().rstrip("/")
        explicit_origins = [item for item in settings.cors_origins if item != "*"]
        if is_auth_route:
            if origin and origin in explicit_origins:
                self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        elif "*" in settings.cors_origins:
            self.send_header("Access-Control-Allow-Origin", "*")
        elif origin and origin in settings.cors_origins:
            self.send_header("Access-Control-Allow-Origin", origin)
        elif explicit_origins:
            self.send_header("Access-Control-Allow-Origin", explicit_origins[0])
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _send_json(
        self,
        status_code: int,
        payload: Any,
        extra_headers: Dict[str, str] | None = None,
    ) -> None:
        is_auth_route = self._is_auth_route()
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        if is_auth_route:
            self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self._send_cors_headers(is_auth_route=is_auth_route)
        self.end_headers()
        self.wfile.write(raw)

    def _send_html(self, status_code: int, html: str) -> None:
        raw = html.encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self._send_cors_headers(is_auth_route=False)
        self.end_headers()
        self.wfile.write(raw)

    def _read_chunked_body(self, max_bytes: int) -> bytes:
        chunks: list[bytes] = []
        total = 0
        while True:
            size_line = self.rfile.readline(128)
            if not size_line:
                raise ValueError("Incomplete chunked request body.")
            size_str = size_line.split(b";", 1)[0].strip()
            if not size_str:
                raise ValueError("Invalid chunk size in request body.")
            chunk_len = int(size_str, 16)
            if chunk_len == 0:
                while True:
                    trailer = self.rfile.readline(256)
                    if not trailer or trailer in (b"\r\n", b"\n"):
                        break
                break
            total += chunk_len
            if total > max_bytes:
                raise ValueError("Payload too large.")
            data = self.rfile.read(chunk_len)
            if len(data) != chunk_len:
                raise ValueError("Truncated chunked request body.")
            chunks.append(data)
            crlf = self.rfile.readline(4)
            if crlf not in (b"\r\n", b"\n"):
                raise ValueError("Malformed chunk terminator in request body.")
        return b"".join(chunks)

    def _read_json_body(self) -> Dict[str, Any]:
        max_bytes = 256 * 1024
        transfer_encoding = self.headers.get("Transfer-Encoding", "").lower()
        if "chunked" in transfer_encoding:
            raw_bytes = self._read_chunked_body(max_bytes)
            if not raw_bytes:
                raise ValueError("Empty request body.")
            raw = raw_bytes.decode("utf-8")
        else:
            content_len = int(self.headers.get("Content-Length", "0"))
            if content_len <= 0:
                raise ValueError("Empty request body.")
            if content_len > max_bytes:
                raise ValueError("Payload too large.")
            raw = self.rfile.read(content_len).decode("utf-8")
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError("JSON body must be an object.")
        return parsed

    def _drain_optional_body(self) -> None:
        try:
            content_len = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.close_connection = True
            return
        if content_len <= 0:
            return
        if content_len <= 16384:
            self.rfile.read(content_len)
        else:
            self.close_connection = True

    def _enforce_auth_rate_limit(self, settings: Settings, bucket_prefix: str) -> bool:
        remote_addr = self.client_address[0] if self.client_address else None
        forwarded_for = self.headers.get("X-Forwarded-For")
        client_ip = resolve_client_ip(remote_addr, forwarded_for, settings)
        allowed, retry_after = get_auth_rate_limiter().check_and_consume(
            key=f"{bucket_prefix}:{client_ip}",
            limit=settings.demo_auth_rate_limit_max,
            window_seconds=settings.demo_auth_rate_limit_window_seconds,
        )
        if not allowed:
            self._send_json(
                429,
                {"detail": "Too many demo authentication attempts. Please retry later."},
                extra_headers={"Retry-After": str(retry_after)},
            )
            return False
        return True

    def do_OPTIONS(self) -> None:
        is_auth_route = self._is_auth_route()
        self.send_response(204)
        self.send_header("Content-Length", "0")
        if is_auth_route:
            self.send_header("Cache-Control", "no-store")
        self._send_cors_headers(is_auth_route=is_auth_route)
        self.end_headers()

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        settings = get_settings()

        if path == "/health":
            configured = settings.gemini_configured
            self._send_json(
                200,
                {
                    "status": "ok",
                    "mode": "api",
                    "api_version": settings.api_version,
                    "ai_provider": f"gemini:{settings.gemini_model}" if configured else "conservative-fallback",
                    "ai_configured": configured,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "message": (
                        "PARALLAX backend ready with Gemini API key configured."
                        if configured
                        else "PARALLAX backend ready (Gemini API key not configured; fallback mode active)."
                    ),
                },
            )
            return

        if path == "/api/v1/auth/status":
            self._send_json(200, build_auth_status_payload(settings))
            return

        if path == "/api/v1/auth/session":
            try:
                claims = authenticate_demo_request(
                    authorization_header=self.headers.get("Authorization"),
                    settings=settings,
                    required_permission="demo:read",
                )
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
                return
            self._send_json(
                200,
                {
                    "authenticated": True,
                    "session": {
                        "sub": claims["sub"],
                        "email": claims["email"],
                        "role": claims["role"],
                        "is_admin": False,
                        "permissions": list(claims["permissions"]),
                        "auth_mode": claims["auth_mode"],
                        "iat": claims["iat"],
                        "exp": claims["exp"],
                    },
                },
            )
            return

        if path == "/api/v1/auth/demo-workspace":
            try:
                authenticate_demo_request(
                    authorization_header=self.headers.get("Authorization"),
                    settings=settings,
                    required_permission="demo:read",
                )
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
                return
            self._send_json(200, build_predefined_demo_workspace())
            return

        if path == "/api/v1/auth/admin-check":
            try:
                authenticate_demo_request(
                    authorization_header=self.headers.get("Authorization"),
                    settings=settings,
                    required_permission="admin:access",
                )
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
                return
            self._send_json(200, {"admin": True})
            return

        if path == "/openapi.json":
            self._send_json(
                200,
                {
                    "openapi": "3.1.0",
                    "info": {
                        "title": "PARALLAX Scope Intelligence API",
                        "version": settings.api_version,
                    },
                    "paths": {
                        "/health": {"get": {"summary": "Health Check"}},
                        "/api/v1/analyze": {"post": {"summary": "Analyze Client Request"}},
                        "/api/v1/resolve": {"post": {"summary": "Resolve Client Reply"}},
                        "/api/v1/brief": {"post": {"summary": "Generate Project Brief"}},
                        "/api/v1/auth/status": {"get": {"summary": "Demo Auth Configuration Status"}},
                        "/api/v1/auth/login": {"post": {"summary": "Sign In To Pre-Created Demo Account"}},
                        "/api/v1/auth/demo-session": {"post": {"summary": "Start Optional Temporary Demo Session"}},
                        "/api/v1/auth/session": {"get": {"summary": "Validate Active Demo Session"}},
                        "/api/v1/auth/logout": {"post": {"summary": "Revoke Active Demo Session"}},
                        "/api/v1/auth/demo-workspace": {"get": {"summary": "Load Predefined Demo Workspace"}},
                        "/api/v1/auth/admin-check": {"get": {"summary": "Verify Demo Judge Privilege Restriction"}},
                    },
                },
            )
            return

        if path == "/docs":
            self._send_html(
                200,
                "<!doctype html><html><head><title>PARALLAX API Docs</title></head>"
                "<body><h1>PARALLAX Scope Intelligence API</h1>"
                "<ul><li>GET /health</li><li>POST /api/v1/analyze</li>"
                "<li>POST /api/v1/resolve</li><li>POST /api/v1/brief</li>"
                "<li>GET /api/v1/auth/status</li><li>POST /api/v1/auth/login</li>"
                "<li>GET /api/v1/auth/session</li><li>POST /api/v1/auth/logout</li>"
                "<li>GET /openapi.json</li></ul></body></html>",
            )
            return

        self._send_json(404, {"detail": "Not Found"})

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0]
        settings = get_settings()

        if path == "/api/v1/auth/demo-session":
            self._drain_optional_body()
            if not settings.demo_auth_configured:
                self._send_json(
                    503,
                    {"detail": "Demo authentication signing key is missing or below 32 characters."},
                )
                return
            if not settings.allow_public_demo_session:
                self._send_json(
                    403,
                    {"detail": "Public temporary demo session is disabled on this server."},
                )
                return
            if not self._enforce_auth_rate_limit(settings, "demo-session"):
                return
            try:
                self._send_json(200, issue_demo_token(settings, auth_mode="temporary_session"))
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
            return

        if path == "/api/v1/auth/logout":
            self._drain_optional_body()
            try:
                claims = authenticate_demo_request(
                    authorization_header=self.headers.get("Authorization"),
                    settings=settings,
                    required_permission="demo:read",
                )
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
                return
            revoke_demo_token(str(claims["jti"]), int(claims["exp"]))
            self._send_json(200, {"status": "logged_out"})
            return

        try:
            body = self._read_json_body()
        except (json.JSONDecodeError, ValueError) as exc:
            self._send_json(422, {"detail": str(exc)})
            return

        if path == "/api/v1/auth/login":
            if not settings.credential_login_enabled:
                self._send_json(
                    503,
                    {
                        "detail": "Pre-created demo account login is unavailable because server auth configuration is incomplete."
                    },
                )
                return
            if not self._enforce_auth_rate_limit(settings, "login"):
                return
            raw_email = body.get("email")
            raw_password = body.get("password")
            if (
                not isinstance(raw_email, str)
                or not raw_email.strip()
                or not isinstance(raw_password, str)
                or not raw_password
            ):
                self._send_json(422, {"detail": "Fields 'email' and 'password' are required."})
                return
            try:
                valid = verify_demo_credentials(raw_email, raw_password, settings)
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
                return
            if not valid:
                self._send_json(
                    401,
                    {"detail": "Invalid demo account credentials."},
                    extra_headers={"WWW-Authenticate": "Bearer"},
                )
                return
            try:
                self._send_json(200, issue_demo_token(settings, auth_mode="credentialed"))
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
            return

        service = _get_cached_service(settings)

        if path == "/api/v1/analyze":
            try:
                validate_optional_bearer_header(
                    authorization_header=self.headers.get("Authorization"),
                    settings=settings,
                    required_permission="demo:analyze",
                )
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
                return
            try:
                raw_request, title, client_name = _validate_analyze_payload(body, settings)
                session = service.analyze_request(
                    raw_request=raw_request,
                    title=title,
                    client_name=client_name,
                )
                self._send_json(200, serialize_analyze_response(session))
            except ValueError as exc:
                self._send_json(422, {"detail": str(exc)})
            except Exception:  # noqa: BLE001
                self._send_json(500, {"detail": "An internal processing error occurred."})
            return

        if path == "/api/v1/resolve":
            try:
                validate_optional_bearer_header(
                    authorization_header=self.headers.get("Authorization"),
                    settings=settings,
                    required_permission="demo:resolve",
                )
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
                return
            try:
                (
                    session_data,
                    slot_id,
                    client_reply,
                    working_assumption,
                    question_id,
                    clarification_question,
                    evaluation_mode,
                ) = _validate_resolve_payload(body, settings)
                session = hydrate_session_from_payload(session_data, service)
                prior_slot = next((s for s in session.slots if s.slot_id == slot_id), None)
                if prior_slot is None:
                    self._send_json(404, {"detail": f"Decision slot '{slot_id}' was not found in session."})
                    return

                updated_session, reply_verified, reply_rejected = service.resolve_reply(
                    session=session,
                    slot_id=slot_id,
                    client_reply=client_reply,
                    working_assumption=working_assumption,
                    question_id=question_id,
                    clarification_question=clarification_question,
                    evaluation_mode=evaluation_mode,
                )
                updated_slot = next(s for s in updated_session.slots if s.slot_id == slot_id)
                vague_phrase = updated_slot.vague_terms[0].phrase if updated_slot.vague_terms else None
                extracted_evidence = (
                    reply_verified[0].text
                    if reply_verified
                    else (updated_slot.verified_spans[0].text if updated_slot.verified_spans else None)
                )
                self._send_json(
                    200,
                    {
                        "source": "api",
                        "requirementId": updated_slot.slot_id,
                        "previousStatus": prior_slot.status.value,
                        "proposedStatus": updated_slot.status.value,
                        "extractedEvidence": extracted_evidence,
                        "vagueTerm": vague_phrase,
                        "explanation": updated_slot.reason_for_classification,
                        "canConfirm": updated_slot.status == RequirementStatus.CONFIRMED,
                        "verified_reply_evidence": [serialize_span(sp) for sp in reply_verified],
                        "rejected_reply_evidence": [serialize_rejected_span(r) for r in reply_rejected],
                        "updated_slots": [serialize_slot(s) for s in updated_session.slots],
                        "updated_statuses": {s.slot_id: s.status.value for s in updated_session.slots},
                        "updated_priority_ranking": [
                            serialize_priority_item(p) for p in updated_session.priority_ranking
                        ],
                        "updated_clarification_questions": [
                            serialize_clarification(q) for q in updated_session.clarifications
                        ],
                        "updated_workflow_state": {
                            q.slot_id: q.workflow_status.value for q in updated_session.clarifications
                        },
                        "working_assumptions": list(updated_session.working_assumptions),
                        "summary_counts": compute_summary_counts(updated_session.slots),
                        "ai_fallback_mode": updated_session.ai_fallback_mode,
                        "ai_status_message": updated_session.ai_status_message,
                        "reply_evaluation": updated_session.latest_reply_evaluation,
                        "reply_history": list(updated_session.client_replies),
                        "scope_validation": updated_session.scope_validation,
                        "session": serialize_session_state(updated_session),
                        "analysis": session_to_frontend_analysis(updated_session),
                    },
                )
            except ValueError as exc:
                self._send_json(422, {"detail": str(exc)})
            except Exception:  # noqa: BLE001
                self._send_json(500, {"detail": "An internal processing error occurred."})
            return

        if path == "/api/v1/brief":
            try:
                validate_optional_bearer_header(
                    authorization_header=self.headers.get("Authorization"),
                    settings=settings,
                    required_permission="demo:brief",
                )
            except DemoAuthError as exc:
                self._send_json(exc.status_code, {"detail": exc.detail}, extra_headers=exc.headers)
                return
            try:
                session_data = body.get("session") or body.get("analysis")
                if not isinstance(session_data, dict):
                    raise ValueError("Field 'session' (or 'analysis') is required.")
                session = hydrate_session_from_payload(session_data, service)
                edited_overview = (
                    body.get("edited_overview")
                    if "edited_overview" in body
                    else body.get("overview")
                )
                raw_delivs = (
                    body.get("edited_deliverables")
                    if "edited_deliverables" in body
                    else body.get("deliverables")
                )
                edited_deliverables = None
                if isinstance(raw_delivs, list):
                    edited_deliverables = [
                        DeliverableItem(
                            deliverable_id=str(d.get("deliverable_id") or d.get("id") or f"del-{idx}"),
                            text=str(d["text"]),
                            completed=bool(d.get("completed", False) or d.get("status") == "Completed"),
                            linked_slot_id=str(d.get("linked_slot_id") or d.get("linkedRequirementId") or ""),
                            verified_evidence=str(d.get("verified_evidence", "")),
                            name=str(d.get("name") or ""),
                            description=str(d.get("description") or ""),
                            related_requirement=str(
                                d.get("related_requirement") or d.get("relatedRequirement") or ""
                            ),
                            status=(
                                "Completed"
                                if (d.get("completed", False) or d.get("status") == "Completed")
                                else (
                                    str(d["status"])
                                    if d.get("status") in ("Pending", "In Progress", "Completed")
                                    else "Pending"
                                )
                            ),
                        )
                        for idx, d in enumerate(raw_delivs, start=1)
                        if isinstance(d, dict) and d.get("text")
                    ]
                edited_assumptions = (
                    body.get("edited_working_assumptions")
                    if "edited_working_assumptions" in body
                    else body.get("workingAssumptions")
                )
                brief = generate_project_brief(
                    session=session,
                    edited_overview=str(edited_overview) if edited_overview is not None else None,
                    edited_deliverables=edited_deliverables,
                    edited_working_assumptions=(
                        [str(a) for a in edited_assumptions]
                        if isinstance(edited_assumptions, list)
                        else None
                    ),
                )
                self._send_json(200, serialize_brief_response(brief, session))
            except ValueError as exc:
                self._send_json(422, {"detail": str(exc)})
            except Exception:  # noqa: BLE001
                self._send_json(500, {"detail": "An internal processing error occurred."})
            return

        self._send_json(404, {"detail": "Not Found"})


def run_server(host: str | None = None, port: int | None = None) -> None:
    import os

    resolved_host = host or os.getenv("PARALLAX_BACKEND_HOST", "127.0.0.1")
    resolved_port = port or int(os.getenv("PARALLAX_BACKEND_PORT", "8010"))
    server = ThreadingHTTPServer((resolved_host, resolved_port), ParallaxHTTPHandler)
    print(f"PARALLAX stdlib backend listening on http://{resolved_host}:{resolved_port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    run_server()
