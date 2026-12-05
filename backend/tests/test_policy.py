from datetime import datetime, time
from zoneinfo import ZoneInfo

import pytest

from app.domain.policy import (
    CustomerConsent,
    DealershipPolicy,
    EstimateContext,
    MessageKind,
    PriceLockViolation,
    Verdict,
    assert_price_lock,
    evaluate,
    next_allowed_send,
)
from app.domain.spec_check import Severity, SpecResult

TZ = ZoneInfo("America/Los_Angeles")
POLICY = DealershipPolicy(timezone="America/Los_Angeles", quiet_start=time(21), quiet_end=time(8))
OK = CustomerConsent(sms_opt_in=True, opted_out=False)
NOON = datetime(2026, 3, 10, 12, tzinfo=TZ)


def est(total=24900, severity=Severity.YELLOW, spec=SpecResult.PASS):
    return EstimateContext(total_cents=total, severity=severity, spec_result=spec)


def test_price_lock_accepts_exact_total_and_rejects_others():
    assert_price_lock("Pads come to $249.00 including tax.", 24900)
    assert_price_lock("Total $1,249.00", 124900)
    with pytest.raises(PriceLockViolation):
        assert_price_lock("Pads come to $199.00", 24900)
    with pytest.raises(PriceLockViolation):
        assert_price_lock("Only $20 today!", None)


def test_opt_out_suppresses_everything():
    d = evaluate(
        kind=MessageKind.READY,
        text="Your car is ready.",
        now=NOON,
        policy=POLICY,
        consent=CustomerConsent(sms_opt_in=True, opted_out=True),
    )
    assert d.verdict is Verdict.SUPPRESS


def test_default_is_queue_for_advisor():
    d = evaluate(kind=MessageKind.IN_BAY, text="Your car is in the bay.", now=NOON, policy=POLICY, consent=OK)
    assert d.verdict is Verdict.QUEUE


def test_store_can_auto_send_status_updates_but_not_delays():
    relaxed = DealershipPolicy("America/Los_Angeles", time(21), time(8), auto_send_status_updates=True)
    d = evaluate(kind=MessageKind.IN_BAY, text="In the bay.", now=NOON, policy=relaxed, consent=OK)
    assert d.verdict is Verdict.SEND
    d = evaluate(kind=MessageKind.DELAY, text="Running late.", now=NOON, policy=relaxed, consent=OK)
    assert d.verdict is Verdict.QUEUE


@pytest.mark.parametrize(
    "ctx, needle",
    [
        (est(severity=Severity.SAFETY), "safety"),
        (est(total=60000), "threshold"),
        (est(spec=SpecResult.MISMATCH), "OEM spec"),
    ],
)
def test_estimate_holds(ctx, needle):
    text = f"Pads come to ${ctx.total_cents / 100:,.2f}."
    d = evaluate(kind=MessageKind.ESTIMATE, text=text, now=NOON, policy=POLICY, consent=OK, estimate=ctx)
    assert d.verdict is Verdict.HOLD
    assert any(needle in r for r in d.reasons)


def test_quiet_hours_delay_delivery_overnight_window():
    late = datetime(2026, 3, 10, 22, 30, tzinfo=TZ)
    after = next_allowed_send(late, POLICY)
    assert after == datetime(2026, 3, 11, 8, tzinfo=TZ)
    early = datetime(2026, 3, 10, 6, tzinfo=TZ)
    assert next_allowed_send(early, POLICY) == datetime(2026, 3, 10, 8, tzinfo=TZ)
    assert next_allowed_send(NOON, POLICY) is None
