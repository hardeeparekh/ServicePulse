"""Build the customer and advisor read models from the database."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.domain.debounce import Milestone, customer_timeline
from app.domain.policy import decision_wait_flagged
from app.domain.spec_check import Severity, SpecResult
from app.domain.spec_check import check as spec_check
from app.domain.stages import CUSTOMER_STEP_ORDER, Stage, customer_step, is_customer_ready
from app.models import (
    AuditLog,
    CustomerMessage,
    CustomerQuestion,
    DeferredWork,
    EstimateLine,
    InspectionFinding,
    PickupChoice,
    Rating,
    RepairOrder,
    RoEvent,
    RoMilestone,
)
from app.schemas import views as v
from app.services import media_service, payment_service

CUSTOMER_VISIBLE_LINE_STATUSES = ("sent", "approved", "deferred", "declined", "completed")
PICKUP_OPTIONS: list[str] = ["new_slot", "shuttle", "loaner", "overnight"]
NEXT_SERVICE_INTERVAL = timedelta(days=180)


def _f(x) -> float | None:
    return float(x) if x is not None else None


def _etd(ro: RepairOrder) -> v.Etd:
    return v.Etd(
        status=ro.etd_status,
        window_start=ro.etd_window_start,
        window_end=ro.etd_window_end,
        reasons=list(ro.etd_reasons or []),
    )


async def _timeline(session: AsyncSession, ro: RepairOrder, now: datetime) -> list[v.TimelineStep]:
    # id breaks ties: milestones written in one transaction share created_at.
    rows = await session.scalars(
        select(RoMilestone).where(RoMilestone.ro_id == ro.id).order_by(RoMilestone.created_at, RoMilestone.id)
    )
    shown = customer_timeline([Milestone(Stage(m.stage), m.visible_after, m.created_at) for m in rows], now)
    reached = {step: at for step, at in shown}
    current = shown[-1][0] if shown else CUSTOMER_STEP_ORDER[0]
    return [
        v.TimelineStep(step=s.value, reached_at=reached.get(s), current=(s is current)) for s in CUSTOMER_STEP_ORDER
    ]


def _line_view(
    line: EstimateLine, finding: InspectionFinding | None, language: str, approve_by: datetime | None
) -> v.EstimateLineView:
    explanation = None
    urgency = None
    if finding is not None:
        explanation = finding.explanation_es if language == "es" else finding.explanation_en
        urgency = spec_check(line.op_code, Severity(finding.tech_severity), _f(finding.reading)).urgency.value
    return v.EstimateLineView(
        id=line.id,
        op_code=line.op_code,
        description=line.description,
        severity=line.severity,
        urgency=urgency,
        total_cents=line.total_cents,
        parts_cents=line.parts_cents,
        labor_cents=line.labor_cents,
        tax_cents=line.tax_cents,
        status=line.status,
        is_asr=line.is_asr,
        parts_in_stock=line.parts_in_stock,
        parts_eta=line.parts_eta,
        explanation=explanation,
        clip_url=finding.clip_url if finding else None,
        reading=_f(finding.reading) if finding else None,
        reading_unit=finding.reading_unit if finding else None,
        spec_limit=_f(finding.spec_limit) if finding else None,
        approve_by_for_same_day=approve_by if (line.is_asr and line.status == "sent") else None,
    )


async def _lines_and_findings(
    session: AsyncSession, ro: RepairOrder
) -> tuple[list[EstimateLine], dict[uuid.UUID, InspectionFinding], list[InspectionFinding]]:
    lines = list(
        await session.scalars(select(EstimateLine).where(EstimateLine.ro_id == ro.id).order_by(EstimateLine.created_at))
    )
    findings = list(
        await session.scalars(
            select(InspectionFinding).where(InspectionFinding.ro_id == ro.id).order_by(InspectionFinding.created_at)
        )
    )
    by_line = {f.estimate_line_id: f for f in findings if f.estimate_line_id}
    return lines, by_line, findings


async def _delay(session: AsyncSession, ro: RepairOrder) -> v.DelayView:
    msg = await session.scalar(
        select(CustomerMessage)
        .where(
            CustomerMessage.ro_id == ro.id,
            CustomerMessage.kind == "delay",
            CustomerMessage.status == "sent",
        )
        .order_by(CustomerMessage.created_at.desc())
    )
    chosen = await session.scalar(
        select(PickupChoice).where(PickupChoice.ro_id == ro.id).order_by(PickupChoice.created_at.desc())
    )
    active = ro.etd_status != "on_track" and msg is not None
    return v.DelayView(
        active=active,
        message=msg.final_text if (active and msg) else None,
        options=PICKUP_OPTIONS if active else [],
        chosen=chosen.choice if chosen else None,
    )


async def _questions(session: AsyncSession, ro: RepairOrder) -> list[v.QuestionView]:
    rows = await session.scalars(
        select(CustomerQuestion).where(CustomerQuestion.ro_id == ro.id).order_by(CustomerQuestion.created_at)
    )
    return [
        v.QuestionView(
            id=q.id,
            question=q.question,
            answer=q.answer,
            handoff=q.handoff,
            advisor_reply=q.advisor_reply,
            created_at=q.created_at,
        )
        for q in rows
    ]


async def _wrapup(session: AsyncSession, ro: RepairOrder, lines: list[EstimateLine]) -> v.WrapupView | None:
    if not is_customer_ready(Stage(ro.stage)):
        return None
    rated = await session.scalar(select(Rating.id).where(Rating.ro_id == ro.id)) is not None
    deferred = list(await session.scalars(select(DeferredWork.description).where(DeferredWork.origin_ro_id == ro.id)))
    completed = [line.description for line in lines if line.status in ("completed", "approved") or not line.is_asr]
    return v.WrapupView(
        completed=completed,
        deferred=deferred,
        next_service_due=(ro.staged_at or datetime.now(UTC)) + NEXT_SERVICE_INTERVAL,
        rated=rated,
    )


async def _media(session: AsyncSession, ro: RepairOrder, visible_line_ids: set | None) -> list[v.MediaView]:
    """All photos/videos for the advisor (visible_line_ids None). For the customer: shared items only, and an
    item tied to an estimate line only once that line is visible to them."""
    rows = await media_service.list_for(session, ro.id)
    if visible_line_ids is not None:
        rows = [
            m
            for m in rows
            if m.shared_at is not None and (m.estimate_line_id is None or m.estimate_line_id in visible_line_ids)
        ]
    return await media_service.views(rows)


async def customer_view(session: AsyncSession, ro: RepairOrder, *, now: datetime | None = None) -> v.CustomerRoView:
    now = now or datetime.now(UTC)
    lines, by_line, _ = await _lines_and_findings(session, ro)
    lang = ro.customer.language
    ready = is_customer_ready(Stage(ro.stage))
    return v.CustomerRoView(
        ro_id=ro.id,
        ro_number=ro.ro_number,
        vehicle=v.VehicleView(
            year=ro.vehicle.year,
            make=ro.vehicle.make,
            model=ro.vehicle.model,
            trim=ro.vehicle.trim,
            vehicle_number=ro.vehicle.vehicle_number,
        ),
        customer=v.CustomerPublic(
            first_name=ro.customer.first_name,
            language=lang,
            sms_opt_in=ro.customer.sms_opt_in and ro.customer.opt_out_at is None,
        ),
        dealership=v.DealershipView(name=ro.dealership.name),
        advisor=v.AdvisorPublic(display_name=ro.advisor.display_name) if ro.advisor else None,
        stage=ro.stage,
        customer_step=customer_step(Stage(ro.stage)).value,
        is_ready=ready,
        promise_at=ro.promise_at,
        etd=_etd(ro),
        timeline=await _timeline(session, ro, now),
        lines=[
            _line_view(line, by_line.get(line.id), lang, ro.approve_by_for_same_day)
            for line in lines
            if line.status in CUSTOMER_VISIBLE_LINE_STATUSES
        ],
        delay=await _delay(session, ro),
        questions=await _questions(session, ro),
        wrapup=await _wrapup(session, ro, lines),
        pay_url=f"{get_settings().public_base_url}/pay/{ro.id}" if ready else None,
        payment=await payment_service.build_payment_view(session, ro, lines),
        media=await _media(session, ro, {line.id for line in lines if line.status in CUSTOMER_VISIBLE_LINE_STATUSES}),
    )


async def advisor_view(session: AsyncSession, ro: RepairOrder, *, now: datetime | None = None) -> v.AdvisorRoView:
    base = await customer_view(session, ro, now=now)
    lines, by_line, findings = await _lines_and_findings(session, ro)
    lang = ro.customer.language
    messages = await session.scalars(
        select(CustomerMessage).where(CustomerMessage.ro_id == ro.id).order_by(CustomerMessage.created_at)
    )
    open_q = await session.scalars(
        select(CustomerQuestion).where(
            CustomerQuestion.ro_id == ro.id, CustomerQuestion.handoff.is_(True), CustomerQuestion.answered_at.is_(None)
        )
    )
    audit_rows = await session.scalars(
        select(AuditLog).where(AuditLog.ro_id == ro.id).order_by(AuditLog.created_at.desc()).limit(200)
    )
    events = await session.scalars(
        select(RoEvent).where(RoEvent.ro_id == ro.id).order_by(RoEvent.occurred_at.desc()).limit(200)
    )

    audit_rows = list(audit_rows)
    return v.AdvisorRoView(
        **{k: val for k, val in base.model_dump().items() if k not in ("customer", "media")},
        media=await _media(session, ro, None),
        customer=v.CustomerPrivate(
            first_name=ro.customer.first_name,
            last_name=ro.customer.last_name,
            phone_e164=ro.customer.phone_e164,
            email=ro.customer.email,
            language=lang,
            sms_opt_in=ro.customer.sms_opt_in and ro.customer.opt_out_at is None,
        ),
        all_lines=[_line_view(line, by_line.get(line.id), lang, ro.approve_by_for_same_day) for line in lines],
        findings=[
            v.FindingView(
                id=f.id,
                op_code=f.op_code,
                tech_severity=f.tech_severity,
                reading=_f(f.reading),
                reading_unit=f.reading_unit,
                spec_limit=_f(f.spec_limit),
                spec_check=f.spec_check,
                transcript=f.transcript,
                explanation_en=f.explanation_en,
                explanation_es=f.explanation_es,
                estimate_line_id=f.estimate_line_id,
            )
            for f in findings
        ],
        messages=[
            v.MessageView(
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
            for m in messages
        ],
        open_questions=[
            v.OpenQuestionView(id=q.id, question=q.question, advisor_draft=q.advisor_draft, created_at=q.created_at)
            for q in open_q
        ],
        etd_detail=v.EtdDetail(
            status=ro.etd_status,
            projected_done=ro.etd_window_start + timedelta(minutes=15) if ro.etd_window_start else None,
            approve_by_for_same_day=ro.approve_by_for_same_day,
            reasons=list(ro.etd_reasons or []),
            inputs=_latest_etd_inputs(audit_rows),
        ),
        audit=[
            v.AuditView(
                id=a.id,
                actor_type=a.actor_type,
                actor_id=a.actor_id,
                action=a.action,
                details=a.details,
                created_at=a.created_at,
            )
            for a in audit_rows
        ],
        events=[
            v.EventView(id=e.id, event_type=e.event_type, source=e.source, occurred_at=e.occurred_at, payload=e.payload)
            for e in events
        ],
    )


def _latest_etd_inputs(audit_rows: list[AuditLog]) -> dict:
    for a in audit_rows:  # newest first
        if a.action == "etd.slipped":
            return dict(a.details.get("inputs", {}))
    return {}


async def queue(
    session: AsyncSession, dealership_id: uuid.UUID, flag_minutes: int, *, now: datetime | None = None
) -> list[v.QueueItem]:
    now = now or datetime.now(UTC)
    ros = list(
        await session.scalars(
            select(RepairOrder).where(
                RepairOrder.dealership_id == dealership_id, RepairOrder.stage.not_in(["picked_up", "closed"])
            )
        )
    )
    if not ros:
        return []

    ro_ids = [ro.id for ro in ros]
    pending_counts: dict[uuid.UUID, int] = defaultdict(int)
    held_counts: dict[uuid.UUID, int] = defaultdict(int)
    for ro_id, msg_status, cnt in await session.execute(
        select(CustomerMessage.ro_id, CustomerMessage.status, func.count())
        .where(CustomerMessage.ro_id.in_(ro_ids), CustomerMessage.status.in_(["draft", "held"]))
        .group_by(CustomerMessage.ro_id, CustomerMessage.status)
    ):
        count = int(cnt or 0)
        pending_counts[ro_id] += count
        if msg_status == "held":
            held_counts[ro_id] += count

    open_q_counts: dict[uuid.UUID, int] = {
        ro_id: int(cnt or 0)
        for ro_id, cnt in await session.execute(
            select(CustomerQuestion.ro_id, func.count())
            .where(
                CustomerQuestion.ro_id.in_(ro_ids),
                CustomerQuestion.handoff.is_(True),
                CustomerQuestion.answered_at.is_(None),
            )
            .group_by(CustomerQuestion.ro_id)
        )
    }
    mismatch_counts: dict[uuid.UUID, int] = {
        ro_id: int(cnt or 0)
        for ro_id, cnt in await session.execute(
            select(InspectionFinding.ro_id, func.count())
            .where(
                InspectionFinding.ro_id.in_(ro_ids),
                InspectionFinding.spec_check == SpecResult.MISMATCH.value,
            )
            .group_by(InspectionFinding.ro_id)
        )
    }
    oldest_sent_by_ro: dict[uuid.UUID, datetime | None] = {
        ro_id: min_sent
        for ro_id, min_sent in await session.execute(
            select(CustomerMessage.ro_id, func.min(CustomerMessage.sent_at))
            .join(EstimateLine, EstimateLine.id == CustomerMessage.estimate_line_id)
            .where(
                CustomerMessage.ro_id.in_(ro_ids),
                CustomerMessage.kind == "estimate",
                CustomerMessage.status == "sent",
                EstimateLine.status == "sent",
            )
            .group_by(CustomerMessage.ro_id)
        )
    }

    items: list[v.QueueItem] = []
    for ro in ros:
        pending = pending_counts[ro.id]
        held = held_counts[ro.id]
        open_q = open_q_counts.get(ro.id, 0)
        mismatches = mismatch_counts.get(ro.id, 0)
        oldest_sent = oldest_sent_by_ro.get(ro.id)
        waiting = int((now - oldest_sent).total_seconds() // 60) if oldest_sent else None

        attention: list[str] = []
        if held:
            attention.append("held")
        if open_q:
            attention.append("question")
        if mismatches:
            attention.append("spec_mismatch")
        if ro.frustration_flag:
            attention.append("frustration")
        if oldest_sent and decision_wait_flagged(oldest_sent, now, flag_minutes):
            attention.append("decision_wait")
        if ro.etd_status != "on_track":
            attention.append("delay")

        items.append(
            v.QueueItem(
                ro_id=ro.id,
                ro_number=ro.ro_number,
                customer_first_name=ro.customer.first_name,
                vehicle=ro.vehicle.label,
                stage=ro.stage,
                etd=_etd(ro),
                frustration_flag=ro.frustration_flag,
                pending_messages=int(pending or 0),
                held_messages=int(held or 0),
                open_questions=int(open_q or 0),
                spec_mismatches=int(mismatches or 0),
                decision_waiting_minutes=waiting,
                promise_at=ro.promise_at,
                attention=attention,
            )
        )

    rank = {"held": 0, "question": 1, "spec_mismatch": 2, "frustration": 3, "decision_wait": 4, "delay": 5}
    items.sort(key=lambda i: (min((rank[a] for a in i.attention), default=9), -i.pending_messages, i.promise_at))
    return items
