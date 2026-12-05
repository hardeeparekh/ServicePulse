from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import deps
from app.core.db import get_session
from app.core.security import require_sim_key
from app.domain.stages import Stage, customer_step
from app.schemas import requests as rq
from app.schemas import views as v
from app.services import events_service
from app.services.events_service import Deps

router = APIRouter(prefix="/events", tags=["events"], dependencies=[Depends(require_sim_key)])


def accepted(result: events_service.IngestResult) -> v.EventAccepted:
    ro = result.ro
    return v.EventAccepted(
        ro_id=ro.id,
        stage=ro.stage,
        customer_step=customer_step(Stage(ro.stage)).value,
        etd=v.Etd(
            status=ro.etd_status,
            window_start=ro.etd_window_start,
            window_end=ro.etd_window_end,
            reasons=list(ro.etd_reasons or []),
        ),
        messages_created=result.messages_created,
        duplicate=result.duplicate,
        customer_link=ro.__dict__.get("_customer_link"),
    )


@router.post("", response_model=v.EventAccepted)
async def post_event(
    body: rq.DmsEvent, session: AsyncSession = Depends(get_session), d: Deps = Depends(deps)
) -> v.EventAccepted:
    result = await events_service.ingest(
        session,
        d,
        event_type=body.event_type,
        ro_id=body.ro_id,
        source=body.source,
        idempotency_key=body.idempotency_key,
        payload=body.payload,
        occurred_at=body.occurred_at,
    )
    return accepted(result)
