"""FastAPI dependency injection providers."""

from __future__ import annotations

from typing import Any, Callable, Dict, Optional

from fastapi import Depends, Header, HTTPException

from app.config import Settings, get_settings
from app.core.demo_auth import (
    DemoAuthError,
    authenticate_demo_request,
    validate_optional_bearer_header,
)
from app.services.analysis_service import AnalysisService
from app.services.gemini_provider import GeminiProvider


def get_analysis_service() -> AnalysisService:
    settings: Settings = get_settings()
    provider = GeminiProvider(settings)
    return AnalysisService(settings=settings, ai_provider=provider)


def require_permission(permission: str) -> Callable[..., Dict[str, Any]]:
    """FastAPI dependency enforcing signed demo Bearer auth and required permission."""

    def _dependency(
        authorization: Optional[str] = Header(default=None),
        settings: Settings = Depends(get_settings),
    ) -> Dict[str, Any]:
        try:
            return authenticate_demo_request(
                authorization_header=authorization,
                settings=settings,
                required_permission=permission,
            )
        except DemoAuthError as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=exc.detail,
                headers=exc.headers or None,
            ) from exc

    return _dependency


def require_optional_permission(permission: str) -> Callable[..., Optional[Dict[str, Any]]]:
    """Allow anonymous requests while validating any provided Authorization Bearer token."""

    def _dependency(
        authorization: Optional[str] = Header(default=None),
        settings: Settings = Depends(get_settings),
    ) -> Optional[Dict[str, Any]]:
        try:
            return validate_optional_bearer_header(
                authorization_header=authorization,
                settings=settings,
                required_permission=permission,
            )
        except DemoAuthError as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=exc.detail,
                headers=exc.headers or None,
            ) from exc

    return _dependency

