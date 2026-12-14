"""Backend configuration loaded strictly from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import List


def _load_dotenv_if_present() -> None:
    """Load key=value pairs from backend/.env or project-root .env without overriding os.environ."""
    repo_root = Path(__file__).resolve().parents[2]
    candidates = [repo_root / ".env", repo_root / "backend" / ".env"]
    for env_path in candidates:
        if not env_path.is_file():
            continue
        try:
            content = env_path.read_text(encoding="utf-8")
        except OSError:
            continue
        for raw_line in content.splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            if line.startswith("export "):
                line = line[len("export "):].strip()
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if not key:
                continue
            if len(val) >= 2 and ((val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")):
                val = val[1:-1]
            if not os.environ.get(key, "").strip():
                os.environ[key] = val


def _normalize_origin(origin: str) -> str:
    return origin.strip().rstrip("/")


def _parse_cors_origins(raw: str, default: List[str]) -> List[str]:
    base = (
        [_normalize_origin(item) for item in raw.split(",") if _normalize_origin(item)]
        if raw.strip()
        else [_normalize_origin(item) for item in default if _normalize_origin(item)]
    )
    app_url = _normalize_origin(os.getenv("APP_URL", ""))
    if app_url.startswith(("http://", "https://")) and app_url not in base:
        base.append(app_url)
    return base


def _default_cors_origins() -> List[str]:
    return [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]


def _parse_bool(raw: str, default: bool = False) -> bool:
    cleaned = raw.strip().lower()
    if not cleaned:
        return default
    if cleaned in ("1", "true", "yes", "on"):
        return True
    if cleaned in ("0", "false", "no", "off"):
        return False
    return default


def _parse_positive_int(raw: str, default: int, min_val: int = 1, max_val: int = 86400) -> int:
    cleaned = raw.strip()
    if not cleaned:
        return default
    try:
        parsed = int(cleaned)
    except ValueError:
        return default
    return max(min_val, min(max_val, parsed))


@dataclass(frozen=True)
class Settings:
    api_version: str = field(default_factory=lambda: os.getenv("API_VERSION", "1.0.0"))
    environment: str = field(default_factory=lambda: os.getenv("ENVIRONMENT", "development"))
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip())
    gemini_model: str = field(default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-4-hydrogen").strip())
    ai_timeout_seconds: float = field(
        default_factory=lambda: float(os.getenv("AI_TIMEOUT_SECONDS", "25.0"))
    )
    max_request_chars: int = field(
        default_factory=lambda: int(os.getenv("MAX_REQUEST_CHARS", "8000"))
    )
    max_reply_chars: int = field(
        default_factory=lambda: int(os.getenv("MAX_REPLY_CHARS", "4000"))
    )
    cors_origins: List[str] = field(
        default_factory=lambda: _parse_cors_origins(
            os.getenv("CORS_ORIGINS", ""),
            _default_cors_origins(),
        )
    )
    decision_slots_config_path: str = field(
        default_factory=lambda: os.getenv("DECISION_SLOTS_CONFIG_PATH", "").strip()
    )
    vague_terms_config_path: str = field(
        default_factory=lambda: os.getenv("VAGUE_TERMS_CONFIG_PATH", "").strip()
    )
    demo_auth_signing_key: str = field(
        default_factory=lambda: os.getenv("DEMO_AUTH_SIGNING_KEY", "").strip()
    )
    demo_account_email: str = field(
        default_factory=lambda: os.getenv("DEMO_ACCOUNT_EMAIL", "").strip()
    )
    demo_account_password: str = field(
        default_factory=lambda: os.getenv("DEMO_ACCOUNT_PASSWORD", "").strip()
    )
    demo_account_password_hash: str = field(
        default_factory=lambda: os.getenv("DEMO_ACCOUNT_PASSWORD_HASH", "").strip()
    )
    allow_public_demo_session: bool = field(
        default_factory=lambda: _parse_bool(os.getenv("ALLOW_PUBLIC_DEMO_SESSION", ""), False)
    )
    demo_session_ttl_seconds: int = field(
        default_factory=lambda: _parse_positive_int(
            os.getenv("DEMO_SESSION_TTL_SECONDS", ""), default=3600, min_val=30, max_val=86400
        )
    )
    demo_auth_rate_limit_max: int = field(
        default_factory=lambda: _parse_positive_int(
            os.getenv("DEMO_AUTH_RATE_LIMIT_MAX", ""), default=10, min_val=1, max_val=1000
        )
    )
    demo_auth_rate_limit_window_seconds: int = field(
        default_factory=lambda: _parse_positive_int(
            os.getenv("DEMO_AUTH_RATE_LIMIT_WINDOW_SECONDS", ""), default=60, min_val=5, max_val=3600
        )
    )
    trust_proxy_headers: bool = field(
        default_factory=lambda: _parse_bool(os.getenv("TRUST_PROXY_HEADERS", ""), False)
    )

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key)

    @property
    def demo_auth_configured(self) -> bool:
        return len(self.demo_auth_signing_key) >= 32

    @property
    def credential_login_enabled(self) -> bool:
        return (
            self.demo_auth_configured
            and bool(self.demo_account_email)
            and bool(self.demo_account_password_hash or self.demo_account_password)
        )

    @property
    def public_demo_session_enabled(self) -> bool:
        return self.demo_auth_configured and self.allow_public_demo_session


def get_settings() -> Settings:
    _load_dotenv_if_present()
    return Settings()
