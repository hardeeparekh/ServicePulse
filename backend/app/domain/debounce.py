"""Debounce noisy DMS events into clean customer milestones.

Technicians clock on and off a job several times an hour (parts run, lunch,
another car). Each flip is a DMS event. The customer should see one step, not
a flicker. Rather than a queue worker, each milestone carries `visible_after`;
the customer API only returns milestones whose `visible_after` has passed and
collapses runs of the same step. If the stage flips back within the window,
the newer milestone supersedes the older one before either is ever shown.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from app.domain.stages import CustomerStep, Stage, customer_step

DEFAULT_WINDOW = timedelta(seconds=45)

# Steps where a flicker is likely. Others (ready, decision) show at once.
_DEBOUNCED_STEPS: frozenset[CustomerStep] = frozenset(
    {CustomerStep.IN_BAY, CustomerStep.REPAIR, CustomerStep.INSPECTION}
)


def visible_after(stage: Stage, now: datetime, window: timedelta = DEFAULT_WINDOW) -> datetime:
    step = customer_step(stage)
    return now + window if step in _DEBOUNCED_STEPS else now


@dataclass(frozen=True, slots=True)
class Milestone:
    stage: Stage
    visible_after: datetime
    created_at: datetime


def customer_timeline(milestones: list[Milestone], now: datetime) -> list[tuple[CustomerStep, datetime]]:
    """Visible, de-duplicated customer steps in order, with the time each was reached.

    * Drops milestones still inside their debounce window.
    * Collapses consecutive identical steps (in_bay -> in_bay).
    * A step that was shown and then regressed (repair -> in_bay after a clock
      off/on) is kept at its first time; the regression is not shown. Customers
      do not need to see the shop's internal shuffling.
    """
    shown: list[tuple[CustomerStep, datetime]] = []
    reached: set[CustomerStep] = set()
    for m in sorted(milestones, key=lambda x: x.created_at):
        if m.visible_after > now:
            continue
        step = customer_step(m.stage)
        if step in reached:
            continue
        shown.append((step, m.created_at))
        reached.add(step)
    return shown
