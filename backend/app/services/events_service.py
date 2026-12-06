"""DMS event ingestion: the single entry point for everything that happens to an RO.

ingest() is idempotent per (ro_id, idempotency_key), applies the stage machine,
writes the debounced milestone, runs the type-specific handler, recomputes
ETD when work or parts changed, and broadcasts.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import new_customer_token, token_expiry
from app.domain.debounce import visible_after
from app.domain.policy import MessageKind
from app.domain.stages import (
    CUSTOMER_STEP_ORDER,
    CustomerStep,
    EventType,
    InvalidTransition,
    Stage,
    apply_event,
    customer_step,
)
from app.intel.llm import LLM
from app.intel.transcribe import Transcriber
from app.models import Customer, EstimateLine, RepairOrder, RoEvent, RoMilestone, Vehicle
from app.services import audit, estimate_service, etd_service, findings_service, messaging, realtime

log = logging.getLogger(__name__)


@dataclass(slots=True)
class Deps:
    llm: LLM
    transcriber: Transcriber | None
    http: httpx.AsyncClient | None


@dataclass(slots=True)
class IngestResult:
    ro: RepairOrder
    duplicate: bool
    messages_created: int


# Events after which shop time or parts changed, so ETD must be recomputed.
_ETD_RELEVANT = {
    EventType.ESTIMATE_CREATED,
    EventType.PARTS_HOLD,
    EventType.PARTS_ARRIVED,
    EventType.REPAIR_STARTED,
    EventType.TECH_CLOCK_ON,
    EventType.QC_PASSED,
}


async def ingest(
    session: AsyncSession,
    deps: Deps,
    *,
    event_type: str,
    ro_id: uuid.UUID | None,
    source: str,
    idempotency_key: str,
    payload: dict[str, Any],
    occurred_at: datetime | None,
) -> IngestResult:
    etype = EventType(event_type)
    occurred_at = occurred_at or datetime.now(UTC)

    if etype is EventType.RO_OPENED:
        ro = await _open_ro(session, payload, source=source, idempotency_key=idempotency_key, occurred_at=occurred_at)
        await realtime.ro_updated(deps.http, str(ro.id), str(ro.dealership_id), "milestone")
        return IngestResult(ro, duplicate=False, messages_created=1)

    if ro_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "ro_id is required for this event type")

    ro = await session.scalar(select(RepairOrder).where(RepairOrder.id == ro_id).with_for_update(of=RepairOrder))
    if ro is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown repair order")

    existing = await session.scalar(
        select(RoEvent).where(RoEvent.ro_id == ro.id, RoEvent.idempotency_key == idempotency_key)
    )
    if existing is not None:
        return IngestResult(ro, duplicate=True, messages_created=0)

    event = RoEvent(
        ro_id=ro.id,
        event_type=etype.value,
        source=source,
        payload=payload,
        idempotency_key=idempotency_key,
        occurred_at=occurred_at,
    )
    session.add(event)
    await session.flush()

    try:
        transition = apply_event(
            Stage(ro.stage), etype, stage_before_hold=Stage(ro.stage_before_hold) if ro.stage_before_hold else None
        )
    except InvalidTransition as exc:
        event.error = str(exc)
        event.processed_at = datetime.now(UTC)
        await session.flush()
        await session.commit()
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc

    if etype is EventType.PARTS_HOLD and Stage(ro.stage) is not Stage.PARTS_HOLD:
        ro.stage_before_hold = ro.stage
    if etype is EventType.PARTS_ARRIVED:
        ro.stage_before_hold = None
    ro.stage = transition.next.value

    if transition.customer_step_changed or transition.previous != transition.next:
        session.add(
            RoMilestone(
                ro_id=ro.id, stage=transition.next.value, visible_after=visible_after(transition.next, occurred_at)
            )
        )

    messages = await _handle(session, deps, ro, etype, payload, occurred_at, previous=transition.previous)

    if etype in _ETD_RELEVANT:
        before = ro.etd_status
        await etd_service.recompute(session, ro, now=occurred_at)
        if before == "on_track" and ro.etd_status != "on_track":
            messages += 1

    event.processed_at = datetime.now(UTC)
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type=source,
        action=f"event.{etype.value}",
        details={"from": transition.previous.value, "to": transition.next.value},
    )
    await session.flush()
    await realtime.ro_updated(deps.http, str(ro.id), str(ro.dealership_id), _reason(etype))
    return IngestResult(ro, duplicate=False, messages_created=messages)


def _reason(etype: EventType) -> str:
    return {
        EventType.MPI_UPLOADED: "estimate",
        EventType.ESTIMATE_CREATED: "estimate",
        EventType.PARTS_HOLD: "etd",
        EventType.PARTS_ARRIVED: "etd",
        EventType.VEHICLE_STAGED: "ready",
    }.get(etype, "milestone")


async def _open_ro(
    session: AsyncSession, p: dict[str, Any], *, source: str, idempotency_key: str, occurred_at: datetime
) -> RepairOrder:
    settings = get_settings()
    customer = await session.get(Customer, uuid.UUID(str(p["customer_id"])))
    vehicle = await session.get(Vehicle, uuid.UUID(str(p["vehicle_id"])))
    if customer is None or vehicle is None or vehicle.customer_id != customer.id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "customer/vehicle mismatch")

    dup = await session.scalar(
        select(RepairOrder).where(
            RepairOrder.dealership_id == customer.dealership_id, RepairOrder.ro_number == str(p["ro_number"])
        )
    )
    if dup is not None:
        return dup

    raw, digest = new_customer_token()
    promise_at = datetime.fromisoformat(str(p["promise_at"]))
    ro = RepairOrder(
        dealership_id=customer.dealership_id,
        customer_id=customer.id,
        vehicle_id=vehicle.id,
        advisor_id=uuid.UUID(str(p["advisor_id"])) if p.get("advisor_id") else None,
        ro_number=str(p["ro_number"]),
        promise_at=promise_at,
        access_token_hash=digest,
        token_expires_at=token_expiry(settings),
        opened_at=occurred_at,
    )
    session.add(ro)
    await session.flush()
    await session.refresh(ro, attribute_names=["dealership", "customer", "vehicle", "advisor"])

    link = f"{settings.public_base_url}/c/{raw}"
    # The raw link is kept only on the opening event so the dealer panel can show it again (demo convenience).
    session.add(
        RoEvent(
            ro_id=ro.id,
            event_type=EventType.RO_OPENED.value,
            source=source,
            payload={**p, "customer_link": link},
            idempotency_key=idempotency_key,
            occurred_at=occurred_at,
            processed_at=datetime.now(UTC),
        )
    )
    session.add(RoMilestone(ro_id=ro.id, stage=Stage.CHECKED_IN.value, visible_after=occurred_at))

    booked = [
        {
            "op_code": b["op_code"],
            "description": b.get("description"),
            "labor_hours": b.get("labor_hours"),
            "menu": b["op_code"] != "OTHER",
        }
        for b in p.get("booked_lines", [])
    ]
    booked = [{k: v for k, v in b.items() if v is not None} for b in booked]
    if booked:
        await estimate_service.create_lines(session, ro, booked, created_by=None, is_asr=False)

    await etd_service.recompute(session, ro, now=occurred_at)
    await messaging.draft_message(
        session, ro, kind=MessageKind.CHECKED_IN, text=messaging.checked_in_text(ro, link), now=occurred_at
    )
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type=source,
        action="event.ro_opened",
        details={"ro_number": ro.ro_number, "promise_at": promise_at.isoformat()},
    )
    # Expose the raw link once, for the simulator response, without persisting it.
    ro.__dict__["_customer_link"] = link
    return ro


async def _handle(
    session: AsyncSession,
    deps: Deps,
    ro: RepairOrder,
    etype: EventType,
    p: dict[str, Any],
    now: datetime,
    *,
    previous: Stage,
) -> int:
    """Type-specific side effects. Returns number of customer messages drafted."""
    if etype is EventType.TECH_CLOCK_ON and Stage(ro.stage) is Stage.IN_BAY and previous is not Stage.IN_BAY:
        # Entering the bay for the first time (not a clock-off/clock-on flicker).
        await messaging.draft_message(session, ro, kind=MessageKind.IN_BAY, text=messaging.in_bay_text(ro), now=now)
        return 1

    if etype is EventType.MPI_UPLOADED:
        await findings_service.record_findings(
            session, ro, list(p.get("findings", [])), llm=deps.llm, transcriber=deps.transcriber
        )
        return 0

    if etype is EventType.ESTIMATE_CREATED:
        lines = await estimate_service.create_lines(
            session, ro, list(p.get("lines", [])), created_by=str(ro.advisor_id) if ro.advisor_id else None
        )
        await etd_service.recompute(session, ro, now=now)  # approve-by must exist before the card text
        drafted = await estimate_service.draft_cards(session, ro, lines)
        if any(line.status == "sent" for line in lines) and Stage(ro.stage) is Stage.QUOTE:
            ro.stage = Stage.AWAITING_DECISION.value
            session.add(RoMilestone(ro_id=ro.id, stage=ro.stage, visible_after=now))
        return drafted

    if etype is EventType.PARTS_HOLD:
        line = await session.scalar(
            select(EstimateLine).where(EstimateLine.ro_id == ro.id, EstimateLine.op_code == str(p["op_code"]))
        )
        if line is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"no estimate line for op code {p['op_code']}")
        line.parts_in_stock = False
        line.parts_eta = datetime.fromisoformat(str(p["eta"])) if p.get("eta") else None
        return 0

    if etype is EventType.PARTS_ARRIVED:
        for line in await session.scalars(
            select(EstimateLine).where(EstimateLine.ro_id == ro.id, EstimateLine.op_code == str(p["op_code"]))
        ):
            line.parts_in_stock = True
            line.parts_eta = None
        return 0

    if etype is EventType.QC_PASSED:
        for line in await session.scalars(
            select(EstimateLine).where(EstimateLine.ro_id == ro.id, EstimateLine.status == "approved")
        ):
            line.status = "completed"
        return 0

    if etype is EventType.VEHICLE_STAGED:
        ro.staged_at = now
        await messaging.draft_message(session, ro, kind=MessageKind.READY, text=messaging.ready_text(ro), now=now)
        return 1

    if etype is EventType.VEHICLE_PICKED_UP:
        ro.picked_up_at = now
        await messaging.draft_message(session, ro, kind=MessageKind.WRAPUP, text=messaging.wrapup_text(ro), now=now)
        return 1

    if etype is EventType.RO_CLOSED:
        ro.closed_at = now
        return 0

    return 0


# ---------------------------------------------------------------------------
# Advisor sets the customer step by hand
# ---------------------------------------------------------------------------

_MAX_HOPS = 12  # more than the longest path through the stage machine


async def advance_to_step(
    session: AsyncSession, deps: Deps, ro: RepairOrder, target: CustomerStep, *, advisor_id: str
) -> int:
    """Move `ro` forward until its customer step is `target`. Returns messages drafted.

    Each hop is an ordinary DMS event through ingest(), so milestones, message
    drafts, ETD and the audit log behave exactly as if the shop floor sent it.
    Stages only move forward: the stage machine has no way back.
    """
    order = list(CUSTOMER_STEP_ORDER)
    if order.index(customer_step(Stage(ro.stage))) > order.index(target):
        raise HTTPException(status.HTTP_409_CONFLICT, "stages can only move forward")

    drafted = 0
    for _ in range(_MAX_HOPS):
        stage = Stage(ro.stage)
        if customer_step(stage) is target:
            break
        if target is CustomerStep.DECISION and stage in (Stage.INSPECTION, Stage.QUOTE):
            # No DMS event lands here without an estimate card; the advisor is saying the customer now owes a decision.
            ro.stage = Stage.AWAITING_DECISION.value
            session.add(RoMilestone(ro_id=ro.id, stage=ro.stage, visible_after=datetime.now(UTC)))
            await audit.record(
                session,
                ro_id=ro.id,
                actor_type="advisor",
                action="event.manual_decision",
                details={"from": stage.value, "to": ro.stage, "advisor_id": advisor_id},
            )
            continue
        etype, payload = await _next_hop(session, ro, stage)
        result = await ingest(
            session,
            deps,
            event_type=etype.value,
            ro_id=ro.id,
            source="advisor",
            idempotency_key=f"advisor-step-{uuid.uuid4()}",
            payload=payload,
            occurred_at=None,
        )
        drafted += result.messages_created
    else:
        raise HTTPException(status.HTTP_409_CONFLICT, f"could not reach {target.value} from {ro.stage}")

    # The advisor confirmed this by hand, so skip the clock-flicker debounce and show it now.
    now = datetime.now(UTC)
    await session.execute(
        update(RoMilestone).where(RoMilestone.ro_id == ro.id, RoMilestone.visible_after > now).values(visible_after=now)
    )
    await session.flush()
    return drafted


async def _next_hop(session: AsyncSession, ro: RepairOrder, stage: Stage) -> tuple[EventType, dict[str, Any]]:
    """The one event that moves `stage` one step closer to done."""
    if stage in (Stage.CHECKED_IN, Stage.DISPATCHED):
        return EventType.TECH_CLOCK_ON, {}
    if stage is Stage.IN_BAY:
        return EventType.MPI_UPLOADED, {"findings": []}
    if stage in (Stage.INSPECTION, Stage.QUOTE, Stage.AWAITING_DECISION):
        return EventType.REPAIR_STARTED, {}
    if stage is Stage.PARTS_HOLD:
        held = await session.scalar(
            select(EstimateLine.op_code).where(EstimateLine.ro_id == ro.id, EstimateLine.parts_in_stock.is_(False))
        )
        return EventType.PARTS_ARRIVED, {"op_code": held or ""}
    if stage is Stage.REPAIR:
        return EventType.QC_PASSED, {}
    if stage is Stage.QC:
        return EventType.VEHICLE_STAGED, {}
    if stage is Stage.STAGED:
        return EventType.VEHICLE_PICKED_UP, {}
    raise HTTPException(status.HTTP_409_CONFLICT, f"no next stage after {stage.value}")
