"""Compose, gate, store and deliver customer messages.

Every text the customer could receive is created here, passes through
app.domain.policy.evaluate exactly once, and is written with the price lock
already asserted in code (the DB trigger is the second check).
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.domain.policy import (
    CustomerConsent,
    DealershipPolicy,
    EstimateContext,
    MessageKind,
    PriceLockViolation,
    Verdict,
    assert_price_lock,
    evaluate,
)
from app.models import CustomerMessage, Dealership, RepairOrder
from app.services import audit

log = logging.getLogger(__name__)


def money(cents: int) -> str:
    return f"${cents / 100:,.2f}"


def fmt_time(dt: datetime, tz: str) -> str:
    return dt.astimezone(ZoneInfo(tz)).strftime("%I:%M %p").lstrip("0")


def fmt_window(start: datetime | None, end: datetime | None, tz: str) -> str:
    if not start or not end:
        return ""
    return f"{fmt_time(start, tz)} to {fmt_time(end, tz)}"


# ---------------------------------------------------------------------------
# Templates (UI strings for texts; estimate explanations come from intel.explain)
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class Bilingual:
    en: str
    es: str


def checked_in_text(ro: RepairOrder, link: str) -> Bilingual:
    tz = ro.dealership.timezone
    v = ro.vehicle.label
    return Bilingual(
        en=f"{ro.dealership.name}: your {v} is checked in. Planned pickup around {fmt_time(ro.promise_at, tz)}. "
        f"Track it live here: {link}",
        es=f"{ro.dealership.name}: tu {v} ya está registrado. Recogida prevista alrededor de las "
        f"{fmt_time(ro.promise_at, tz)}. Síguelo en vivo aquí: {link}",
    )


def in_bay_text(ro: RepairOrder) -> Bilingual:
    return Bilingual(
        en=f"Your {ro.vehicle.label} is in the service bay and on track.",
        es=f"Tu {ro.vehicle.label} está en el taller y va según lo previsto.",
    )


def estimate_text(
    *, explanation_en: str, explanation_es: str, total_cents: int, approve_by: datetime | None, tz: str
) -> Bilingual:
    price = money(total_cents)
    tail_en = f" Approve by {fmt_time(approve_by, tz)} to have it done today." if approve_by else ""
    tail_es = f" Aprueba antes de las {fmt_time(approve_by, tz)} para tenerlo listo hoy." if approve_by else ""
    return Bilingual(
        en=f"{explanation_en} Total with tax: {price}.{tail_en}",
        es=f"{explanation_es} Total con impuestos: {price}.{tail_es}",
    )


def delay_text(ro: RepairOrder, reason_en: str | None) -> Bilingual:
    tz = ro.dealership.timezone
    window = fmt_window(ro.etd_window_start, ro.etd_window_end, tz)
    why_en = f" {reason_en}." if reason_en else ""
    return Bilingual(
        en=f"Heads-up on your {ro.vehicle.label}: pickup is now looking like {window}.{why_en} "
        "Open your link to pick a new time, a shuttle, a loaner, or keep it overnight.",
        es=f"Aviso sobre tu {ro.vehicle.label}: la recogida ahora se estima entre {window}. "
        "Abre tu enlace para elegir otra hora, un transporte, un auto de cortesía o dejarlo hasta mañana.",
    )


def ready_text(ro: RepairOrder) -> Bilingual:
    return Bilingual(
        en=f"Your {ro.vehicle.label} is washed and waiting at the front. You can pay from your link for express pickup.",
        es=f"Tu {ro.vehicle.label} está lavado y esperándote en la entrada. Puedes pagar desde tu enlace para una recogida rápida.",
    )


def wrapup_text(ro: RepairOrder) -> Bilingual:
    return Bilingual(
        en="Thanks for visiting. Your receipt, anything we set aside for next time, and your next service date are on your link.",
        es="Gracias por tu visita. Tu recibo, lo que dejamos para la próxima vez y la fecha de tu siguiente servicio están en tu enlace.",
    )


# ---------------------------------------------------------------------------
# Gate + store + deliver
# ---------------------------------------------------------------------------


def _policy(d: Dealership) -> DealershipPolicy:
    return DealershipPolicy(
        timezone=d.timezone,
        quiet_start=d.quiet_hours_start,
        quiet_end=d.quiet_hours_end,
        auto_send_status_updates=d.auto_send_status_updates,
        auto_send_estimates=d.auto_send_estimates,
        advisor_hold_threshold_cents=d.advisor_hold_threshold_cents,
    )


def _consent(ro: RepairOrder) -> CustomerConsent:
    return CustomerConsent(sms_opt_in=ro.customer.sms_opt_in, opted_out=ro.customer.opt_out_at is not None)


async def draft_message(
    session: AsyncSession,
    ro: RepairOrder,
    *,
    kind: MessageKind,
    text: Bilingual,
    estimate_line_id: uuid.UUID | None = None,
    estimate: EstimateContext | None = None,
    now: datetime | None = None,
) -> CustomerMessage:
    """Run the policy gate and persist the message in the resulting state.

    SEND -> approved and delivered now (unless quiet hours delay it: stays approved, sent later).
    QUEUE -> draft in the advisor queue. HOLD -> held with reasons. SUPPRESS -> never sent.
    """
    now = now or datetime.now(UTC)
    lang_text = text.es if ro.customer.language == "es" else text.en
    try:
        decision = evaluate(
            kind=kind, text=lang_text, now=now, policy=_policy(ro.dealership), consent=_consent(ro), estimate=estimate
        )
    except PriceLockViolation as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc

    msg = CustomerMessage(
        ro_id=ro.id,
        kind=kind.value,
        estimate_line_id=estimate_line_id,
        language=ro.customer.language,
        draft_en=text.en,
        draft_es=text.es,
        status={
            Verdict.SEND: "approved",
            Verdict.QUEUE: "draft",
            Verdict.HOLD: "held",
            Verdict.SUPPRESS: "suppressed",
        }[decision.verdict],
        hold_reason="; ".join(decision.reasons) if decision.verdict in (Verdict.HOLD, Verdict.SUPPRESS) else None,
    )
    session.add(msg)
    await _flush_with_price_lock(session)
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="system",
        action=f"message.{decision.verdict.value}",
        details={"kind": kind.value, "message_id": str(msg.id), "reasons": decision.reasons},
    )

    if decision.verdict is Verdict.SEND and decision.deliver_after is None:
        await send_message(session, ro, msg, actor_type="system", actor_id=None)
    return msg


async def send_message(
    session: AsyncSession,
    ro: RepairOrder,
    msg: CustomerMessage,
    *,
    actor_type: str,
    actor_id: str | None,
    edited_text: str | None = None,
    estimate_total_cents: int | None = None,
) -> CustomerMessage:
    """Deliver a message (advisor tap or auto-send). Re-asserts the price lock on edits."""
    text = edited_text if edited_text is not None else (msg.draft_es if msg.language == "es" else msg.draft_en)
    if msg.kind in ("estimate", "answer"):
        try:
            assert_price_lock(text, estimate_total_cents)
        except PriceLockViolation as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    elif edited_text is not None:
        try:
            assert_price_lock(text, None)
        except PriceLockViolation as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc

    msg.final_text = text
    msg.status = "approved"
    msg.approved_at = datetime.now(UTC)
    if actor_type == "advisor" and actor_id:
        msg.approved_by = uuid.UUID(actor_id)
    await _flush_with_price_lock(session)

    provider_id = await _deliver(ro.customer.phone_e164 or ro.customer.email or "", text)
    msg.status = "sent"
    msg.sent_at = datetime.now(UTC)
    msg.provider_message_id = provider_id
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type=actor_type,
        actor_id=actor_id,
        action="message.sent",
        details={"message_id": str(msg.id), "kind": msg.kind, "edited": edited_text is not None},
    )
    return msg


async def _deliver(to: str, body: str) -> str:
    settings = get_settings()
    if not to or "@" in to:
        log.info("Message (no SMS phone) for %s: %s", to or "customer", body)
        return "no-sms-phone"
    if settings.sms_dry_run or not (
        settings.twilio_account_sid and settings.twilio_auth_token and settings.twilio_from_number
    ):
        log.info("SMS (dry-run) to %s: %s", to, body)
        return "dry-run"
    from twilio.rest import Client  # lazy: only when really sending

    client = Client(settings.twilio_account_sid, settings.twilio_auth_token)
    sms = client.messages.create(to=to, from_=settings.twilio_from_number, body=body)
    return str(sms.sid)


async def _flush_with_price_lock(session: AsyncSession) -> None:
    try:
        await session.flush()
    except DBAPIError as exc:
        if "price lock" in str(exc.orig):
            await session.rollback()
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc.orig).split("\n")[0]) from exc
        raise
