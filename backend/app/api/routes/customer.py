from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import deps
from app.core.db import get_session
from app.core.security import customer_ro
from app.models import RepairOrder
from app.schemas import requests as rq
from app.schemas import views as v
from app.services import customer_actions, media_service, payment_service, realtime, views_service
from app.services.events_service import Deps

router = APIRouter(prefix="/c", tags=["customer"])


async def _notify(d: Deps, ro: RepairOrder, reason: str) -> None:
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), reason)


@router.get("/{token}", response_model=v.CustomerRoView)
async def get_ro(
    ro: RepairOrder = Depends(customer_ro), session: AsyncSession = Depends(get_session), d: Deps = Depends(deps)
) -> v.CustomerRoView:
    before = ro.frustration_flag
    await customer_actions.record_page_open(session, ro)
    if ro.frustration_flag != before:
        await _notify(d, ro, "milestone")
    return await views_service.customer_view(session, ro)


@router.post("/{token}/lines/{line_id}/decision", response_model=v.CustomerRoView)
async def decide(
    line_id: uuid.UUID,
    body: rq.DecisionRequest,
    ro: RepairOrder = Depends(customer_ro),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.CustomerRoView:
    await customer_actions.decide(session, ro, line_id, body.decision, body.question, d.llm)
    await _notify(d, ro, "decision")
    return await views_service.customer_view(session, ro)


@router.post("/{token}/questions")
async def ask(
    body: rq.QuestionRequest,
    ro: RepairOrder = Depends(customer_ro),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> dict:
    q = await customer_actions.ask(session, ro, body.question, d.llm)
    await _notify(d, ro, "question")
    return {"id": str(q.id), "answer": q.answer, "handoff": q.handoff}


@router.delete("/{token}/questions/{question_id}", status_code=204)
async def resolve_question(
    question_id: uuid.UUID,
    ro: RepairOrder = Depends(customer_ro),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> None:
    await customer_actions.resolve_question(session, ro, question_id)
    await _notify(d, ro, "question")


@router.post("/{token}/pickup", response_model=v.CustomerRoView)
async def pickup(
    body: rq.PickupRequest,
    ro: RepairOrder = Depends(customer_ro),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.CustomerRoView:
    await customer_actions.choose_pickup(session, ro, body.choice, body.slot_at, body.note)
    await _notify(d, ro, "decision")
    return await views_service.customer_view(session, ro)


@router.post("/{token}/rating", response_model=v.Ok)
async def rating(
    body: rq.RatingRequest, ro: RepairOrder = Depends(customer_ro), session: AsyncSession = Depends(get_session)
) -> v.Ok:
    await customer_actions.rate(session, ro, body.clarity_score, body.comment)
    return v.Ok()


@router.post("/{token}/language", response_model=v.Ok)
async def language(
    body: rq.LanguageRequest, ro: RepairOrder = Depends(customer_ro), session: AsyncSession = Depends(get_session)
) -> v.Ok:
    await customer_actions.set_language(session, ro, body.language)
    return v.Ok()


@router.post("/{token}/opt-out", response_model=v.Ok)
async def opt_out(ro: RepairOrder = Depends(customer_ro), session: AsyncSession = Depends(get_session)) -> v.Ok:
    await customer_actions.opt_out(session, ro)
    return v.Ok()


@router.post("/{token}/pay/order", response_model=v.PaymentOrderResponse)
async def create_payment_order(
    ro: RepairOrder = Depends(customer_ro),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.PaymentOrderResponse:
    return await payment_service.create_order(session, d.http, ro)


@router.post("/{token}/pay/verify", response_model=v.CustomerRoView)
async def verify_payment(
    body: rq.PaymentVerifyRequest,
    ro: RepairOrder = Depends(customer_ro),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.CustomerRoView:
    await payment_service.verify_payment(session, ro, body)
    await _notify(d, ro, "payment")
    return await views_service.customer_view(session, ro)


@router.post("/{token}/media/{media_id}/decision", response_model=v.CustomerRoView)
async def decide_media(
    media_id: uuid.UUID,
    body: rq.MediaDecisionRequest,
    ro: RepairOrder = Depends(customer_ro),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.CustomerRoView:
    """Approve or decline a photo / video of a part that the advisor shared."""
    view = await views_service.customer_view(session, ro)
    if media_id not in {m.id for m in view.media}:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown photo or video")
    item = await media_service.get(session, ro.id, media_id)
    await media_service.customer_decide(session, ro, item, body.decision, body.note)
    await _notify(d, ro, "decision")
    return await views_service.customer_view(session, ro)
