"""SQLAlchemy models mirroring supabase/migrations/0001_init.sql.

Postgres enum types are created by the migration; the ORM references them by
name (create_type=False). Money is integer cents.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, time
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    Computed,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    SmallInteger,
    Text,
    Time,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    type_annotation_map = {dict[str, Any]: JSONB, list[Any]: JSONB}


def _enum(name: str, *values: str) -> Enum:
    return Enum(*values, name=name, create_type=False, native_enum=True)


RO_STAGE = _enum(
    "ro_stage",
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
)
ETD_STATUS = _enum("etd_status", "on_track", "at_risk", "late")
LINE_SEVERITY = _enum("line_severity", "green", "yellow", "red", "safety")
LINE_STATUS = _enum("line_status", "draft", "sent", "approved", "deferred", "declined", "completed")
SPEC_CHECK_RESULT = _enum("spec_check_result", "pass", "mismatch", "no_spec")
MESSAGE_KIND = _enum(
    "message_kind", "checked_in", "in_bay", "estimate", "delay", "ready", "wrapup", "answer", "reminder"
)
MESSAGE_STATUS = _enum("message_status", "draft", "held", "approved", "sent", "failed", "suppressed")
DECISION_KIND = _enum("decision_kind", "approved", "deferred", "ask_advisor")
PICKUP_CHOICE_KIND = _enum("pickup_choice_kind", "new_slot", "shuttle", "loaner", "overnight")
ACTOR_TYPE = _enum("actor_type", "system", "advisor", "customer", "technician", "parts", "dispatcher", "porter")
LANGUAGE_CODE = _enum("language_code", "en", "es")

_uuid_pk = {"primary_key": True, "server_default": text("gen_random_uuid()")}
_now = text("now()")


class Dealership(Base):
    __tablename__ = "dealerships"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    name: Mapped[str] = mapped_column(Text)
    timezone: Mapped[str] = mapped_column(Text, server_default="America/Los_Angeles")
    quiet_hours_start: Mapped[time] = mapped_column(Time, server_default="21:00")
    quiet_hours_end: Mapped[time] = mapped_column(Time, server_default="08:00")
    auto_send_status_updates: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    auto_send_estimates: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    advisor_hold_threshold_cents: Mapped[int] = mapped_column(Integer, server_default="50000")
    decision_wait_flag_minutes: Mapped[int] = mapped_column(Integer, server_default="20")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class Advisor(Base):
    __tablename__ = "advisors"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)  # = auth.users.id
    dealership_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("dealerships.id", ondelete="CASCADE"))
    display_name: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)

    dealership: Mapped[Dealership] = relationship(lazy="joined")


class Customer(Base):
    __tablename__ = "customers"
    __table_args__ = (UniqueConstraint("dealership_id", "phone_e164"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    dealership_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("dealerships.id", ondelete="CASCADE"))
    first_name: Mapped[str] = mapped_column(Text)
    last_name: Mapped[str | None] = mapped_column(Text)
    phone_e164: Mapped[str | None] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str] = mapped_column(LANGUAGE_CODE, server_default="en")
    sms_opt_in: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    opt_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    opt_out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)

    vehicles: Mapped[list[Vehicle]] = relationship(back_populates="customer")


class Vehicle(Base):
    __tablename__ = "vehicles"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    customer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"))
    year: Mapped[int | None] = mapped_column(SmallInteger)
    make: Mapped[str] = mapped_column(Text)
    model: Mapped[str] = mapped_column(Text)
    trim: Mapped[str | None] = mapped_column(Text)
    vin: Mapped[str | None] = mapped_column(Text)
    vehicle_number: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)

    customer: Mapped[Customer] = relationship(back_populates="vehicles")

    @property
    def label(self) -> str:
        base = " ".join(str(p) for p in (self.year, self.make, self.model) if p)
        if self.vehicle_number and self.vehicle_number not in base:
            return f"{base} ({self.vehicle_number})" if base else self.vehicle_number
        return base or (self.vehicle_number or "")


class RepairOrder(Base):
    __tablename__ = "repair_orders"
    __table_args__ = (UniqueConstraint("dealership_id", "ro_number"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    dealership_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("dealerships.id", ondelete="CASCADE"))
    customer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customers.id"))
    vehicle_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vehicles.id"))
    advisor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("advisors.id"))
    ro_number: Mapped[str] = mapped_column(Text)
    stage: Mapped[str] = mapped_column(RO_STAGE, server_default="checked_in")
    stage_before_hold: Mapped[str | None] = mapped_column(RO_STAGE)
    promise_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    etd_status: Mapped[str] = mapped_column(ETD_STATUS, server_default="on_track")
    etd_window_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    etd_window_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    etd_reasons: Mapped[list[Any]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
    approve_by_for_same_day: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    access_token_hash: Mapped[str] = mapped_column(Text, unique=True)
    token_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    frustration_flag: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)
    staged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    picked_up_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)

    dealership: Mapped[Dealership] = relationship(lazy="joined")
    customer: Mapped[Customer] = relationship(lazy="joined")
    vehicle: Mapped[Vehicle] = relationship(lazy="joined")
    advisor: Mapped[Advisor | None] = relationship(lazy="joined")


class RoEvent(Base):
    __tablename__ = "ro_events"
    __table_args__ = (UniqueConstraint("ro_id", "idempotency_key"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    event_type: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(ACTOR_TYPE, server_default="system")
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    idempotency_key: Mapped[str] = mapped_column(Text)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(Text)


class RoMilestone(Base):
    __tablename__ = "ro_milestones"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    stage: Mapped[str] = mapped_column(RO_STAGE)
    visible_after: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class EstimateLine(Base):
    __tablename__ = "estimate_lines"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    op_code: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text)
    severity: Mapped[str] = mapped_column(LINE_SEVERITY, server_default="yellow")
    is_asr: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    parts_cents: Mapped[int] = mapped_column(Integer, server_default="0")
    labor_cents: Mapped[int] = mapped_column(Integer, server_default="0")
    tax_cents: Mapped[int] = mapped_column(Integer, server_default="0")
    total_cents: Mapped[int] = mapped_column(Integer, Computed("parts_cents + labor_cents + tax_cents", persisted=True))
    labor_hours: Mapped[Decimal] = mapped_column(Numeric(5, 2), server_default="0")
    parts_in_stock: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    parts_eta: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    menu_priced: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    status: Mapped[str] = mapped_column(LINE_STATUS, server_default="draft")
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("advisors.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class InspectionFinding(Base):
    __tablename__ = "inspection_findings"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    estimate_line_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("estimate_lines.id", ondelete="SET NULL"))
    op_code: Mapped[str] = mapped_column(Text)
    tech_severity: Mapped[str] = mapped_column(LINE_SEVERITY)
    transcript: Mapped[str | None] = mapped_column(Text)
    clip_url: Mapped[str | None] = mapped_column(Text)
    reading: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    reading_unit: Mapped[str | None] = mapped_column(Text)
    spec_limit: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    spec_check: Mapped[str] = mapped_column(SPEC_CHECK_RESULT, server_default="no_spec")
    explanation_en: Mapped[str | None] = mapped_column(Text)
    explanation_es: Mapped[str | None] = mapped_column(Text)
    model_version: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class CustomerMessage(Base):
    __tablename__ = "customer_messages"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(MESSAGE_KIND)
    estimate_line_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("estimate_lines.id", ondelete="SET NULL"))
    language: Mapped[str] = mapped_column(LANGUAGE_CODE, server_default="en")
    draft_en: Mapped[str] = mapped_column(Text)
    draft_es: Mapped[str | None] = mapped_column(Text)
    final_text: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(MESSAGE_STATUS, server_default="draft")
    hold_reason: Mapped[str | None] = mapped_column(Text)
    approved_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("advisors.id"))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    provider_message_id: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class CustomerQuestion(Base):
    __tablename__ = "customer_questions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str | None] = mapped_column(Text)
    handoff: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    handoff_reason: Mapped[str | None] = mapped_column(Text)
    advisor_draft: Mapped[str | None] = mapped_column(Text)
    advisor_reply: Mapped[str | None] = mapped_column(Text)
    answered_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("advisors.id"))
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class CustomerDecision(Base):
    __tablename__ = "customer_decisions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    estimate_line_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("estimate_lines.id", ondelete="CASCADE"))
    decision: Mapped[str] = mapped_column(DECISION_KIND)
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class PickupChoice(Base):
    __tablename__ = "pickup_choices"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    choice: Mapped[str] = mapped_column(PICKUP_CHOICE_KIND)
    slot_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class DeferredWork(Base):
    __tablename__ = "deferred_work"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    customer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("customers.id", ondelete="CASCADE"))
    vehicle_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vehicles.id", ondelete="CASCADE"))
    origin_ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    estimate_line_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("estimate_lines.id", ondelete="SET NULL"))
    op_code: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text)
    severity: Mapped[str] = mapped_column(LINE_SEVERITY)
    remind_after: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(Text, server_default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class Rating(Base):
    __tablename__ = "ratings"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"), unique=True)
    clarity_score: Mapped[int] = mapped_column(SmallInteger)
    comment: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class EngagementSignal(Base):
    __tablename__ = "engagement_signals"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    ro_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    actor_type: Mapped[str] = mapped_column(ACTOR_TYPE)
    actor_id: Mapped[str | None] = mapped_column(Text)
    action: Mapped[str] = mapped_column(Text)
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class OpCodeHistory(Base):
    __tablename__ = "op_code_history"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    dealership_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("dealerships.id", ondelete="CASCADE"))
    op_code: Mapped[str] = mapped_column(Text)
    planned_hours: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    actual_hours: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    parts_lead_hours: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class ShopCapacity(Base):
    __tablename__ = "shop_capacity"

    dealership_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("dealerships.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    open_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    close_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    bay_count: Mapped[int] = mapped_column(SmallInteger)
    booked_hours: Mapped[Decimal] = mapped_column(Numeric(6, 2), server_default="0")


class Payment(Base):
    __tablename__ = "payments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    razorpay_order_id: Mapped[str] = mapped_column(Text, unique=True)
    razorpay_payment_id: Mapped[str | None] = mapped_column(Text)
    razorpay_signature: Mapped[str | None] = mapped_column(Text)
    amount_cents: Mapped[int] = mapped_column(Integer)
    amount_paise: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(Text, server_default="INR")
    status: Mapped[str] = mapped_column(Text, server_default="created")
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


class PartMedia(Base):
    __tablename__ = "part_media"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), **_uuid_pk)
    ro_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("repair_orders.id", ondelete="CASCADE"))
    estimate_line_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("estimate_lines.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(Text)
    caption: Mapped[str | None] = mapped_column(Text)
    content_type: Mapped[str] = mapped_column(Text)
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    storage_path: Mapped[str] = mapped_column(Text, unique=True)
    shared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    shared_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("advisors.id"))
    customer_decision: Mapped[str | None] = mapped_column(Text)
    customer_note: Mapped[str | None] = mapped_column(Text)
    customer_decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=_now)


__all__ = [
    "Advisor",
    "AuditLog",
    "Base",
    "Customer",
    "CustomerDecision",
    "CustomerMessage",
    "CustomerQuestion",
    "Dealership",
    "DeferredWork",
    "EngagementSignal",
    "EstimateLine",
    "InspectionFinding",
    "OpCodeHistory",
    "PartMedia",
    "Payment",
    "PickupChoice",
    "Rating",
    "RepairOrder",
    "RoEvent",
    "RoMilestone",
    "ShopCapacity",
    "Vehicle",
]
