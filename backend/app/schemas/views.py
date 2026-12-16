"""Response models. Field names match docs/api-contract.md exactly."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

Stage = Literal[
    "checked_in",
    "dispatched",
    "in_bay",
    "inspection",
    "quote",
    "awaiting_decision",
    "parts_hold",
    "repair",
    "qc",
    "staged",
    "picked_up",
    "closed",
]
CustomerStep = Literal["check_in", "in_bay", "inspection", "decision", "repair", "qc", "ready", "done"]
EtdStatus = Literal["on_track", "at_risk", "late"]
Severity = Literal["green", "yellow", "red", "safety"]
Urgency = Literal["now", "soon", "monitor"]
LineStatus = Literal["draft", "sent", "approved", "deferred", "declined", "completed"]
MessageKind = Literal["checked_in", "in_bay", "estimate", "delay", "ready", "wrapup", "answer", "reminder"]
MessageStatus = Literal["draft", "held", "approved", "sent", "failed", "suppressed"]
Language = Literal["en", "es"]
PickupChoiceKind = Literal["new_slot", "shuttle", "loaner", "overnight"]
Attention = Literal["held", "question", "spec_mismatch", "frustration", "decision_wait", "delay"]


class TimelineStep(BaseModel):
    step: CustomerStep
    reached_at: datetime | None
    current: bool


class Etd(BaseModel):
    status: EtdStatus
    window_start: datetime | None
    window_end: datetime | None
    reasons: list[str]


class EstimateLineView(BaseModel):
    id: UUID
    op_code: str
    description: str
    severity: Severity
    urgency: Urgency | None
    total_cents: int
    parts_cents: int
    labor_cents: int
    tax_cents: int
    status: LineStatus
    is_asr: bool
    parts_in_stock: bool
    parts_eta: datetime | None
    explanation: str | None
    clip_url: str | None
    reading: float | None
    reading_unit: str | None
    spec_limit: float | None
    approve_by_for_same_day: datetime | None


class VehicleView(BaseModel):
    year: int | None
    make: str
    model: str
    trim: str | None
    vehicle_number: str | None = None


class CustomerPublic(BaseModel):
    first_name: str
    language: Language
    sms_opt_in: bool


class CustomerPrivate(CustomerPublic):
    last_name: str | None
    phone_e164: str | None = None
    email: str | None = None


class DealershipView(BaseModel):
    name: str
    phone: str | None = None


class AdvisorPublic(BaseModel):
    display_name: str


class DelayView(BaseModel):
    active: bool
    message: str | None
    options: list[PickupChoiceKind]
    chosen: PickupChoiceKind | None


class QuestionView(BaseModel):
    id: UUID
    question: str
    answer: str | None
    handoff: bool
    advisor_reply: str | None
    created_at: datetime


class WrapupView(BaseModel):
    completed: list[str]
    deferred: list[str]
    next_service_due: datetime | None
    rated: bool


class PaymentView(BaseModel):
    status: Literal["unpaid", "created", "paid", "failed"]
    amount_cents: int
    amount_paise: int
    currency: str = "INR"
    razorpay_order_id: str | None = None
    razorpay_payment_id: str | None = None
    paid_at: datetime | None = None


class PaymentOrderResponse(BaseModel):
    key_id: str
    order_id: str
    amount_paise: int
    amount_cents: int
    currency: str
    ro_number: str
    customer_name: str
    dealership_name: str
    description: str


class MediaView(BaseModel):
    id: UUID
    kind: Literal["photo", "video"]
    content_type: str
    url: str | None
    caption: str | None
    estimate_line_id: UUID | None
    shared: bool = False
    customer_decision: Literal["approved", "declined"] | None = None
    customer_note: str | None = None
    customer_decided_at: datetime | None = None
    created_at: datetime


class CustomerRoView(BaseModel):
    ro_id: UUID
    ro_number: str
    vehicle: VehicleView
    customer: CustomerPublic
    dealership: DealershipView
    advisor: AdvisorPublic | None
    stage: Stage
    customer_step: CustomerStep
    is_ready: bool
    promise_at: datetime
    etd: Etd
    timeline: list[TimelineStep]
    lines: list[EstimateLineView]
    delay: DelayView
    questions: list[QuestionView]
    wrapup: WrapupView | None
    pay_url: str | None
    payment: PaymentView | None = None
    media: list[MediaView] = Field(default_factory=list)


class FindingView(BaseModel):
    id: UUID
    op_code: str
    tech_severity: Severity
    reading: float | None
    reading_unit: str | None
    spec_limit: float | None
    spec_check: Literal["pass", "mismatch", "no_spec"]
    transcript: str | None
    explanation_en: str | None
    explanation_es: str | None
    estimate_line_id: UUID | None


class MessageView(BaseModel):
    id: UUID
    kind: MessageKind
    status: MessageStatus
    draft_en: str
    draft_es: str | None
    final_text: str | None
    hold_reason: str | None
    estimate_line_id: UUID | None
    created_at: datetime
    sent_at: datetime | None


class OpenQuestionView(BaseModel):
    id: UUID
    question: str
    advisor_draft: str | None
    created_at: datetime


class EtdDetail(BaseModel):
    status: EtdStatus
    projected_done: datetime | None
    approve_by_for_same_day: datetime | None
    reasons: list[str]
    inputs: dict[str, Any]


class AuditView(BaseModel):
    id: int
    actor_type: str
    actor_id: str | None
    action: str
    details: dict[str, Any]
    created_at: datetime


class EventView(BaseModel):
    id: int
    event_type: str
    source: str
    occurred_at: datetime
    payload: dict[str, Any]


class AdvisorRoView(CustomerRoView):
    customer: CustomerPrivate  # type: ignore[assignment]
    all_lines: list[EstimateLineView]
    findings: list[FindingView]
    messages: list[MessageView]
    open_questions: list[OpenQuestionView]
    etd_detail: EtdDetail
    audit: list[AuditView]
    events: list[EventView]


class QueueItem(BaseModel):
    ro_id: UUID
    ro_number: str
    customer_first_name: str
    vehicle: str
    stage: Stage
    etd: Etd
    frustration_flag: bool
    pending_messages: int
    held_messages: int
    open_questions: int
    spec_mismatches: int
    decision_waiting_minutes: int | None
    promise_at: datetime
    attention: list[Attention]


class AdvisorMe(BaseModel):
    advisor_id: UUID
    display_name: str
    dealership: dict[str, Any]


class EventAccepted(BaseModel):
    ro_id: UUID
    stage: Stage
    customer_step: CustomerStep
    etd: Etd
    messages_created: int
    duplicate: bool
    customer_link: str | None = Field(default=None, description="Only on ro_opened, for the simulator")


class Ok(BaseModel):
    ok: bool = True
