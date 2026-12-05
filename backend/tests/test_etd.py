from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.domain.etd import EtdStatus, LineState, Overrun, ShopDay, WorkLine, score

TZ = ZoneInfo("America/Los_Angeles")


def day(h: int, m: int = 0) -> datetime:
    return datetime(2026, 3, 10, h, m, tzinfo=TZ)


def shop(booked_hours: float = 0.0, bays: int = 4) -> ShopDay:
    return ShopDay(
        open_at=day(7, 30),
        close_at=day(18),
        bay_count=bays,
        booked_hours=booked_hours,
        next_open_at=day(7, 30) + timedelta(days=1),
    )


def test_on_track_when_plenty_of_slack():
    a = score(now=day(9), promise_at=day(15), lines=[WorkLine("LOF", 0.5, LineState.BOOKED)], shop=shop())
    assert a.status is EtdStatus.ON_TRACK
    # window never invites an early arrival: anchored at the promise time
    assert a.window_start >= day(15) - timedelta(minutes=15)


def test_late_part_makes_it_late_with_reason():
    lines = [
        WorkLine("LOF", 0.5, LineState.BOOKED),
        WorkLine("BRK-RTR-FRT", 0.6, LineState.APPROVED, parts_in_stock=False, parts_eta=day(14, 30)),
    ]
    a = score(now=day(10), promise_at=day(13), lines=lines, shop=shop())
    assert a.status is EtdStatus.LATE
    assert any("part arrives 2:30 PM" in r for r in a.reasons)
    assert a.projected_done > day(13)


def test_missing_parts_eta_is_at_risk():
    lines = [WorkLine("TIRE-TREAD", 1.0, LineState.APPROVED, parts_in_stock=False, parts_eta=None)]
    a = score(now=day(10), promise_at=day(16), lines=lines, shop=shop())
    assert a.status is EtdStatus.AT_RISK
    assert any("no ETA" in r for r in a.reasons)


def test_booked_shop_adds_queue_wait():
    # 4 bays, 7 hours to close = 28 bay-hours; 36 booked -> 2 h wait
    a = score(now=day(11), promise_at=day(12, 30), lines=[WorkLine("LOF", 0.5, LineState.BOOKED)], shop=shop(36))
    assert a.status is EtdStatus.LATE
    assert any("wait for a bay" in r for r in a.reasons)


def test_overrun_history_inflates_hours_only_with_enough_samples():
    thin = {"BRK-PAD-FRT": Overrun("BRK-PAD-FRT", sample_size=2, avg_overrun_pct=0.4)}
    rich = {"BRK-PAD-FRT": Overrun("BRK-PAD-FRT", sample_size=20, avg_overrun_pct=0.4)}
    lines = [WorkLine("BRK-PAD-FRT", 1.2, LineState.APPROVED)]
    a = score(now=day(15), promise_at=day(16, 30), lines=lines, shop=shop(), overruns=thin)
    b = score(now=day(15), promise_at=day(16, 30), lines=lines, shop=shop(), overruns=rich)
    assert b.projected_done > a.projected_done
    assert any("runs 40% longer" in r for r in b.reasons)


def test_approve_by_same_day_exists_when_time_allows():
    lines = [
        WorkLine("LOF", 0.5, LineState.BOOKED),
        WorkLine("BRK-PAD-FRT", 1.2, LineState.PENDING),
    ]
    a = score(now=day(10), promise_at=day(14), lines=lines, shop=shop())
    assert a.approve_by_same_day is not None
    assert day(10) < a.approve_by_same_day < day(18)


def test_approve_by_same_day_is_none_when_part_arrives_after_close():
    lines = [WorkLine("BRK-RTR-FRT", 0.6, LineState.PENDING, parts_in_stock=False, parts_eta=day(19))]
    a = score(now=day(10), promise_at=day(14), lines=lines, shop=shop())
    assert a.approve_by_same_day is None


def test_work_spills_to_next_day():
    lines = [WorkLine("TIRE-TREAD", 3.0, LineState.APPROVED)]
    a = score(now=day(16, 30), promise_at=day(17, 30), lines=lines, shop=shop())
    assert a.status is EtdStatus.LATE
    assert a.projected_done.date() == day(7).date() + timedelta(days=1)
    assert any("not finish today" in r for r in a.reasons)
