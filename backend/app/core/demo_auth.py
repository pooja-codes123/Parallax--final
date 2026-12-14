"""Fail-closed HMAC-SHA256 demo account authentication, revocation, and workspace fixture."""

from __future__ import annotations

import base64
import copy
import hashlib
import hmac
import json
import secrets
import threading
import time
from collections import OrderedDict
from typing import Any, Dict, List, Optional

from app.config import Settings
from app.core.rate_limit import SlidingWindowRateLimiter
from app.services.analysis_service import AnalysisService
from app.services.serializer import serialize_analyze_response

DEMO_PERMISSIONS: List[str] = [
    "demo:read",
    "demo:analyze",
    "demo:resolve",
    "demo:brief",
]

_MAX_REVOKED_TOKENS = 10_000
_REVOKED_LOCK = threading.Lock()
_REVOKED_TOKENS: "OrderedDict[str, int]" = OrderedDict()

_AUTH_RATE_LIMITER = SlidingWindowRateLimiter()

_WORKSPACE_LOCK = threading.Lock()
_CACHED_DEMO_WORKSPACE: Optional[Dict[str, Any]] = None

_DEMO_ACCOUNT_RAW_REQUEST = (
    "We need a modern, fast 6-page online storefront for Northstar Goods with Stripe checkout "
    "(cards and Apple Pay), mobile-friendly layout, and custom product filtering. "
    "User registration is mandatory for order history, though customers must also browse without registration. "
    "Hoping to launch quickly with clean branding."
)


class DemoAuthError(Exception):
    """Structured error raised for demo authentication and authorization failures."""

    def __init__(
        self,
        status_code: int,
        detail: str,
        headers: Optional[Dict[str, str]] = None,
    ) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail
        self.headers = headers or {}


def get_auth_rate_limiter() -> SlidingWindowRateLimiter:
    return _AUTH_RATE_LIMITER


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def _sha256_bytes(value: str) -> bytes:
    return hashlib.sha256(value.encode("utf-8")).digest()


def resolve_client_ip(
    remote_addr: Optional[str],
    forwarded_for: Optional[str],
    settings: Settings,
) -> str:
    if settings.trust_proxy_headers and forwarded_for:
        first_hop = forwarded_for.split(",", 1)[0].strip()
        if first_hop:
            return first_hop
    return (remote_addr or "").strip() or "unknown"


def _prune_revoked_locked(now_ts: int) -> None:
    expired_jtis = [jti for jti, exp in _REVOKED_TOKENS.items() if exp <= now_ts]
    for jti in expired_jtis:
        _REVOKED_TOKENS.pop(jti, None)
    while len(_REVOKED_TOKENS) > _MAX_REVOKED_TOKENS:
        _REVOKED_TOKENS.popitem(last=False)


def revoke_demo_token(jti: str, exp: int, now: Optional[int] = None) -> None:
    if not jti:
        return
    now_ts = int(now if now is not None else time.time())
    with _REVOKED_LOCK:
        _REVOKED_TOKENS[jti] = int(exp)
        _REVOKED_TOKENS.move_to_end(jti)
        _prune_revoked_locked(now_ts)


def is_token_revoked(jti: str, now: Optional[int] = None) -> bool:
    if not jti:
        return True
    now_ts = int(now if now is not None else time.time())
    with _REVOKED_LOCK:
        exp = _REVOKED_TOKENS.get(jti)
        if exp is None:
            return False
        if exp <= now_ts:
            _REVOKED_TOKENS.pop(jti, None)
            return False
        return True


def clear_revoked_tokens() -> None:
    with _REVOKED_LOCK:
        _REVOKED_TOKENS.clear()


def _verify_password_hash(password: str, encoded_hash: str) -> bool:
    parts = encoded_hash.strip().split("$")
    if not parts:
        return False

    scheme = parts[0]
    try:
        if scheme == "scrypt" and len(parts) == 3:
            salt = bytes.fromhex(parts[1])
            expected = bytes.fromhex(parts[2])
            derived = hashlib.scrypt(
                password.encode("utf-8"),
                salt=salt,
                n=2**14,
                r=8,
                p=1,
                dklen=len(expected),
            )
            return hmac.compare_digest(derived, expected)

        if scheme == "scrypt" and len(parts) == 6:
            n_val, r_val, p_val = int(parts[1]), int(parts[2]), int(parts[3])
            if not (1024 <= n_val <= 65536 and 1 <= r_val <= 32 and 1 <= p_val <= 4):
                return False
            salt = bytes.fromhex(parts[4])
            expected = bytes.fromhex(parts[5])
            derived = hashlib.scrypt(
                password.encode("utf-8"),
                salt=salt,
                n=n_val,
                r=r_val,
                p=p_val,
                dklen=len(expected),
            )
            return hmac.compare_digest(derived, expected)

        if scheme == "pbkdf2_sha256" and len(parts) == 4:
            iterations = int(parts[1])
            if iterations < 10_000 or iterations > 2_000_000:
                return False
            salt = bytes.fromhex(parts[2])
            expected = bytes.fromhex(parts[3])
            derived = hashlib.pbkdf2_hmac(
                "sha256",
                password.encode("utf-8"),
                salt,
                iterations,
                dklen=len(expected),
            )
            return hmac.compare_digest(derived, expected)
    except (ValueError, TypeError):
        return False

    return False


def verify_demo_credentials(email: str, password: str, settings: Settings) -> bool:
    """Verify submitted demo account credentials strictly against server env config."""
    if not settings.credential_login_enabled:
        raise DemoAuthError(
            status_code=503,
            detail="Demo account login is not configured on the server.",
        )

    normalized_submitted_email = (email or "").strip().lower()
    normalized_expected_email = settings.demo_account_email.strip().lower()
    email_matches = hmac.compare_digest(
        _sha256_bytes(normalized_submitted_email),
        _sha256_bytes(normalized_expected_email),
    )

    submitted_password = password or ""
    if settings.demo_account_password_hash:
        password_matches = _verify_password_hash(
            submitted_password,
            settings.demo_account_password_hash,
        )
    else:
        password_matches = hmac.compare_digest(
            _sha256_bytes(submitted_password),
            _sha256_bytes(settings.demo_account_password),
        )

    return bool(email_matches and password_matches)


def issue_demo_token(
    settings: Settings,
    auth_mode: str = "credentialed",
    now: Optional[int] = None,
) -> Dict[str, Any]:
    """Mint a signed, short-lived Bearer token with explicit demo_judge claims."""
    if not settings.demo_auth_configured:
        raise DemoAuthError(
            status_code=503,
            detail="Demo authentication signing key is missing or below 32 characters.",
        )

    issued_at = int(now if now is not None else time.time())
    expires_at = issued_at + settings.demo_session_ttl_seconds
    jti = secrets.token_urlsafe(16)

    display_email = (
        settings.demo_account_email.strip()
        if auth_mode == "credentialed" and settings.demo_account_email
        else "demo-session@parallax.demo"
    )

    claims: Dict[str, Any] = {
        "sub": "demo-judge",
        "email": display_email,
        "role": "demo_judge",
        "is_admin": False,
        "permissions": list(DEMO_PERMISSIONS),
        "auth_mode": auth_mode,
        "jti": jti,
        "iat": issued_at,
        "exp": expires_at,
    }

    payload_bytes = json.dumps(claims, separators=(",", ":"), sort_keys=True).encode("utf-8")
    payload_b64 = _b64url_encode(payload_bytes)
    sig = hmac.new(
        settings.demo_auth_signing_key.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    token = f"{payload_b64}.{_b64url_encode(sig)}"

    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": settings.demo_session_ttl_seconds,
        "expires_at": expires_at,
        "session": _public_session_view(claims),
    }


def _public_session_view(claims: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "sub": claims["sub"],
        "email": claims["email"],
        "role": claims["role"],
        "is_admin": False,
        "permissions": list(claims["permissions"]),
        "auth_mode": claims["auth_mode"],
        "iat": claims["iat"],
        "exp": claims["exp"],
    }


def extract_bearer_token(authorization_header: Optional[str]) -> str:
    if not authorization_header or not authorization_header.strip():
        raise DemoAuthError(
            status_code=401,
            detail="Missing Authorization Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    parts = authorization_header.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise DemoAuthError(
            status_code=401,
            detail="Authorization header must use Bearer token format.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return parts[1].strip()


def verify_demo_token(
    token: str,
    settings: Settings,
    now: Optional[int] = None,
) -> Dict[str, Any]:
    if not settings.demo_auth_configured:
        raise DemoAuthError(
            status_code=503,
            detail="Demo authentication is not configured on the server.",
        )

    if not token or "." not in token:
        raise DemoAuthError(
            status_code=401,
            detail="Invalid demo session token format.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    segments = token.split(".")
    if len(segments) != 2 or not segments[0] or not segments[1]:
        raise DemoAuthError(
            status_code=401,
            detail="Malformed demo session token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload_b64, sig_b64 = segments
    expected_sig = hmac.new(
        settings.demo_auth_signing_key.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()

    try:
        provided_sig = _b64url_decode(sig_b64)
        payload_raw = _b64url_decode(payload_b64)
        claims = json.loads(payload_raw.decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        raise DemoAuthError(
            status_code=401,
            detail="Unable to decode demo session token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    if not hmac.compare_digest(provided_sig, expected_sig):
        raise DemoAuthError(
            status_code=401,
            detail="Invalid demo session token signature.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not isinstance(claims, dict):
        raise DemoAuthError(
            status_code=401,
            detail="Invalid demo token payload.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    now_ts = int(now if now is not None else time.time())
    exp = claims.get("exp")
    if not isinstance(exp, int) or exp <= now_ts:
        raise DemoAuthError(
            status_code=401,
            detail="Demo session expired. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    jti = claims.get("jti")
    if not isinstance(jti, str) or not jti:
        raise DemoAuthError(
            status_code=401,
            detail="Missing token identifier in demo session.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if is_token_revoked(jti, now=now_ts):
        raise DemoAuthError(
            status_code=401,
            detail="Demo session has been signed out or revoked.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if claims.get("is_admin") is not False or claims.get("role") != "demo_judge":
        raise DemoAuthError(
            status_code=403,
            detail="Demo token claims violate privilege restrictions.",
        )

    perms = claims.get("permissions")
    if not isinstance(perms, list):
        raise DemoAuthError(
            status_code=401,
            detail="Demo session permissions are malformed.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return claims


def authenticate_demo_request(
    authorization_header: Optional[str],
    settings: Settings,
    required_permission: Optional[str] = None,
    now: Optional[int] = None,
) -> Dict[str, Any]:
    token = extract_bearer_token(authorization_header)
    claims = verify_demo_token(token, settings, now=now)
    if required_permission:
        perms = set(claims.get("permissions") or [])
        if required_permission not in perms:
            raise DemoAuthError(
                status_code=403,
                detail=f"Demo judge account lacks required permission '{required_permission}'.",
            )
    return claims


def validate_optional_bearer_header(
    authorization_header: Optional[str],
    settings: Settings,
    required_permission: Optional[str] = None,
    now: Optional[int] = None,
) -> Optional[Dict[str, Any]]:
    """Allow anonymous requests cleanly, but strictly reject invalid/expired/revoked Bearer tokens."""
    if authorization_header is None or not authorization_header.strip():
        return None
    return authenticate_demo_request(
        authorization_header=authorization_header,
        settings=settings,
        required_permission=required_permission,
        now=now,
    )


def build_auth_status_payload(settings: Settings) -> Dict[str, Any]:
    return {
        "demo_auth_configured": settings.demo_auth_configured,
        "credential_login_enabled": settings.credential_login_enabled,
        "allow_public_demo_session": settings.public_demo_session_enabled,
        "session_ttl_seconds": settings.demo_session_ttl_seconds,
        "rate_limit_max": settings.demo_auth_rate_limit_max,
        "rate_limit_window_seconds": settings.demo_auth_rate_limit_window_seconds,
    }


def build_predefined_demo_workspace() -> Dict[str, Any]:
    """Return a cached, predefined demo workspace built deterministically with ZERO Gemini API calls."""
    global _CACHED_DEMO_WORKSPACE
    with _WORKSPACE_LOCK:
        if _CACHED_DEMO_WORKSPACE is None:
            # Force zero-key settings so deterministic fallback analysis executes locally with 0 AI calls.
            offline_settings = Settings(gemini_api_key="")
            service = AnalysisService(settings=offline_settings, ai_provider=None)
            session = service.analyze_request(
                raw_request=_DEMO_ACCOUNT_RAW_REQUEST,
                title="[DEMO ACCOUNT] Northstar E-Commerce Storefront",
                client_name="Northstar Goods (Pre-Created Demo Workspace)",
            )
            payload = serialize_analyze_response(session)
            analysis = payload["analysis"]
            analysis["id"] = "demo-acct-northstar"
            analysis["sourceMode"] = "demo-illustrative"
            analysis["aiProvider"] = "predefined-demo-fixture"
            analysis["aiFallbackMode"] = False
            analysis["aiStatusMessage"] = (
                "Pre-created demo workspace fixture loaded (0 Gemini API calls; ephemeral demo storage)."
            )
            session_state = payload["session"]
            session_state["session_id"] = "demo-acct-northstar"
            _CACHED_DEMO_WORKSPACE = {
                "analysis": analysis,
                "session": session_state,
                "ai_provider": "predefined-demo-fixture",
                "ai_fallback_mode": False,
                "ai_status_message": analysis["aiStatusMessage"],
                "summary_counts": payload.get("summary_counts"),
                "priority_ranking": payload.get("priority_ranking"),
                "scoring_scale": payload.get("scoring_scale"),
                "scope_validation": payload.get("scope_validation"),
            }
        return copy.deepcopy(_CACHED_DEMO_WORKSPACE)
