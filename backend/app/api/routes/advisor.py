from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import deps
from app.core.db import get_session
from app.core.security import current_advisor
from app.domain.policy import MessageKind
from app.domain.stages import CustomerStep
from app.models import Advisor, CustomerMessage, CustomerQuestion, EstimateLine, RepairOrder
from app.schemas import requests as rq
from app.schemas import views as v
from app.services import (
    audit,
    estimate_service,
    etd_service,
    events_service,
    media_service,
    messaging,
    realtime,
    views_service,
)
from app.services.events_service import Deps

router = APIRouter(prefix="/advisor", tags=["advisor"])


async def _ro_for(session: AsyncSession, advisor: Advisor, ro_id: uuid.UUID) -> RepairOrder:
    ro = await session.get(RepairOrder, ro_id)
    if ro is None or ro.dealership_id != advisor.dealership_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown repair order")
    return ro


async def _message_for(
    session: AsyncSession, advisor: Advisor, message_id: uuid.UUID
) -> tuple[CustomerMessage, RepairOrder]:
    msg = await session.get(CustomerMessage, message_id)
    if msg is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown message")
    ro = await _ro_for(session, advisor, msg.ro_id)
    return msg, ro


def _msg_view(m: CustomerMessage) -> v.MessageView:
    return v.MessageView(
        id=m.id,
        kind=m.kind,
        status=m.status,
        draft_en=m.draft_en,
        draft_es=m.draft_es,
        final_text=m.final_text,
        hold_reason=m.hold_reason,
        estimate_line_id=m.estimate_line_id,
        created_at=m.created_at,
        sent_at=m.sent_at,
    )


@router.get("/me", response_model=v.AdvisorMe)
async def me(advisor: Advisor = Depends(current_advisor)) -> v.AdvisorMe:
    d = advisor.dealership
    return v.AdvisorMe(
        advisor_id=advisor.id,
        display_name=advisor.display_name,
        dealership={
            "id": str(d.id),
            "name": d.name,
            "timezone": d.timezone,
            "auto_send_status_updates": d.auto_send_status_updates,
            "auto_send_estimates": d.auto_send_estimates,
            "advisor_hold_threshold_cents": d.advisor_hold_threshold_cents,
        },
    )


@router.get("/queue", response_model=list[v.QueueItem])
async def queue(
    advisor: Advisor = Depends(current_advisor), session: AsyncSession = Depends(get_session)
) -> list[v.QueueItem]:
    return await views_service.queue(session, advisor.dealership_id, advisor.dealership.decision_wait_flag_minutes)


@router.get("/ros/{ro_id}", response_model=v.AdvisorRoView)
async def ro_detail(
    ro_id: uuid.UUID, advisor: Advisor = Depends(current_advisor), session: AsyncSession = Depends(get_session)
) -> v.AdvisorRoView:
    return await views_service.advisor_view(session, await _ro_for(session, advisor, ro_id))


@router.post("/messages/{message_id}/send", response_model=v.MessageView)
async def send(
    message_id: uuid.UUID,
    body: rq.SendRequest,
    advisor: Advisor = Depends(current_advisor),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.MessageView:
    msg, ro = await _message_for(session, advisor, message_id)
    if msg.status not in ("draft", "held", "approved"):
        raise HTTPException(status.HTTP_409_CONFLICT, f"message is already {msg.status}")
    total = None
    if msg.estimate_line_id:
        line = await session.get(EstimateLine, msg.estimate_line_id)
        total = line.total_cents if line else None
    await messaging.send_message(
        session,
        ro,
        msg,
        actor_type="advisor",
        actor_id=str(advisor.id),
        edited_text=body.text,
        estimate_total_cents=total,
    )
    if msg.kind == "estimate" and msg.estimate_line_id:
        await estimate_service.mark_sent(session, msg.estimate_line_id)
        if ro.stage == "quote":
            ro.stage = "awaiting_decision"
            from app.models import RoMilestone  # local import keeps route module light

            session.add(RoMilestone(ro_id=ro.id, stage=ro.stage, visible_after=datetime.now(UTC)))
        await etd_service.recompute(session, ro)
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "message")
    return _msg_view(msg)


@router.post("/messages/{message_id}/hold", response_model=v.MessageView)
async def hold(
    message_id: uuid.UUID,
    body: rq.HoldRequest,
    advisor: Advisor = Depends(current_advisor),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.MessageView:
    msg, ro = await _message_for(session, advisor, message_id)
    if msg.status not in ("draft", "held"):
        raise HTTPException(status.HTTP_409_CONFLICT, f"message is already {msg.status}")
    msg.status = "held"
    msg.hold_reason = body.reason or msg.hold_reason or "held by advisor"
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="advisor",
        actor_id=str(advisor.id),
        action="message.held",
        details={"message_id": str(msg.id), "reason": msg.hold_reason},
    )
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "message")
    return _msg_view(msg)


@router.post("/messages/{message_id}/call-instead", response_model=v.MessageView)
async def call_instead(
    message_id: uuid.UUID,
    advisor: Advisor = Depends(current_advisor),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.MessageView:
    msg, ro = await _message_for(session, advisor, message_id)
    if msg.status not in ("draft", "held"):
        raise HTTPException(status.HTTP_409_CONFLICT, f"message is already {msg.status}")
    msg.status = "suppressed"
    msg.hold_reason = "advisor will call"
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="advisor",
        actor_id=str(advisor.id),
        action="message.call_instead",
        details={"message_id": str(msg.id)},
    )
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "message")
    return _msg_view(msg)


@router.post("/questions/{question_id}/reply", response_model=v.QuestionView)
async def reply(
    question_id: uuid.UUID,
    body: rq.ReplyRequest,
    advisor: Advisor = Depends(current_advisor),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.QuestionView:
    q = await session.get(CustomerQuestion, question_id)
    if q is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown question")
    ro = await _ro_for(session, advisor, q.ro_id)
    if q.answered_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "already answered")

    # Any price in the reply must match one of this RO's estimate totals.
    totals = {ln.total_cents for ln in await session.scalars(select(EstimateLine).where(EstimateLine.ro_id == ro.id))}
    _assert_prices_in(body.text, totals)

    q.advisor_reply, q.answered_by, q.answered_at = body.text, advisor.id, datetime.now(UTC)
    msg = await messaging.draft_message(
        session, ro, kind=MessageKind.ANSWER, text=messaging.Bilingual(en=body.text, es=body.text)
    )
    if msg.status in ("draft", "held"):
        # The advisor typed it: the tap is the approval.
        await messaging.send_message(
            session,
            ro,
            msg,
            actor_type="advisor",
            actor_id=str(advisor.id),
            estimate_total_cents=None if not _has_price(body.text) else _price_in(body.text, totals),
        )
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="advisor",
        actor_id=str(advisor.id),
        action="question.replied",
        details={"question_id": str(q.id)},
    )
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "question")
    return v.QuestionView(
        id=q.id,
        question=q.question,
        answer=q.answer,
        handoff=q.handoff,
        advisor_reply=q.advisor_reply,
        created_at=q.created_at,
    )


def _has_price(text: str) -> bool:
    return "$" in text


def _price_in(text: str, totals: set[int]) -> int | None:
    from app.domain.policy import _MONEY

    for m in _MONEY.finditer(text):
        cents = int(m.group(1).replace(",", "")) * 100 + int(m.group(2) or 0)
        if cents in totals:
            return cents
    return None


def _assert_prices_in(text: str, totals: set[int]) -> None:
    from app.domain.policy import _MONEY

    for m in _MONEY.finditer(text):
        cents = int(m.group(1).replace(",", "")) * 100 + int(m.group(2) or 0)
        if cents not in totals:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                f"${cents / 100:,.2f} is not an estimate total on this repair order",
            )


@router.post("/ros/{ro_id}/stage", response_model=v.AdvisorRoView)
async def set_stage(
    ro_id: uuid.UUID,
    body: rq.StageRequest,
    advisor: Advisor = Depends(current_advisor),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.AdvisorRoView:
    """Advisor drags the car to a later customer step; every hop runs as a normal event."""
    ro = await _ro_for(session, advisor, ro_id)
    await events_service.advance_to_step(session, d, ro, CustomerStep(body.step), advisor_id=str(advisor.id))
    view = await views_service.advisor_view(session, ro)
    # Commit before telling anyone: a refetch triggered by the broadcast or this response must see the new stage.
    await session.commit()
    await realtime.ro_updated(d.http, str(view.ro_id), str(ro.dealership_id), "milestone")
    return view


@router.post("/ros/{ro_id}/etd/override", response_model=v.Etd)
async def etd_override(
    ro_id: uuid.UUID,
    body: rq.EtdOverrideRequest,
    advisor: Advisor = Depends(current_advisor),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.Etd:
    if body.window_end <= body.window_start:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "window_end must be after window_start")
    ro = await _ro_for(session, advisor, ro_id)
    await etd_service.override_window(
        session, ro, start=body.window_start, end=body.window_end, advisor_id=str(advisor.id), note=body.note
    )
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "etd")
    return v.Etd(
        status=ro.etd_status,
        window_start=ro.etd_window_start,
        window_end=ro.etd_window_end,
        reasons=list(ro.etd_reasons or []),
    )


@router.post("/ros/{ro_id}/lines", response_model=v.EstimateLineView)
async def add_line(
    ro_id: uuid.UUID,
    body: rq.AdvisorLineRequest,
    advisor: Advisor = Depends(current_advisor),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.EstimateLineView:
    ro = await _ro_for(session, advisor, ro_id)
    spec = {k: val for k, val in body.model_dump().items() if val is not None}
    lines = await estimate_service.create_lines(session, ro, [spec], created_by=str(advisor.id))
    await etd_service.recompute(session, ro)
    await estimate_service.draft_cards(session, ro, lines)
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "estimate")
    view = await views_service.advisor_view(session, ro)
    return next(ln for ln in view.all_lines if ln.id == lines[0].id)


@router.post("/ros/{ro_id}/media/{media_id}/share", response_model=v.MediaView)
async def share_media(
    ro_id: uuid.UUID,
    media_id: uuid.UUID,
    advisor: Advisor = Depends(current_advisor),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.MediaView:
    """Release a shop-floor photo or video to the customer's tracking page."""
    ro = await _ro_for(session, advisor, ro_id)
    item = await media_service.share(session, ro, media_id, advisor.id)
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "media")
    return (await media_service.views([item]))[0]


@router.delete("/ros/{ro_id}/media/{media_id}", status_code=204)
async def delete_media(
    ro_id: uuid.UUID,
    media_id: uuid.UUID,
    advisor: Advisor = Depends(current_advisor),
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> None:
    ro = await _ro_for(session, advisor, ro_id)
    await media_service.delete(session, ro, media_id, actor_type="advisor", actor_id=str(advisor.id))
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "media")
