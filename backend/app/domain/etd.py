"""Estimated time of delivery (ETD) risk score.

Rules first, learned later. This module is a deterministic calculation over
RO facts the DMS already has. It is not an LLM and does not call one. When a
pilot store provides real RO history, a scikit-learn model with the same
inputs can replace `score()` behind the same `EtdAssessment` contract.

Inputs
  * promise_at             advisor's promised pickup time
  * lines                  booked + approved + pending work with labor hours and parts status
  * shop                   today's open/close, bay count, hours already booked
  * overrun_by_op_code     average (actual - planned) / planned from history
  * now

Outputs
  * status                 on_track | at_risk | late
  * projected_done         when the car should be staged at the front
  * window                 customer-facing pickup window around projected_done
  * approve_by_same_day    latest time pending ASR work can be approved and still finish today
  * reasons                plain sentences the advisor sees
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from enum import StrEnum

QC_AND_WASH = timedelta(minutes=30)
AT_RISK_MARGIN = timedelta(minutes=30)  # projected within this of the promise = at risk
LATE_GRACE = timedelta(minutes=15)  # projected past promise by more than this = late
WINDOW_BEFORE = timedelta(minutes=15)
WINDOW_AFTER = timedelta(minutes=45)
MIN_HISTORY_FOR_OVERRUN = 5  # below this, ignore the op-code's history
OVERRUN_CAP = 0.5  # never inflate by more than +50 %


class EtdStatus(StrEnum):
    ON_TRACK = "on_track"
    AT_RISK = "at_risk"
    LATE = "late"


class LineState(StrEnum):
    BOOKED = "booked"  # original work order, always done
    APPROVED = "approved"  # ASR the customer said yes to
    PENDING = "pending"  # ASR waiting on the customer
    COMPLETED = "completed"


@dataclass(frozen=True, slots=True)
class WorkLine:
    op_code: str
    labor_hours: float
    state: LineState
    parts_in_stock: bool = True
    parts_eta: datetime | None = None  # when not in stock


@dataclass(frozen=True, slots=True)
class ShopDay:
    open_at: datetime
    close_at: datetime
    bay_count: int
    booked_hours: float  # labor hours already committed today, all ROs
    next_open_at: datetime  # tomorrow's opening, for spill-over


@dataclass(frozen=True, slots=True)
class Overrun:
    op_code: str
    sample_size: int
    avg_overrun_pct: float  # 0.25 == runs 25 % longer than planned on average


@dataclass(slots=True)
class EtdAssessment:
    status: EtdStatus
    projected_done: datetime
    window_start: datetime
    window_end: datetime
    approve_by_same_day: datetime | None
    reasons: list[str] = field(default_factory=list)
    inputs: dict = field(default_factory=dict)  # for the audit log / advisor "why"


def _effective_hours(lines: Iterable[WorkLine], overruns: dict[str, Overrun]) -> tuple[float, list[str]]:
    total = 0.0
    notes: list[str] = []
    for line in lines:
        factor = 1.0
        ov = overruns.get(line.op_code)
        if ov and ov.sample_size >= MIN_HISTORY_FOR_OVERRUN and ov.avg_overrun_pct > 0:
            pct = min(ov.avg_overrun_pct, OVERRUN_CAP)
            factor += pct
            if pct >= 0.2:
                notes.append(f"{line.op_code} usually runs {pct:.0%} longer than planned here")
        total += line.labor_hours * factor
    return total, notes


def _fmt_time(dt: datetime) -> str:
    return dt.strftime("%I:%M %p").lstrip("0")


def _latest_parts_eta(lines: Iterable[WorkLine], now: datetime) -> tuple[datetime | None, list[str], bool]:
    """Return the latest ETA among out-of-stock parts, reasons, and whether an ETA is missing."""
    latest: datetime | None = None
    reasons: list[str] = []
    missing = False
    for line in lines:
        if line.parts_in_stock:
            continue
        if line.parts_eta is None:
            missing = True
            reasons.append(f"{line.op_code}: part not in stock and no ETA yet")
            continue
        if latest is None or line.parts_eta > latest:
            latest = line.parts_eta
        if line.parts_eta > now:
            reasons.append(f"{line.op_code}: part arrives {_fmt_time(line.parts_eta)}")
    return latest, reasons, missing


def _queue_wait(shop: ShopDay, now: datetime) -> timedelta:
    """How long this RO waits for a bay, given what the shop has already booked.

    Simple capacity model: bay-hours left today = bays x hours to close.
    Anything booked beyond that pushes new work back, spread across the bays.
    """
    hours_to_close = max(0.0, (shop.close_at - now).total_seconds() / 3600)
    bay_hours_left = hours_to_close * shop.bay_count
    excess = max(0.0, shop.booked_hours - bay_hours_left)
    return timedelta(hours=excess / shop.bay_count) if excess else timedelta()


def _schedule(start: datetime, hours: float, shop: ShopDay) -> datetime:
    """Place `hours` of work from `start`, spilling into the next business day if needed."""
    end = start + timedelta(hours=hours)
    if end <= shop.close_at:
        return end
    # Work that does not fit today continues at next opening.
    fits_today = max(0.0, (shop.close_at - start).total_seconds() / 3600)
    remaining = hours - fits_today
    return shop.next_open_at + timedelta(hours=remaining)


def score(
    *,
    now: datetime,
    promise_at: datetime,
    lines: list[WorkLine],
    shop: ShopDay,
    overruns: dict[str, Overrun] | None = None,
) -> EtdAssessment:
    overruns = overruns or {}
    reasons: list[str] = []

    active = [ln for ln in lines if ln.state in (LineState.BOOKED, LineState.APPROVED)]
    pending = [ln for ln in lines if ln.state is LineState.PENDING]

    # 1. parts gate: nothing starts before the last needed part is here
    parts_eta, parts_reasons, eta_missing = _latest_parts_eta(active, now)
    reasons.extend(parts_reasons)
    work_start = max(now, parts_eta) if parts_eta else now

    # 2. bay availability
    wait = _queue_wait(shop, now)
    if wait >= timedelta(minutes=20):
        reasons.append(f"bays are booked out; about {int(wait.total_seconds() // 60)} min wait for a bay")
    work_start += wait

    # 3. labor with historical over-run
    hours, overrun_notes = _effective_hours(active, overruns)
    reasons.extend(overrun_notes)

    # 4. place the work on the calendar, then QC + wash
    projected_done = _schedule(work_start, hours, shop) + QC_AND_WASH

    # 5. status
    if eta_missing:
        status = EtdStatus.AT_RISK
    elif projected_done > promise_at + LATE_GRACE:
        status = EtdStatus.LATE
        reasons.append(f"projected ready {_fmt_time(projected_done)}, promise was {_fmt_time(promise_at)}")
    elif projected_done > promise_at - AT_RISK_MARGIN:
        status = EtdStatus.AT_RISK
        reasons.append("little slack left before the promised time")
    else:
        status = EtdStatus.ON_TRACK

    if projected_done.date() != promise_at.date() and status is EtdStatus.LATE:
        reasons.append("work will not finish today")

    # 6. same-day approval deadline for pending ASR work
    approve_by = _approve_by_same_day(now, pending, active_done=projected_done, shop=shop, overruns=overruns)

    # Customer-facing window: never earlier than the promise for an on-track RO,
    # so we do not tempt an early arrival; round to 5 minutes.
    anchor = max(projected_done, promise_at) if status is EtdStatus.ON_TRACK else projected_done
    anchor = _round_up(anchor, minutes=5)
    window_start = anchor - WINDOW_BEFORE
    window_end = anchor + WINDOW_AFTER

    return EtdAssessment(
        status=status,
        projected_done=projected_done,
        window_start=window_start,
        window_end=window_end,
        approve_by_same_day=approve_by,
        reasons=reasons,
        inputs={
            "now": now.isoformat(),
            "promise_at": promise_at.isoformat(),
            "active_hours": round(hours, 2),
            "pending_lines": [ln.op_code for ln in pending],
            "parts_eta": parts_eta.isoformat() if parts_eta else None,
            "queue_wait_min": int(wait.total_seconds() // 60),
            "booked_hours": shop.booked_hours,
            "bay_count": shop.bay_count,
        },
    )


def _approve_by_same_day(
    now: datetime,
    pending: list[WorkLine],
    *,
    active_done: datetime,
    shop: ShopDay,
    overruns: dict[str, Overrun],
) -> datetime | None:
    """Latest moment the customer can approve all pending lines and still leave today.

    None when it cannot happen today (parts arrive after close, or no time left).
    The pending work runs after the already-active work finishes.
    """
    if not pending:
        return None
    parts_eta, _, eta_missing = _latest_parts_eta(pending, now)
    if eta_missing:
        return None
    hours, _ = _effective_hours(pending, overruns)
    must_finish_by = shop.close_at - QC_AND_WASH
    latest_start = must_finish_by - timedelta(hours=hours)
    # cannot start before active work is done, nor before parts arrive
    earliest_start = max(active_done - QC_AND_WASH, parts_eta or now, now)
    if earliest_start > latest_start:
        return None
    # approval must land before the latest start; give the advisor 10 min to dispatch
    deadline = latest_start - timedelta(minutes=10)
    return deadline if deadline > now else None


def _round_up(dt: datetime, *, minutes: int) -> datetime:
    discard = timedelta(minutes=dt.minute % minutes, seconds=dt.second, microseconds=dt.microsecond)
    if discard:
        dt += timedelta(minutes=minutes) - discard
    return dt
