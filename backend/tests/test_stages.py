import pytest

from app.domain.stages import EventType, InvalidTransition, Stage, apply_event, customer_step, is_customer_ready


def test_happy_path_walks_every_stage():
    stage = Stage.CHECKED_IN
    path = [
        (EventType.BAY_ASSIGNED, Stage.DISPATCHED),
        (EventType.TECH_CLOCK_ON, Stage.IN_BAY),
        (EventType.MPI_UPLOADED, Stage.INSPECTION),
        (EventType.ESTIMATE_CREATED, Stage.QUOTE),
        (EventType.REPAIR_STARTED, Stage.REPAIR),
        (EventType.QC_PASSED, Stage.QC),
        (EventType.VEHICLE_STAGED, Stage.STAGED),
        (EventType.VEHICLE_PICKED_UP, Stage.PICKED_UP),
        (EventType.RO_CLOSED, Stage.CLOSED),
    ]
    for event, expected in path:
        stage = apply_event(stage, event).next
        assert stage is expected


def test_clock_flicker_does_not_change_customer_step():
    t = apply_event(Stage.IN_BAY, EventType.TECH_CLOCK_OFF)
    assert t.next is Stage.IN_BAY and not t.customer_step_changed
    t = apply_event(Stage.IN_BAY, EventType.TECH_CLOCK_ON)
    assert not t.customer_step_changed


def test_parts_hold_returns_to_prior_stage():
    t = apply_event(Stage.AWAITING_DECISION, EventType.PARTS_HOLD)
    assert t.next is Stage.PARTS_HOLD
    back = apply_event(Stage.PARTS_HOLD, EventType.PARTS_ARRIVED, stage_before_hold=Stage.AWAITING_DECISION)
    assert back.next is Stage.AWAITING_DECISION


def test_out_of_order_event_is_rejected():
    with pytest.raises(InvalidTransition):
        apply_event(Stage.CHECKED_IN, EventType.QC_PASSED)


def test_ready_means_staged_not_qc():
    assert not is_customer_ready(Stage.QC)
    assert is_customer_ready(Stage.STAGED)
    assert customer_step(Stage.QC).value == "qc"
    assert customer_step(Stage.STAGED).value == "ready"
