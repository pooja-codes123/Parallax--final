"""FastAPI demo authentication and pre-created workspace endpoints."""

from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from app.api.dependencies import require_permission
from app.config import Settings, get_settings
from app.core.demo_auth import (
    DemoAuthError,
    build_auth_status_payload,
    build_predefined_demo_workspace,
    get_auth_rate_limiter,
    issue_demo_token,
    resolve_client_ip,
    revoke_demo_token,
    verify_demo_credentials,
)

router = APIRouter(prefix="/api/v1/auth", tags=["Demo Auth"])


class DemoLoginRequest(BaseModel):
    email: str = Field(..., min_length=1, max_length=254)
    password: str = Field(..., min_length=1, max_length=256)


def _enforce_rate_limit(request: Request, settings: Settings, bucket_prefix: str) -> None:
    remote_addr = request.client.host if request.client else None
    forwarded_for = request.headers.get("x-forwarded-for")
    client_ip = resolve_client_ip(remote_addr, forwarded_for, settings)
    allowed, retry_after = get_auth_rate_limiter().check_and_consume(
        key=f"{bucket_prefix}:{client_ip}",
        limit=settings.demo_auth_rate_limit_max,
        window_seconds=settings.demo_auth_rate_limit_window_seconds,
    )
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail="Too many demo authentication attempts. Please retry later.",
            headers={"Retry-After": str(retry_after)},
        )


def _set_no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


@router.get("/status")
def get_demo_auth_status(
    response: Response,
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    _set_no_store(response)
    return build_auth_status_payload(settings)


@router.post("/login")
def login_demo_account(
    payload: DemoLoginRequest,
    request: Request,
    response: Response,
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    _set_no_store(response)
    if not settings.credential_login_enabled:
        raise HTTPException(
            status_code=503,
            detail="Pre-created demo account login is unavailable because server auth configuration is incomplete.",
        )

    _enforce_rate_limit(request, settings, "login")

    try:
        valid = verify_demo_credentials(payload.email, payload.password, settings)
    except DemoAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    if not valid:
        raise HTTPException(
            status_code=401,
            detail="Invalid demo account credentials.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        return issue_demo_token(settings, auth_mode="credentialed")
    except DemoAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post("/demo-session")
def start_public_demo_session(
    request: Request,
    response: Response,
    settings: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    _set_no_store(response)
    if not settings.demo_auth_configured:
        raise HTTPException(
            status_code=503,
            detail="Demo authentication signing key is missing or below 32 characters.",
        )
    if not settings.allow_public_demo_session:
        raise HTTPException(
            status_code=403,
            detail="Public temporary demo session is disabled on this server.",
        )

    _enforce_rate_limit(request, settings, "demo-session")

    try:
        return issue_demo_token(settings, auth_mode="temporary_session")
    except DemoAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.get("/session")
def get_demo_session_info(
    response: Response,
    claims: Dict[str, Any] = Depends(require_permission("demo:read")),
) -> Dict[str, Any]:
    _set_no_store(response)
    return {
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
    }


@router.post("/logout")
def logout_demo_session(
    response: Response,
    claims: Dict[str, Any] = Depends(require_permission("demo:read")),
) -> Dict[str, Any]:
    _set_no_store(response)
    revoke_demo_token(str(claims["jti"]), int(claims["exp"]))
    return {"status": "logged_out"}


@router.get("/demo-workspace")
def get_predefined_demo_workspace(
    response: Response,
    claims: Dict[str, Any] = Depends(require_permission("demo:read")),
) -> Dict[str, Any]:
    del claims
    _set_no_store(response)
    return build_predefined_demo_workspace()


@router.get("/admin-check")
def check_admin_access(
    response: Response,
    claims: Dict[str, Any] = Depends(require_permission("admin:access")),
) -> Dict[str, Any]:
    del claims
    _set_no_store(response)
    return {"admin": True}
