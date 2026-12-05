"""Bridge between the database and app.domain.etd.

Builds the pure inputs, runs the score, persists the result on the RO, and
drafts a delay message the first time an RO slips off track.
"""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.etd import EtdAssessment, EtdStatus, LineState, Overrun, ShopDay, WorkLine, score
from app.domain.policy import MessageKind
from app.models import EstimateLine, OpCodeHistory, RepairOrder, ShopCapacity
from app.services import audit, messaging

DEFAULT_OPEN = time(7, 30)
DEFAULT_CLOSE = time(18, 0)
DEFAULT_BAYS = 4

_LINE_STATE = {
    "approved": LineState.APPROVED,
    "sent": LineState.PENDING,
    "completed": LineState.COMPLETED,
}


def _work_lines(lines: list[EstimateLine]) -> list[WorkLine]:
    out: list[WorkLine] = []
    for line in lines:
        if not line.is_asr:
            state = LineState.BOOKED
        elif line.status in _LINE_STATE:
            state = _LINE_STATE[line.status]
        else:
            continue  # draft / deferred / declined do not consume shop time
        out.append(
            WorkLine(
                op_code=line.op_code,
                labor_hours=float(line.labor_hours),
                state=state,
                parts_in_stock=line.parts_in_stock,
                parts_eta=line.parts_eta,
            )
        )
    return out


async def _shop_day(session: AsyncSession, ro: RepairOrder, now: datetime) -> ShopDay:
    tz = ZoneInfo(ro.dealership.timezone)
    today = now.astimezone(tz).date()
    row = await session.get(ShopCapacity, (ro.dealership_id, today))
    if row:
        open_at, close_at, bays, booked = row.open_at, row.close_at, row.bay_count, float(row.booked_hours)
    else:
        open_at = datetime.combine(today, DEFAULT_OPEN, tzinfo=tz)
        close_at = datetime.combine(today, DEFAULT_CLOSE, tzinfo=tz)
        bays, booked = DEFAULT_BAYS, 0.0
    return ShopDay(
        open_at=open_at,
        close_at=close_at,
        bay_count=bays,
        booked_hours=booked,
        next_open_at=datetime.combine(today + timedelta(days=1), DEFAULT_OPEN, tzinfo=tz),
    )


async def _overruns(session: AsyncSession, ro: RepairOrder) -> dict[str, Overrun]:
    rows = await session.execute(
        select(
            OpCodeHistory.op_code,
            func.count(),
            func.avg((OpCodeHistory.actual_hours - OpCodeHistory.planned_hours) / OpCodeHistory.planned_hours),
        )
        .where(OpCodeHistory.dealership_id == ro.dealership_id, OpCodeHistory.planned_hours > 0)
        .group_by(OpCodeHistory.op_code)
    )
    return {code: Overrun(code, int(n), float(avg or 0)) for code, n, avg in rows}


async def recompute(session: AsyncSession, ro: RepairOrder, *, now: datetime | None = None) -> EtdAssessment:
    # Work in the dealership's timezone so reason strings ("part arrives 2:30 PM") read locally.
    tz = ZoneInfo(ro.dealership.timezone)
    now = (now or datetime.now(UTC)).astimezone(tz)
    lines = list(await session.scalars(select(EstimateLine).where(EstimateLine.ro_id == ro.id)))
    work = [
        WorkLine(
            w.op_code, w.labor_hours, w.state, w.parts_in_stock, w.parts_eta.astimezone(tz) if w.parts_eta else None
        )
        for w in _work_lines(lines)
    ]
    assessment = score(
        now=now,
        promise_at=ro.promise_at.astimezone(tz),
        lines=work,
        shop=await _shop_day(session, ro, now),
        overruns=await _overruns(session, ro),
    )

    previous = ro.etd_status
    ro.etd_status = assessment.status.value
    ro.etd_window_start = assessment.window_start
    ro.etd_window_end = assessment.window_end
    ro.etd_reasons = assessment.reasons
    ro.approve_by_for_same_day = assessment.approve_by_same_day
    await session.flush()

    if previous == EtdStatus.ON_TRACK.value and assessment.status is not EtdStatus.ON_TRACK:
        await audit.record(
            session,
            ro_id=ro.id,
            actor_type="system",
            action="etd.slipped",
            details={
                "from": previous,
                "to": assessment.status.value,
                "reasons": assessment.reasons,
                "inputs": assessment.inputs,
            },
        )
        reason = assessment.reasons[0] if assessment.reasons else None
        await messaging.draft_message(
            session, ro, kind=MessageKind.DELAY, text=messaging.delay_text(ro, reason), now=now
        )
    return assessment


async def override_window(
    session: AsyncSession, ro: RepairOrder, *, start: datetime, end: datetime, advisor_id: str, note: str | None
) -> None:
    """Advisor-chosen window wins until the next event recomputes."""
    before = {"start": ro.etd_window_start, "end": ro.etd_window_end}
    ro.etd_window_start, ro.etd_window_end = start, end
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="advisor",
        actor_id=advisor_id,
        action="etd.override",
        details={
            "before": {k: v.isoformat() if v else None for k, v in before.items()},
            "after": {"start": start.isoformat(), "end": end.isoformat()},
            "note": note,
        },
    )
