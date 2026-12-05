from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.views import Language, PickupChoiceKind, Severity

EventTypeLit = Literal[
    "ro_opened",
    "bay_assigned",
    "tech_clock_on",
    "tech_clock_off",
    "mpi_uploaded",
    "estimate_created",
    "parts_hold",
    "parts_arrived",
    "repair_started",
    "qc_passed",
    "vehicle_staged",
    "vehicle_picked_up",
    "ro_closed",
]
SourceLit = Literal["system", "advisor", "technician", "parts", "dispatcher", "porter"]


class DmsEvent(BaseModel):
    ro_id: UUID | None = None
    event_type: EventTypeLit
    source: SourceLit = "system"
    idempotency_key: str = Field(min_length=1, max_length=128)
    occurred_at: datetime | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class DecisionRequest(BaseModel):
    decision: Literal["approved", "deferred", "ask_advisor"]
    question: str | None = Field(default=None, max_length=500)


class QuestionRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)


class PickupRequest(BaseModel):
    choice: PickupChoiceKind
    slot_at: datetime | None = None
    note: str | None = Field(default=None, max_length=200)


class RatingRequest(BaseModel):
    clarity_score: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=500)


class LanguageRequest(BaseModel):
    language: Language


class SendRequest(BaseModel):
    text: str | None = Field(default=None, max_length=1000)


class HoldRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=300)


class ReplyRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


class EtdOverrideRequest(BaseModel):
    window_start: datetime
    window_end: datetime
    note: str | None = Field(default=None, max_length=300)


class AdvisorLineRequest(BaseModel):
    op_code: str
    description: str | None = None
    severity: Severity | None = None
    parts_cents: int | None = Field(default=None, ge=0)
    labor_cents: int | None = Field(default=None, ge=0)
    labor_hours: float | None = Field(default=None, ge=0)
    parts_in_stock: bool | None = None
    parts_eta: datetime | None = None
    menu: bool = True


class SimCreateRo(BaseModel):
    dealership_id: UUID
    customer_id: UUID
    vehicle_id: UUID
    advisor_id: UUID | None = None
    promise_in_hours: float = Field(default=4, gt=0, le=72)
    booked_op_codes: list[str] = Field(default_factory=lambda: ["LOF", "MPI"])


class SimReplay(BaseModel):
    dealership_id: UUID
    ro_count: int = Field(default=5, ge=1, le=30)
    speed: float = Field(default=10, ge=1, le=100)
