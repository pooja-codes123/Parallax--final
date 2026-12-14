"""FastAPI endpoint tests for pre-created Demo Account authentication, revocation, rate limits, and isolation."""

from __future__ import annotations

import hashlib
import time
from typing import Dict

from fastapi.testclient import TestClient

from app.core.demo_auth import (
    clear_revoked_tokens,
    get_auth_rate_limiter,
    issue_demo_token,
)
from app.main import create_app


def _make_scrypt_hash(password: str, salt_hex: str = "0102030405060708090a0b0c0d0e0f10") -> str:
    salt = bytes.fromhex(salt_hex)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${salt_hex}${digest.hex()}"


def _base_env(**overrides: str) -> Dict[str, str]:
    env = {
        "DEMO_AUTH_SIGNING_KEY": "a-very-stable-signing-key-at-least-32-chars",
        "DEMO_ACCOUNT_EMAIL": "judge@parallax.example",
        "DEMO_ACCOUNT_PASSWORD_HASH": _make_scrypt_hash("JudgePass!2026"),
        "ALLOW_PUBLIC_DEMO_SESSION": "false",
        "DEMO_SESSION_TTL_SECONDS": "3600",
        "DEMO_AUTH_RATE_LIMIT_MAX": "10",
        "DEMO_AUTH_RATE_LIMIT_WINDOW_SECONDS": "60",
    }
    env.update(overrides)
    return env


def test_fail_closed_when_signing_key_missing_or_short(monkeypatch):
    clear_revoked_tokens()
    get_auth_rate_limiter().reset()
    for bad_key in ("", "too-short-secret"):
        monkeypatch.setenv("DEMO_AUTH_SIGNING_KEY", bad_key)
        monkeypatch.setenv("DEMO_ACCOUNT_EMAIL", "judge@parallax.example")
        monkeypatch.setenv("DEMO_ACCOUNT_PASSWORD", "JudgePass!2026")
        client = TestClient(create_app())

        status_res = client.get("/api/v1/auth/status")
        assert status_res.status_code == 200
        assert status_res.json()["demo_auth_configured"] is False
        assert status_res.json()["credential_login_enabled"] is False

        login_res = client.post(
            "/api/v1/auth/login",
            json={"email": "judge@parallax.example", "password": "JudgePass!2026"},
        )
        assert login_res.status_code == 503

        temp_res = client.post("/api/v1/auth/demo-session")
        assert temp_res.status_code == 503

        # Normal unauthenticated health & analysis routes continue working
        assert client.get("/health").status_code == 200
        assert (
            client.post(
                "/api/v1/analyze",
                json={"raw_request": "Build a modern 5-page mobile-friendly website quickly."},
            ).status_code
            == 200
        )


def test_credentialed_demo_login_workspace_logout_and_revocation(monkeypatch):
    clear_revoked_tokens()
    get_auth_rate_limiter().reset()
    for k, v in _base_env().items():
        monkeypatch.setenv(k, v)

    client = TestClient(create_app())

    status_body = client.get("/api/v1/auth/status").json()
    assert status_body["demo_auth_configured"] is True
    assert status_body["credential_login_enabled"] is True
    assert status_body["allow_public_demo_session"] is False

    # Disabled temporary demo session must return 403 by default
    disabled_temp = client.post("/api/v1/auth/demo-session")
    assert disabled_temp.status_code == 403

    # Wrong credentials return 401
    bad_login = client.post(
        "/api/v1/auth/login",
        json={"email": "judge@parallax.example", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    # Valid credentialed login
    ok_login = client.post(
        "/api/v1/auth/login",
        json={"email": "judge@parallax.example", "password": "JudgePass!2026"},
    )
    assert ok_login.status_code == 200
    assert ok_login.headers.get("cache-control") == "no-store"
    body = ok_login.json()
    token = body["access_token"]
    assert body["session"]["role"] == "demo_judge"
    assert body["session"]["is_admin"] is False
    assert body["session"]["auth_mode"] == "credentialed"

    auth_headers = {"Authorization": f"Bearer {token}"}

    # Session check & predefined demo workspace succeed with zero AI calls
    sess_res = client.get("/api/v1/auth/session", headers=auth_headers)
    assert sess_res.status_code == 200
    assert sess_res.json()["authenticated"] is True

    ws_res = client.get("/api/v1/auth/demo-workspace", headers=auth_headers)
    assert ws_res.status_code == 200
    assert ws_res.json()["analysis"]["id"] == "demo-acct-northstar"
    assert ws_res.json()["ai_provider"] == "predefined-demo-fixture"

    # Admin privilege check returns 403
    admin_res = client.get("/api/v1/auth/admin-check", headers=auth_headers)
    assert admin_res.status_code == 403

    # Logout revokes jti immediately
    logout_res = client.post("/api/v1/auth/logout", headers=auth_headers)
    assert logout_res.status_code == 200

    assert client.get("/api/v1/auth/session", headers=auth_headers).status_code == 401
    assert client.get("/api/v1/auth/demo-workspace", headers=auth_headers).status_code == 401

    # Sending revoked token to /analyze is strictly rejected with 401, while anonymous works
    assert (
        client.post(
            "/api/v1/analyze",
            headers=auth_headers,
            json={"raw_request": "Build a modern 5-page mobile-friendly website quickly."},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/v1/analyze",
            json={"raw_request": "Build a modern 5-page mobile-friendly website quickly."},
        ).status_code
        == 200
    )


def test_optional_temp_demo_session_expiry_rate_limit_and_non_wildcard_cors(monkeypatch):
    clear_revoked_tokens()
    get_auth_rate_limiter().reset()
    for k, v in _base_env(
        ALLOW_PUBLIC_DEMO_SESSION="true",
        DEMO_AUTH_RATE_LIMIT_MAX="2",
        DEMO_AUTH_RATE_LIMIT_WINDOW_SECONDS="60",
        CORS_ORIGINS="*,http://localhost:3000",
    ).items():
        monkeypatch.setenv(k, v)

    app = create_app()
    client = TestClient(app)

    # CORS on auth route must never emit "*"
    preflight = client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert preflight.headers.get("access-control-allow-origin") != "*"

    # Rate limiter allows 2 and blocks 3rd with 429 + Retry-After
    r1 = client.post("/api/v1/auth/demo-session")
    assert r1.status_code == 200
    assert r1.json()["session"]["auth_mode"] == "temporary_session"
    r2 = client.post("/api/v1/auth/demo-session")
    assert r2.status_code == 200
    r3 = client.post("/api/v1/auth/demo-session")
    assert r3.status_code == 429
    assert int(r3.headers["retry-after"]) >= 1

    # Expired token fails closed with 401
    from app.config import get_settings

    expired = issue_demo_token(
        get_settings(),
        auth_mode="credentialed",
        now=int(time.time()) - 4000,
    )
    expired_res = client.get(
        "/api/v1/auth/session",
        headers={"Authorization": f"Bearer {expired['access_token']}"},
    )
    assert expired_res.status_code == 401
