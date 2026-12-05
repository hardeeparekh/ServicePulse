"""Policy gate: every customer-facing message passes through here exactly once.

Decides whether a drafted message is
  * SEND       the dealership allows auto-send for this kind and nothing blocks it
  * QUEUE      goes to the advisor queue as a draft (the default for everything)
  * HOLD       advisor must look before it can go (safety, high value, spec mismatch)
  * SUPPRESS   never send (customer opted out)
and whether delivery must wait for quiet hours to end.

It also enforces the price lock in code, before the database trigger does, so
the failure is a clear domain error rather than a SQL exception.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta
from enum import StrEnum
from zoneinfo import ZoneInfo

from app.domain.spec_check import Severity, SpecResult

_MONEY = re.compile(r"\$\s?([0-9]{1,3}(?:,[0-9]{3})*|[0-9]+)(?:\.([0-9]{2}))?")


class MessageKind(StrEnum):
    CHECKED_IN = "checked_in"
    IN_BAY = "in_bay"
    ESTIMATE = "estimate"
    DELAY = "delay"
    READY = "ready"
    WRAPUP = "wrapup"
    ANSWER = "answer"
    REMINDER = "reminder"


STATUS_KINDS: frozenset[MessageKind] = frozenset(
    {MessageKind.CHECKED_IN, MessageKind.IN_BAY, MessageKind.READY, MessageKind.WRAPUP}
)


class Verdict(StrEnum):
    SEND = "send"
    QUEUE = "queue"
    HOLD = "hold"
    SUPPRESS = "suppress"


class PriceLockViolation(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class DealershipPolicy:
    timezone: str
    quiet_start: time
    quiet_end: time
    auto_send_status_updates: bool = False
    auto_send_estimates: bool = False
    advisor_hold_threshold_cents: int = 50_000


@dataclass(frozen=True, slots=True)
class CustomerConsent:
    sms_opt_in: bool
    opted_out: bool


@dataclass(frozen=True, slots=True)
class EstimateContext:
    total_cents: int
    severity: Severity
    spec_result: SpecResult


@dataclass(slots=True)
class Decision:
    verdict: Verdict
    reasons: list[str] = field(default_factory=list)
    deliver_after: datetime | None = None  # set when quiet hours delay delivery


def assert_price_lock(text: str, total_cents: int | None) -> None:
    """Every dollar amount in `text` must equal the DMS total. Raise otherwise.

    A message without an estimate (status update) may not contain any price.
    """
    for match in _MONEY.finditer(text):
        dollars, cents = match.group(1).replace(",", ""), match.group(2) or "00"
        found = int(dollars) * 100 + int(cents)
        if total_cents is None:
            raise PriceLockViolation(f"message contains a price (${dollars}.{cents}) but has no estimate")
        if found != total_cents:
            raise PriceLockViolation(
                f"message says ${dollars}.{cents} but the DMS estimate total is ${total_cents / 100:,.2f}"
            )


def next_allowed_send(now: datetime, policy: DealershipPolicy) -> datetime | None:
    """Return when quiet hours end if `now` falls inside them, else None."""
    tz = ZoneInfo(policy.timezone)
    local = now.astimezone(tz)
    t = local.time()
    start, end = policy.quiet_start, policy.quiet_end

    if start <= end:  # same-day window, e.g. 13:00-14:00
        inside = start <= t < end
        end_day = local.date()
    else:  # overnight window, e.g. 21:00-08:00
        inside = t >= start or t < end
        end_day = local.date() + timedelta(days=1) if t >= start else local.date()

    if not inside:
        return None
    return datetime.combine(end_day, end, tzinfo=tz).astimezone(now.tzinfo)


def evaluate(
    *,
    kind: MessageKind,
    text: str,
    now: datetime,
    policy: DealershipPolicy,
    consent: CustomerConsent,
    estimate: EstimateContext | None = None,
) -> Decision:
    reasons: list[str] = []

    # 1. consent is absolute
    if consent.opted_out or not consent.sms_opt_in:
        return Decision(Verdict.SUPPRESS, ["customer has not opted in to texts"])

    # 2. price lock, in code and again in the database
    assert_price_lock(text, estimate.total_cents if estimate else None)

    # 3. holds that no auto-send setting can bypass
    if kind is MessageKind.ESTIMATE:
        if estimate is None:
            raise ValueError("estimate messages need an EstimateContext")
        if estimate.spec_result is SpecResult.MISMATCH:
            reasons.append("technician reading disagrees with the OEM spec table")
        if estimate.severity is Severity.SAFETY:
            reasons.append("safety-critical item")
        if estimate.total_cents >= policy.advisor_hold_threshold_cents:
            reasons.append(f"estimate ${estimate.total_cents / 100:,.2f} is at or above the advisor threshold")
        if reasons:
            return Decision(Verdict.HOLD, reasons, deliver_after=None)

    # 4. auto-send only where the store opted in; everything else queues
    auto = (kind in STATUS_KINDS and policy.auto_send_status_updates) or (
        kind is MessageKind.ESTIMATE and policy.auto_send_estimates
    )
    # Delay alerts and answers always wait for an advisor tap: they commit the
    # store to a time or a fact.
    if kind in (MessageKind.DELAY, MessageKind.ANSWER):
        auto = False

    verdict = Verdict.SEND if auto else Verdict.QUEUE
    if not auto:
        reasons.append("dealership requires advisor approval for this message kind")

    # 5. quiet hours delay delivery but do not change the verdict
    deliver_after = next_allowed_send(now, policy)
    if deliver_after:
        deliver_local = deliver_after.astimezone(ZoneInfo(policy.timezone)).strftime("%I:%M %p").lstrip("0")
        reasons.append(f"inside quiet hours; deliver after {deliver_local}")

    return Decision(verdict, reasons, deliver_after)


def decision_wait_flagged(sent_at: datetime, now: datetime, flag_after_minutes: int) -> bool:
    """True when an estimate has waited on the customer long enough to flag."""
    return now - sent_at >= timedelta(minutes=flag_after_minutes)


def frustration_flag(page_opens_last_hour: int, repeat_questions: int) -> bool:
    """Cheap heuristic; tune in pilot. Many refreshes or asking twice = call is coming."""
    return page_opens_last_hour >= 6 or repeat_questions >= 2


__all__ = [
    "CustomerConsent",
    "DealershipPolicy",
    "Decision",
    "EstimateContext",
    "MessageKind",
    "PriceLockViolation",
    "Verdict",
    "assert_price_lock",
    "decision_wait_flagged",
    "evaluate",
    "frustration_flag",
    "next_allowed_send",
]
