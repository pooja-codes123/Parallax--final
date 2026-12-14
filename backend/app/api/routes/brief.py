"""POST /api/v1/brief endpoint."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.dependencies import get_analysis_service, require_optional_permission
from app.domain.models import DeliverableItem
from app.schemas.request import BriefRequest
from app.schemas.response import BriefResponse
from app.services.analysis_service import AnalysisService
from app.services.brief_service import generate_project_brief
from app.services.serializer import hydrate_session_from_payload, serialize_brief_response

router = APIRouter(prefix="/api/v1", tags=["Brief"])


@router.post("/brief", response_model=BriefResponse)
def build_project_brief(
    payload: BriefRequest,
    service: AnalysisService = Depends(get_analysis_service),
    _auth_claims: Optional[Dict[str, Any]] = Depends(require_optional_permission("demo:brief")),
) -> dict:
    del _auth_claims
    try:
        session = hydrate_session_from_payload(payload.session, service)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid analysis session data provided for brief generation.",
        ) from exc

    edited_deliverables = None
    if payload.edited_deliverables is not None:
        edited_deliverables = [
            DeliverableItem(
                deliverable_id=d.deliverable_id or f"del-custom-{idx}",
                text=d.text,
                completed=bool(d.completed or d.status == "Completed"),
                linked_slot_id=d.linked_slot_id or "",
                verified_evidence=d.verified_evidence,
                name=d.name or "",
                description=d.description or "",
                related_requirement=d.related_requirement or "",
                status="Completed"
                if (d.completed or d.status == "Completed")
                else (d.status if d.status in ("Pending", "In Progress", "Completed") else "Pending"),
            )
            for idx, d in enumerate(payload.edited_deliverables, start=1)
        ]

    brief = generate_project_brief(
        session=session,
        edited_overview=payload.edited_overview,
        edited_deliverables=edited_deliverables,
        edited_working_assumptions=payload.edited_working_assumptions,
    )
    return serialize_brief_response(brief, session)
