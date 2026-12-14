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


def _parse_csv(raw: str, default: List[str]) -> List[str]:
    if not raw.strip():
        return default
    return [item.strip() for item in raw.split(",") if item.strip()]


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
        default_factory=lambda: _parse_csv(
            os.getenv("CORS_ORIGINS", ""),
            [
                "http://localhost:3000",
                "http://127.0.0.1:3000",
                "http://localhost:5173",
                "http://127.0.0.1:5173",
            ],
        )
    )
    decision_slots_config_path: str = field(
        default_factory=lambda: os.getenv("DECISION_SLOTS_CONFIG_PATH", "").strip()
    )
    vague_terms_config_path: str = field(
        default_factory=lambda: os.getenv("VAGUE_TERMS_CONFIG_PATH", "").strip()
    )

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key)


def get_settings() -> Settings:
    _load_dotenv_if_present()
    return Settings()
