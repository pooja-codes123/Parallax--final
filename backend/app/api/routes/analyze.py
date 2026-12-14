"""POST /api/v1/analyze endpoint."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends

from app.api.dependencies import get_analysis_service, require_optional_permission
from app.schemas.request import AnalyzeRequest
from app.schemas.response import AnalyzeResponse
from app.services.analysis_service import AnalysisService
from app.services.serializer import serialize_analyze_response

router = APIRouter(prefix="/api/v1", tags=["Analysis"])


@router.post("/analyze", response_model=AnalyzeResponse)
def analyze_client_request(
    payload: AnalyzeRequest,
    service: AnalysisService = Depends(get_analysis_service),
    _auth_claims: Optional[Dict[str, Any]] = Depends(require_optional_permission("demo:analyze")),
) -> dict:
    del _auth_claims
    session = service.analyze_request(
        raw_request=payload.raw_request,
        title=payload.title,
        client_name=payload.client_name,
    )
    return serialize_analyze_response(session)
