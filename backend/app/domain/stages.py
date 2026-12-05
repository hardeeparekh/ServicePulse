"""Repair-order stage machine.

Internal stages mirror the DMS. Customer-facing steps are a coarser view so
the timeline reads cleanly (six steps, not twelve). Transitions are explicit:
an out-of-order DMS event never corrupts the RO; it is rejected and logged.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


class Stage(StrEnum):
    CHECKED_IN = "checked_in"
    DISPATCHED = "dispatched"
    IN_BAY = "in_bay"
    INSPECTION = "inspection"
    QUOTE = "quote"
    AWAITING_DECISION = "awaiting_decision"
    PARTS_HOLD = "parts_hold"
    REPAIR = "repair"
    QC = "qc"
    STAGED = "staged"
    PICKED_UP = "picked_up"
    CLOSED = "closed"


class CustomerStep(StrEnum):
    CHECK_IN = "check_in"
    IN_BAY = "in_bay"
    INSPECTION = "inspection"
    DECISION = "decision"
    REPAIR = "repair"
    QC = "qc"
    READY = "ready"
    DONE = "done"


class EventType(StrEnum):
    RO_OPENED = "ro_opened"
    BAY_ASSIGNED = "bay_assigned"
    TECH_CLOCK_ON = "tech_clock_on"
    TECH_CLOCK_OFF = "tech_clock_off"
    MPI_UPLOADED = "mpi_uploaded"
    ESTIMATE_CREATED = "estimate_created"
    PARTS_HOLD = "parts_hold"
    PARTS_ARRIVED = "parts_arrived"
    REPAIR_STARTED = "repair_started"
    QC_PASSED = "qc_passed"
    VEHICLE_STAGED = "vehicle_staged"
    VEHICLE_PICKED_UP = "vehicle_picked_up"
    RO_CLOSED = "ro_closed"


# Ordered for timeline rendering and "is X before Y" comparisons.
CUSTOMER_STEP_ORDER: tuple[CustomerStep, ...] = (
    CustomerStep.CHECK_IN,
    CustomerStep.IN_BAY,
    CustomerStep.INSPECTION,
    CustomerStep.DECISION,
    CustomerStep.REPAIR,
    CustomerStep.QC,
    CustomerStep.READY,
    CustomerStep.DONE,
)

STAGE_TO_CUSTOMER_STEP: dict[Stage, CustomerStep] = {
    Stage.CHECKED_IN: CustomerStep.CHECK_IN,
    Stage.DISPATCHED: CustomerStep.CHECK_IN,  # bay assignment is invisible to the customer
    Stage.IN_BAY: CustomerStep.IN_BAY,
    Stage.INSPECTION: CustomerStep.INSPECTION,
    Stage.QUOTE: CustomerStep.INSPECTION,  # customer sees nothing until the card is sent
    Stage.AWAITING_DECISION: CustomerStep.DECISION,
    Stage.PARTS_HOLD: CustomerStep.REPAIR,  # shown as "Repair, waiting on a part"
    Stage.REPAIR: CustomerStep.REPAIR,
    Stage.QC: CustomerStep.QC,
    Stage.STAGED: CustomerStep.READY,
    Stage.PICKED_UP: CustomerStep.DONE,
    Stage.CLOSED: CustomerStep.DONE,
}

# Which event may move an RO from which stage, and where it lands.
# PARTS_HOLD is a side state: entering it remembers the prior stage; leaving it
# returns there (handled by the service layer using stage_before_hold).
_TRANSITIONS: dict[EventType, dict[Stage, Stage]] = {
    EventType.BAY_ASSIGNED: {Stage.CHECKED_IN: Stage.DISPATCHED},
    EventType.TECH_CLOCK_ON: {
        Stage.CHECKED_IN: Stage.IN_BAY,  # small stores skip the dispatcher
        Stage.DISPATCHED: Stage.IN_BAY,
        Stage.IN_BAY: Stage.IN_BAY,  # repeated clock-ons are noise, not errors
        Stage.AWAITING_DECISION: Stage.REPAIR,  # approved work resumes
        Stage.REPAIR: Stage.REPAIR,
    },
    EventType.TECH_CLOCK_OFF: {
        Stage.IN_BAY: Stage.IN_BAY,  # clock-off alone does not move the customer step
        Stage.REPAIR: Stage.REPAIR,
    },
    EventType.MPI_UPLOADED: {
        Stage.IN_BAY: Stage.INSPECTION,
        Stage.INSPECTION: Stage.INSPECTION,  # second finding on the same MPI
    },
    EventType.ESTIMATE_CREATED: {
        Stage.INSPECTION: Stage.QUOTE,
        Stage.QUOTE: Stage.QUOTE,
        Stage.AWAITING_DECISION: Stage.AWAITING_DECISION,  # advisor adds a second line
        Stage.REPAIR: Stage.REPAIR,  # ASR found mid-repair
    },
    EventType.REPAIR_STARTED: {
        Stage.QUOTE: Stage.REPAIR,  # no ASR, booked work only
        Stage.AWAITING_DECISION: Stage.REPAIR,
        Stage.INSPECTION: Stage.REPAIR,  # MPI clean, straight to booked work
        Stage.IN_BAY: Stage.REPAIR,  # booked work only, nothing to report from the MPI
        Stage.REPAIR: Stage.REPAIR,
    },
    EventType.PARTS_HOLD: {
        Stage.QUOTE: Stage.PARTS_HOLD,
        Stage.AWAITING_DECISION: Stage.PARTS_HOLD,
        Stage.REPAIR: Stage.PARTS_HOLD,
        Stage.PARTS_HOLD: Stage.PARTS_HOLD,
    },
    # PARTS_ARRIVED target is resolved by the service from stage_before_hold.
    EventType.PARTS_ARRIVED: {Stage.PARTS_HOLD: Stage.REPAIR},
    EventType.QC_PASSED: {Stage.REPAIR: Stage.QC},
    EventType.VEHICLE_STAGED: {Stage.QC: Stage.STAGED, Stage.REPAIR: Stage.STAGED},
    EventType.VEHICLE_PICKED_UP: {Stage.STAGED: Stage.PICKED_UP},
    EventType.RO_CLOSED: {Stage.PICKED_UP: Stage.CLOSED, Stage.STAGED: Stage.CLOSED},
}

# Events that carry information but never move the stage on their own.
INFORMATIONAL_EVENTS: frozenset[EventType] = frozenset({EventType.RO_OPENED})


class InvalidTransition(ValueError):
    def __init__(self, stage: Stage, event: EventType) -> None:
        super().__init__(f"event {event} is not valid in stage {stage}")
        self.stage = stage
        self.event = event


@dataclass(frozen=True, slots=True)
class Transition:
    previous: Stage
    next: Stage
    customer_step_changed: bool


def apply_event(stage: Stage, event: EventType, *, stage_before_hold: Stage | None = None) -> Transition:
    """Return the transition for `event` in `stage`, or raise InvalidTransition.

    `stage_before_hold` is needed only for PARTS_ARRIVED: the RO goes back to
    where it was when the hold began (quote, awaiting_decision or repair).
    """
    if event in INFORMATIONAL_EVENTS:
        return Transition(stage, stage, customer_step_changed=False)

    targets = _TRANSITIONS.get(event, {})
    if stage not in targets:
        raise InvalidTransition(stage, event)

    nxt = targets[stage]
    if event is EventType.PARTS_ARRIVED and stage_before_hold is not None:
        nxt = stage_before_hold

    changed = STAGE_TO_CUSTOMER_STEP[stage] != STAGE_TO_CUSTOMER_STEP[nxt]
    return Transition(stage, nxt, customer_step_changed=changed)


def customer_step(stage: Stage) -> CustomerStep:
    return STAGE_TO_CUSTOMER_STEP[stage]


def is_customer_ready(stage: Stage) -> bool:
    """'Ready' means the car is washed and at the front, not merely past QC."""
    return stage in (Stage.STAGED, Stage.PICKED_UP, Stage.CLOSED)
