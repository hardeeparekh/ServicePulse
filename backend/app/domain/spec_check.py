"""OEM spec check.

Not AI. A lookup against the OEM wear-limit table. Runs *after* the LLM has
extracted a reading, and independently of the technician's severity colour,
so a typo (6 mm marked red) or an optimistic green (2 mm marked green) is
caught before the customer sees a card.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from enum import StrEnum
from functools import lru_cache
from pathlib import Path

SPECS_PATH = Path(__file__).resolve().parents[2] / "specs" / "oem_specs.json"


class Severity(StrEnum):
    GREEN = "green"
    YELLOW = "yellow"
    RED = "red"
    SAFETY = "safety"


class SpecResult(StrEnum):
    PASS = "pass"
    MISMATCH = "mismatch"
    NO_SPEC = "no_spec"


class Urgency(StrEnum):
    NOW = "now"
    SOON = "soon"
    MONITOR = "monitor"


@dataclass(frozen=True, slots=True)
class SpecItem:
    op_code: str
    name: str
    unit: str
    direction: str  # 'min' | 'max' | 'none'
    limit: float | None
    caution_band: float | None
    safety_critical: bool


@dataclass(frozen=True, slots=True)
class SpecCheck:
    result: SpecResult
    expected_severity: Severity | None
    urgency: Urgency
    limit: float | None
    unit: str | None
    reason: str


@lru_cache(maxsize=1)
def load_specs(path: Path = SPECS_PATH) -> dict[str, SpecItem]:
    raw = json.loads(path.read_text())
    return {
        code: SpecItem(
            op_code=code,
            name=item["name"],
            unit=item["unit"],
            direction=item["direction"],
            limit=item["limit"],
            caution_band=item["caution_band"],
            safety_critical=item["safety_critical"],
        )
        for code, item in raw["items"].items()
    }


def expected_severity(item: SpecItem, reading: float) -> tuple[Severity, Urgency]:
    """Map a reading to the severity the OEM table implies."""
    assert item.limit is not None and item.caution_band is not None
    if item.direction == "min":
        worn = reading <= item.limit
        caution = item.limit < reading <= item.limit + item.caution_band
    elif item.direction == "max":
        worn = reading >= item.limit
        caution = item.limit - item.caution_band <= reading < item.limit
    else:  # pragma: no cover - guarded by caller
        raise ValueError(f"direction {item.direction!r} has no numeric limit")

    if worn:
        return (Severity.SAFETY if item.safety_critical else Severity.RED), Urgency.NOW
    if caution:
        return Severity.YELLOW, Urgency.SOON
    return Severity.GREEN, Urgency.MONITOR


# Colours the advisor would accept as "close enough" to the table's answer.
_COMPATIBLE: dict[Severity, frozenset[Severity]] = {
    Severity.SAFETY: frozenset({Severity.SAFETY, Severity.RED}),
    Severity.RED: frozenset({Severity.RED, Severity.SAFETY}),
    Severity.YELLOW: frozenset({Severity.YELLOW}),
    Severity.GREEN: frozenset({Severity.GREEN}),
}


def check(op_code: str, tech_severity: Severity, reading: float | None) -> SpecCheck:
    """Compare the technician's colour with what the OEM table says for the reading.

    * No table entry, or a condition-only item (wipers, filters): NO_SPEC, the
      tech's colour stands and urgency follows it.
    * Numeric item with a reading: PASS when the tech's colour matches the
      table, MISMATCH otherwise. A mismatch holds the card for the advisor.
    * Numeric item without a reading: MISMATCH with a clear reason, because a
      measured item must carry a measurement before it is sold.
    """
    specs = load_specs()
    item = specs.get(op_code)

    if item is None or item.direction == "none" or item.limit is None:
        urgency = {
            Severity.SAFETY: Urgency.NOW,
            Severity.RED: Urgency.NOW,
            Severity.YELLOW: Urgency.SOON,
            Severity.GREEN: Urgency.MONITOR,
        }[tech_severity]
        return SpecCheck(
            result=SpecResult.NO_SPEC,
            expected_severity=None,
            urgency=urgency,
            limit=None,
            unit=item.unit if item else None,
            reason="no numeric OEM limit for this item; technician severity used",
        )

    if reading is None:
        return SpecCheck(
            result=SpecResult.MISMATCH,
            expected_severity=None,
            urgency=Urgency.SOON,
            limit=item.limit,
            unit=item.unit,
            reason=f"{item.name} needs a measurement in {item.unit} before it can be sent",
        )

    expected, urgency = expected_severity(item, reading)
    if tech_severity in _COMPATIBLE[expected]:
        return SpecCheck(
            result=SpecResult.PASS,
            expected_severity=expected,
            urgency=urgency,
            limit=item.limit,
            unit=item.unit,
            reason=f"{reading:g} {item.unit} vs limit {item.limit:g} {item.unit} agrees with {tech_severity}",
        )

    return SpecCheck(
        result=SpecResult.MISMATCH,
        expected_severity=expected,
        urgency=urgency,
        limit=item.limit,
        unit=item.unit,
        reason=(
            f"technician marked {tech_severity} but {reading:g} {item.unit} "
            f"against limit {item.limit:g} {item.unit} reads as {expected}"
        ),
    )
