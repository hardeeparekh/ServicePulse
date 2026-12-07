"""Razorpay INR payment order creation, signature verification, and status projection."""

from __future__ import annotations

import hashlib
import hmac
from datetime import UTC, datetime

import httpx
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.domain.stages import Stage, is_customer_ready
from app.models import EstimateLine, Payment, RepairOrder
from app.schemas import requests as rq
from app.schemas import views as v
from app.services import audit

RAZORPAY_ORDERS_URL = "https://api.razorpay.com/v1/orders"


def compute_payable_cents(lines: list[EstimateLine]) -> int:
    """Authoritative total in USD cents from approved/completed or booked lines."""
    return sum(
        line.total_cents
        for line in lines
        if line.status in ("approved", "completed") or (not line.is_asr and line.status not in ("declined", "deferred"))
    )


def cents_to_paise(amount_cents: int, rate: int) -> int:
    if amount_cents <= 0:
        return 0
    return max(100, amount_cents * rate)


async def latest_payment(session: AsyncSession, ro_id) -> Payment | None:
    paid = await session.scalar(
        select(Payment)
        .where(Payment.ro_id == ro_id, Payment.status == "paid")
        .order_by(Payment.paid_at.desc(), Payment.created_at.desc())
        .limit(1)
    )
    if paid is not None:
        return paid
    return await session.scalar(
        select(Payment).where(Payment.ro_id == ro_id).order_by(Payment.created_at.desc()).limit(1)
    )


async def build_payment_view(
    session: AsyncSession, ro: RepairOrder, lines: list[EstimateLine]
) -> v.PaymentView | None:
    ready = is_customer_ready(Stage(ro.stage))
    existing = await latest_payment(session, ro.id)
    if existing is not None and existing.status == "paid":
        return v.PaymentView(
            status="paid",
            amount_cents=existing.amount_cents,
            amount_paise=existing.amount_paise,
            currency=existing.currency,
            razorpay_order_id=existing.razorpay_order_id,
            razorpay_payment_id=existing.razorpay_payment_id,
            paid_at=existing.paid_at,
        )
    if not ready:
        return None
    settings = get_settings()
    amount_cents = compute_payable_cents(lines)
    amount_paise = cents_to_paise(amount_cents, settings.usd_to_inr_rate)
    return v.PaymentView(
        status="unpaid",
        amount_cents=amount_cents,
        amount_paise=amount_paise,
        currency="INR",
        razorpay_order_id=existing.razorpay_order_id if existing else None,
        razorpay_payment_id=existing.razorpay_payment_id if existing else None,
        paid_at=None,
    )


async def create_order(
    session: AsyncSession, http: httpx.AsyncClient, ro: RepairOrder
) -> v.PaymentOrderResponse:
    if not is_customer_ready(Stage(ro.stage)):
        raise HTTPException(status.HTTP_409_CONFLICT, "vehicle is not ready for payment yet")

    paid = await session.scalar(
        select(Payment).where(Payment.ro_id == ro.id, Payment.status == "paid").limit(1)
    )
    if paid is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "repair order is already paid")

    lines = list(await session.scalars(select(EstimateLine).where(EstimateLine.ro_id == ro.id)))
    amount_cents = compute_payable_cents(lines)
    if amount_cents <= 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "no payable balance due")

    settings = get_settings()
    if not settings.razorpay_configured:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env.",
        )

    assert settings.razorpay_key_id and settings.razorpay_key_secret
    amount_paise = cents_to_paise(amount_cents, settings.usd_to_inr_rate)

    try:
        resp = await http.post(
            RAZORPAY_ORDERS_URL,
            auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
            json={
                "amount": amount_paise,
                "currency": "INR",
                "receipt": ro.ro_number[:40],
                "notes": {"ro_id": str(ro.id), "ro_number": ro.ro_number},
            },
            timeout=10,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Razorpay connection error: {exc}") from exc

    if resp.status_code >= 300:
        detail = "Razorpay order creation failed"
        try:
            err = resp.json().get("error", {})
            if err.get("description"):
                detail = f"Razorpay error: {err['description']}"
        except Exception:  # noqa: BLE001
            pass
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail)

    order = resp.json()
    order_id = str(order["id"])

    session.add(
        Payment(
            ro_id=ro.id,
            razorpay_order_id=order_id,
            amount_cents=amount_cents,
            amount_paise=amount_paise,
            currency="INR",
            status="created",
        )
    )
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="customer",
        action="payment.order_created",
        details={"razorpay_order_id": order_id, "amount_cents": amount_cents, "amount_paise": amount_paise},
    )

    customer_name = " ".join(p for p in (ro.customer.first_name, ro.customer.last_name) if p)
    return v.PaymentOrderResponse(
        key_id=settings.razorpay_key_id,
        order_id=order_id,
        amount_paise=amount_paise,
        amount_cents=amount_cents,
        currency="INR",
        ro_number=ro.ro_number,
        customer_name=customer_name,
        dealership_name=ro.dealership.name,
        description=f"{ro.ro_number} · {ro.vehicle.label}",
    )


async def verify_payment(
    session: AsyncSession, ro: RepairOrder, body: rq.PaymentVerifyRequest
) -> Payment:
    settings = get_settings()
    if not settings.razorpay_configured or not settings.razorpay_key_secret:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env.",
        )

    payment = await session.scalar(
        select(Payment).where(Payment.ro_id == ro.id, Payment.razorpay_order_id == body.razorpay_order_id)
    )
    if payment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown payment order")

    if payment.status == "paid":
        return payment

    payload = f"{body.razorpay_order_id}|{body.razorpay_payment_id}".encode()
    expected = hmac.new(settings.razorpay_key_secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, body.razorpay_signature):
        payment.status = "failed"
        await audit.record(
            session,
            ro_id=ro.id,
            actor_type="customer",
            action="payment.verify_failed",
            details={"razorpay_order_id": body.razorpay_order_id, "razorpay_payment_id": body.razorpay_payment_id},
        )
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "invalid Razorpay payment signature")

    now = datetime.now(UTC)
    payment.status = "paid"
    payment.razorpay_payment_id = body.razorpay_payment_id
    payment.razorpay_signature = body.razorpay_signature
    payment.paid_at = now
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="customer",
        action="payment.paid",
        details={
            "razorpay_order_id": body.razorpay_order_id,
            "razorpay_payment_id": body.razorpay_payment_id,
            "amount_paise": payment.amount_paise,
            "amount_cents": payment.amount_cents,
        },
    )
    return payment
