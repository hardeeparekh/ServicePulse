"""What a customer can do from the magic link: decide, ask, choose pickup, rate, opt out."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.policy import frustration_flag
from app.domain.stages import Stage, customer_step
from app.intel import draft_reply, qa
from app.intel.llm import LLM, LLMError
from app.models import (
    CustomerDecision,
    CustomerQuestion,
    DeferredWork,
    EngagementSignal,
    EstimateLine,
    InspectionFinding,
    PickupChoice,
    Rating,
    RepairOrder,
)
from app.services import audit, etd_service, messaging

DEFER_REMINDER = timedelta(days=90)


async def record_page_open(session: AsyncSession, ro: RepairOrder) -> None:
    session.add(EngagementSignal(ro_id=ro.id, kind="page_open"))
    await session.flush()
    await _refresh_frustration(session, ro)


async def _refresh_frustration(session: AsyncSession, ro: RepairOrder) -> None:
    hour_ago = datetime.now(UTC) - timedelta(hours=1)
    opens = await session.scalar(
        select(func.count())
        .select_from(EngagementSignal)
        .where(
            EngagementSignal.ro_id == ro.id,
            EngagementSignal.kind == "page_open",
            EngagementSignal.created_at >= hour_ago,
        )
    )
    repeats = await session.scalar(
        select(func.count())
        .select_from(EngagementSignal)
        .where(EngagementSignal.ro_id == ro.id, EngagementSignal.kind == "repeat_question")
    )
    flag = frustration_flag(int(opens or 0), int(repeats or 0))
    if flag and not ro.frustration_flag:
        await audit.record(
            session,
            ro_id=ro.id,
            actor_type="system",
            action="frustration.flagged",
            details={"page_opens_last_hour": opens, "repeat_questions": repeats},
        )
    ro.frustration_flag = flag


async def decide(
    session: AsyncSession, ro: RepairOrder, line_id: uuid.UUID, decision: str, question: str | None, llm: LLM
) -> None:
    line = await session.get(EstimateLine, line_id)
    if line is None or line.ro_id != ro.id or line.status != "sent":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "no open estimate line with that id")

    now = datetime.now(UTC)
    if decision == "approved":
        line.status, line.decided_at = "approved", now
        session.add(CustomerDecision(ro_id=ro.id, estimate_line_id=line.id, decision="approved"))
        if Stage(ro.stage) is Stage.AWAITING_DECISION:
            pass  # stage moves to repair when the tech clocks on (DMS event), not on approval
    elif decision == "deferred":
        line.status, line.decided_at = "deferred", now
        session.add(CustomerDecision(ro_id=ro.id, estimate_line_id=line.id, decision="deferred"))
        session.add(
            DeferredWork(
                customer_id=ro.customer_id,
                vehicle_id=ro.vehicle_id,
                origin_ro_id=ro.id,
                estimate_line_id=line.id,
                op_code=line.op_code,
                description=line.description,
                severity=line.severity,
                remind_after=now + DEFER_REMINDER,
            )
        )
    else:  # ask_advisor
        session.add(CustomerDecision(ro_id=ro.id, estimate_line_id=line.id, decision="ask_advisor"))
        text = question or f"Question about: {line.description}"
        await _create_handoff(session, ro, text, reason="customer asked to speak with the advisor", llm=llm)

    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="customer",
        action=f"decision.{decision}",
        details={"line_id": str(line.id), "op_code": line.op_code, "total_cents": line.total_cents},
    )
    await session.flush()
    await etd_service.recompute(session, ro, now=now)


async def _ro_facts(session: AsyncSession, ro: RepairOrder) -> qa.ROFacts:
    lines = list(await session.scalars(select(EstimateLine).where(EstimateLine.ro_id == ro.id)))
    findings = list(
        await session.scalars(
            select(InspectionFinding).where(
                InspectionFinding.ro_id == ro.id,
                InspectionFinding.estimate_line_id.in_([ln.id for ln in lines if ln.status != "draft"]),
            )
        )
    )
    lang = ro.customer.language
    tz = ro.dealership.timezone
    return qa.ROFacts(
        vehicle=ro.vehicle.label,
        customer_step=customer_step(Stage(ro.stage)).value,
        promise_window=messaging.fmt_window(ro.etd_window_start, ro.etd_window_end, tz)
        or messaging.fmt_time(ro.promise_at, tz),
        etd_status=ro.etd_status,
        approved_items=[ln.description for ln in lines if ln.status in ("approved", "completed")],
        pending_items=[ln.description for ln in lines if ln.status == "sent"],
        findings=[(f.explanation_es if lang == "es" else f.explanation_en) or "" for f in findings],
        language=lang,
    )


async def ask(session: AsyncSession, ro: RepairOrder, question: str, llm: LLM) -> CustomerQuestion:
    # repeat detection feeds the frustration flag
    same = await session.scalar(
        select(func.count())
        .select_from(CustomerQuestion)
        .where(CustomerQuestion.ro_id == ro.id, func.lower(CustomerQuestion.question) == question.strip().lower())
    )
    if same:
        session.add(EngagementSignal(ro_id=ro.id, kind="repeat_question"))
    session.add(EngagementSignal(ro_id=ro.id, kind="question"))

    try:
        result = await qa.answer(llm, question=question, facts=await _ro_facts(session, ro))
    except LLMError:
        result = qa.QAResult(answer="I will pass that to your advisor.", handoff=True, handoff_reason="model error")

    if result.handoff:
        q = await _create_handoff(
            session, ro, question, reason=result.handoff_reason or "handoff", llm=llm, answer=result.answer
        )
    else:
        q = CustomerQuestion(ro_id=ro.id, question=question, answer=result.answer, handoff=False)
        session.add(q)
    await session.flush()
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="customer",
        action="question.asked",
        details={"question_id": str(q.id), "handoff": result.handoff},
    )
    await _refresh_frustration(session, ro)
    return q


async def resolve_question(session: AsyncSession, ro: RepairOrder, question_id: uuid.UUID) -> None:
    """Customer marks a question resolved: the row is permanently deleted.

    Also drops it from the advisor's open questions. Only the id is kept, in the audit log.
    """
    q = await session.get(CustomerQuestion, question_id)
    if q is None or q.ro_id != ro.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown question")
    await session.delete(q)
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="customer",
        action="question.resolved",
        details={"question_id": str(question_id), "deleted": True},
    )
    await session.flush()


async def _create_handoff(
    session: AsyncSession, ro: RepairOrder, question: str, *, reason: str, llm: LLM, answer: str | None = None
) -> CustomerQuestion:
    q = CustomerQuestion(ro_id=ro.id, question=question, answer=answer, handoff=True, handoff_reason=reason)
    session.add(q)
    await session.flush()
    lines = list(
        await session.scalars(select(EstimateLine).where(EstimateLine.ro_id == ro.id, EstimateLine.status != "draft"))
    )
    facts = draft_reply.ReplyFacts(
        advisor_name=ro.advisor.display_name if ro.advisor else "your advisor",
        customer_first_name=ro.customer.first_name,
        vehicle=ro.vehicle.label,
        question=question,
        lines=[
            {"description": ln.description, "total": messaging.money(ln.total_cents), "status": ln.status}
            for ln in lines
            if ln.is_asr
        ],
        promise_window=messaging.fmt_window(ro.etd_window_start, ro.etd_window_end, ro.dealership.timezone),
        language=ro.customer.language,
    )
    try:
        q.advisor_draft = (await draft_reply.draft(llm, facts=facts)).text
    except LLMError:
        q.advisor_draft = None
    return q


async def choose_pickup(
    session: AsyncSession, ro: RepairOrder, choice: str, slot_at: datetime | None, note: str | None
) -> None:
    session.add(PickupChoice(ro_id=ro.id, choice=choice, slot_at=slot_at, note=note))
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="customer",
        action="pickup.chosen",
        details={"choice": choice, "slot_at": slot_at.isoformat() if slot_at else None},
    )


async def rate(session: AsyncSession, ro: RepairOrder, score: int, comment: str | None) -> None:
    if await session.scalar(select(Rating.id).where(Rating.ro_id == ro.id)):
        raise HTTPException(status.HTTP_409_CONFLICT, "already rated")
    session.add(Rating(ro_id=ro.id, clarity_score=score, comment=comment))
    await audit.record(
        session, ro_id=ro.id, actor_type="customer", action="rating.submitted", details={"clarity_score": score}
    )


async def set_language(session: AsyncSession, ro: RepairOrder, language: str) -> None:
    ro.customer.language = language
    await audit.record(
        session, ro_id=ro.id, actor_type="customer", action="language.changed", details={"language": language}
    )


async def opt_out(session: AsyncSession, ro: RepairOrder) -> None:
    ro.customer.opt_out_at = datetime.now(UTC)
    await audit.record(session, ro_id=ro.id, actor_type="customer", action="sms.opted_out", details={})
