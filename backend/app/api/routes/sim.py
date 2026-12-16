"""Dealer simulator: stands in for the DMS during the demo.

Everything here goes through events_service.ingest, the same path a real
Tekion webhook adapter would use.
"""

from __future__ import annotations

import asyncio
import logging
import random
import uuid
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import deps
from app.core.db import get_session, session_factory
from app.core.security import require_sim_key
from app.models import Advisor, Customer, CustomerMessage, Dealership, EstimateLine, RepairOrder, RoEvent, Vehicle
from app.schemas import requests as rq
from app.schemas import views as v
from app.services import audit, email_service, estimate_service, events_service, media_service, realtime
from app.services.events_service import Deps

log = logging.getLogger(__name__)
router = APIRouter(prefix="/sim", tags=["simulator"], dependencies=[Depends(require_sim_key)])

SAMPLE_NOTES = [
    {
        "op_code": "BRK-PAD-FRT",
        "transcript": "Front pads measuring 3 millimeters, worn to the wear indicator, recommend replace.",
        "reading": 3.0,
        "tech_severity": "red",
    },
    {
        "op_code": "BRK-PAD-FRT",
        "transcript": "Front pads at 6 millimeters, marking red to be safe.",
        "reading": 6.0,
        "tech_severity": "red",
    },
    {
        "op_code": "TIRE-TREAD",
        "transcript": "Tread depth 4 thirty-seconds on all four, getting low.",
        "reading": 4.0,
        "tech_severity": "yellow",
    },
    {
        "op_code": "BATT-CCA",
        "transcript": "Battery tested at 58 percent of rated cold cranking, weak.",
        "reading": 58.0,
        "tech_severity": "red",
    },
    {
        "op_code": "WIPER-FRT",
        "transcript": "Front wiper blades streaking and torn at the edge.",
        "reading": None,
        "tech_severity": "yellow",
    },
    {
        "op_code": "FILTER-CABIN",
        "transcript": "Cabin air filter is dirty, leaves and debris.",
        "reading": None,
        "tech_severity": "yellow",
    },
    {
        "op_code": "BRAKE-FLUID-H2O",
        "transcript": "Brake fluid test shows 3.5 percent moisture.",
        "reading": 3.5,
        "tech_severity": "red",
    },
    {
        "op_code": "BRK-RTR-FRT",
        "transcript": "Front rotors measure 25.5 millimeters, under minimum thickness.",
        "reading": 25.5,
        "tech_severity": "red",
    },
]


@router.get("/catalog")
async def catalog(session: AsyncSession = Depends(get_session)) -> dict:
    from app.domain.spec_check import load_specs
    from app.intel import explain

    specs = load_specs()
    menu = estimate_service.menu()["items"]
    customer_rows = list(await session.scalars(select(Customer).order_by(Customer.first_name)))
    vehicles_by_customer: dict[uuid.UUID, list[Vehicle]] = defaultdict(list)
    if customer_rows:
        for v in await session.scalars(select(Vehicle)):
            vehicles_by_customer[v.customer_id].append(v)

    customers = [
        {
            "id": str(c.id),
            "dealership_id": str(c.dealership_id),
            "first_name": c.first_name,
            "email": c.email,
            "phone_e164": c.phone_e164,
            "language": c.language,
            "vehicles": [
                {"id": str(x.id), "label": x.label, "vehicle_number": x.vehicle_number}
                for x in vehicles_by_customer[c.id]
            ],
        }
        for c in customer_rows
    ]
    advisors = [
        {"id": str(a.id), "display_name": a.display_name, "dealership_id": str(a.dealership_id)}
        for a in await session.scalars(select(Advisor))
    ]
    op_codes = []
    for code, item in menu.items():
        tpl = explain.template_for(code)
        price = item["parts_cents"] + item["labor_cents"]
        op_codes.append(
            {
                "op_code": code,
                "dms_label": (tpl or {}).get("dms_label", code),
                "customer_name_en": (tpl or {}).get("customer_name", {}).get("en", item["description"]),
                "menu_price_cents": price + estimate_service.tax_for(item["parts_cents"], item["labor_cents"]),
                "has_spec": code in specs and specs[code].limit is not None,
            }
        )
    dealerships = [
        {"id": str(d.id), "name": d.name} for d in await session.scalars(select(Dealership).order_by(Dealership.name))
    ]
    return {
        "dealerships": dealerships,
        "customers": customers,
        "advisors": advisors,
        "op_codes": op_codes,
        "sample_notes": SAMPLE_NOTES,
    }


def _split_name(full_name: str) -> tuple[str, str | None]:
    parts = full_name.strip().split(None, 1)
    return parts[0], parts[1] if len(parts) > 1 else None


async def _ensure_phone_available(
    session: AsyncSession, dealership_id: uuid.UUID, phone: str, owner_id: uuid.UUID | None = None
) -> None:
    phone_owner = await session.scalar(
        select(Customer).where(Customer.dealership_id == dealership_id, Customer.phone_e164 == phone)
    )
    if phone_owner is not None and phone_owner.id != owner_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "Phone number is already registered to another customer")


async def _resolve_or_create_customer_vehicle(
    session: AsyncSession, body: rq.SimCreateRo
) -> tuple[Customer, Vehicle]:
    if body.customer_id and body.vehicle_id:
        customer = await session.get(Customer, body.customer_id)
        vehicle = await session.get(Vehicle, body.vehicle_id)
        if customer is None or vehicle is None or vehicle.customer_id != customer.id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "unknown customer or vehicle")
        return customer, vehicle

    assert body.customer_name and body.email and body.vehicle_number
    vehicle_number = body.vehicle_number.strip().upper()
    email_norm = body.email.strip().lower()
    first_name, last_name = _split_name(body.customer_name)
    phone = body.phone_e164 or None

    existing_vehicle = await session.scalar(
        select(Vehicle).where(func.upper(func.trim(Vehicle.vehicle_number)) == vehicle_number)
    )
    if existing_vehicle is not None:
        existing_customer = await session.get(Customer, existing_vehicle.customer_id)
        if existing_customer is None or existing_customer.dealership_id != body.dealership_id:
            raise HTTPException(status.HTTP_409_CONFLICT, f"Vehicle number {vehicle_number} is already registered")
        if existing_customer.email and existing_customer.email.strip().lower() != email_norm:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"Vehicle number {vehicle_number} is already registered to another customer",
            )
        if not existing_customer.email:
            existing_customer.email = email_norm
        existing_customer.first_name = first_name
        existing_customer.last_name = last_name
        if phone and phone != existing_customer.phone_e164:
            await _ensure_phone_available(session, body.dealership_id, phone, existing_customer.id)
            existing_customer.phone_e164 = phone
        if not existing_customer.sms_opt_in:
            existing_customer.sms_opt_in = True
            existing_customer.opt_in_at = datetime.now(UTC)
        await session.flush()
        return existing_customer, existing_vehicle

    customer = await session.scalar(
        select(Customer).where(
            Customer.dealership_id == body.dealership_id,
            func.lower(func.trim(Customer.email)) == email_norm,
        )
    )
    if customer is None:
        if phone:
            await _ensure_phone_available(session, body.dealership_id, phone)
        customer = Customer(
            dealership_id=body.dealership_id,
            first_name=first_name,
            last_name=last_name,
            email=email_norm,
            phone_e164=phone,
            language="en",
            sms_opt_in=True,
            opt_in_at=datetime.now(UTC),
        )
        session.add(customer)
        await session.flush()
    else:
        customer.first_name = first_name
        customer.last_name = last_name
        if phone and phone != customer.phone_e164:
            await _ensure_phone_available(session, body.dealership_id, phone, customer.id)
            customer.phone_e164 = phone

    vehicle = Vehicle(
        customer_id=customer.id,
        make=vehicle_number,
        model="",
        vehicle_number=vehicle_number,
    )
    session.add(vehicle)
    await session.flush()
    return customer, vehicle


def _ro_open_payload(body: rq.SimCreateRo, customer: Customer, vehicle: Vehicle) -> dict:
    booked_lines: list[dict[str, str]] = [{"op_code": c} for c in body.booked_op_codes]
    if body.other_booked_work:
        booked_lines.append({"op_code": "OTHER", "description": body.other_booked_work})
    return {
        "dealership_id": str(customer.dealership_id),
        "customer_id": str(customer.id),
        "vehicle_id": str(vehicle.id),
        "advisor_id": str(body.advisor_id) if body.advisor_id else None,
        "ro_number": f"RO-{random.randint(10000, 99999)}",
        "promise_at": (datetime.now(UTC) + timedelta(hours=body.promise_in_hours)).isoformat(),
        "booked_lines": booked_lines,
    }


@router.post("/ro")
async def create_ro(
    body: rq.SimCreateRo, session: AsyncSession = Depends(get_session), d: Deps = Depends(deps)
) -> dict:
    customer, vehicle = await _resolve_or_create_customer_vehicle(session, body)
    result = await events_service.ingest(
        session,
        d,
        event_type="ro_opened",
        ro_id=None,
        source="advisor",
        idempotency_key=f"open-{uuid.uuid4()}",
        payload=_ro_open_payload(body, customer, vehicle),
        occurred_at=None,
    )
    return {
        "ro_id": str(result.ro.id),
        "ro_number": result.ro.ro_number,
        "customer_link": result.ro.__dict__.get("_customer_link"),
    }


@router.get("/ros")
async def active_ros(session: AsyncSession = Depends(get_session)) -> list[dict]:
    rows = list(
        await session.scalars(
            select(RepairOrder)
            .where(RepairOrder.stage.not_in(["closed"]))
            .order_by(RepairOrder.opened_at.desc())
            .limit(50)
        )
    )
    if not rows:
        return []

    ro_ids = [r.id for r in rows]
    opened_by_ro: dict[uuid.UUID, dict] = {}
    for ev in await session.scalars(
        select(RoEvent).where(RoEvent.ro_id.in_(ro_ids), RoEvent.event_type == "ro_opened")
    ):
        opened_by_ro.setdefault(ev.ro_id, ev.payload)

    booked_by_ro: dict[uuid.UUID, list[str]] = defaultdict(list)
    for ro_id, desc in await session.execute(
        select(EstimateLine.ro_id, EstimateLine.description)
        .where(EstimateLine.ro_id.in_(ro_ids), EstimateLine.is_asr.is_(False))
        .order_by(EstimateLine.created_at)
    ):
        booked_by_ro[ro_id].append(desc)

    out = []
    for r in rows:
        opened_payload = opened_by_ro.get(r.id)
        full_name = f"{r.customer.first_name} {r.customer.last_name}".strip() if r.customer.last_name else r.customer.first_name
        out.append(
            {
                "ro_id": str(r.id),
                "ro_number": r.ro_number,
                "stage": r.stage,
                "etd_status": r.etd_status,
                "customer_first_name": r.customer.first_name,
                "customer_name": full_name,
                "customer_email": r.customer.email,
                "customer_phone": r.customer.phone_e164,
                "vehicle": r.vehicle.label,
                "vehicle_number": r.vehicle.vehicle_number,
                "advisor_name": r.advisor.display_name if r.advisor else None,
                "promise_at": r.promise_at.isoformat(),
                "booked_work": booked_by_ro[r.id],
                "customer_link": opened_payload.get("customer_link") if opened_payload else None,
            }
        )
    return out


@router.post("/ros/{ro_id}/email-link")
async def email_link(ro_id: uuid.UUID, session: AsyncSession = Depends(get_session)) -> dict:
    """Email the customer their live tracking link (the address given when the RO was created)."""
    ro = await session.get(RepairOrder, ro_id)
    if ro is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "repair order not found")
    to = (ro.customer.email or "").strip()
    if not to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "This customer has no email address")
    opened = await session.scalar(select(RoEvent).where(RoEvent.ro_id == ro.id, RoEvent.event_type == "ro_opened"))
    link = opened.payload.get("customer_link") if opened else None
    if not link:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "This repair order has no tracking link")
    msg = email_service.tracking_link_message(
        to=to,
        first_name=ro.customer.first_name,
        dealership=ro.dealership.name,
        vehicle=ro.vehicle.vehicle_number or ro.vehicle.label,
        ro_number=ro.ro_number,
        link=link,
    )
    try:
        await email_service.send(msg)
    except email_service.EmailNotConfigured as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from e
    except Exception as e:  # noqa: BLE001 - report SMTP failures to the caller
        log.exception("tracking link email failed")
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Could not send the email: {e}") from e
    await audit.record(session, ro_id=ro.id, actor_type="system", action="email.tracking_link", details={"to": to})
    return {"sent_to": to}


@router.get("/outbox")
async def outbox(limit: int = Query(default=50, ge=1, le=200), session: AsyncSession = Depends(get_session)) -> dict:
    rows = await session.scalars(
        select(CustomerMessage)
        .where(CustomerMessage.sent_at.is_not(None))
        .order_by(CustomerMessage.sent_at.desc())
        .limit(limit)
    )
    out = []
    for m in rows:
        ro = await session.get(RepairOrder, m.ro_id)
        out.append(
            {
                "id": str(m.id),
                "ro_id": str(m.ro_id),
                "to": ro.customer.phone_e164 or ro.customer.email or "unknown",
                "text": m.final_text,
                "kind": m.kind,
                "status": m.status,
                "sent_at": m.sent_at.isoformat(),
            }
        )
    return {"messages": out}


async def _fire(
    d: Deps, ro_id: uuid.UUID | None, event_type: str, source: str, payload: dict
) -> events_service.IngestResult:
    async with session_factory()() as session:
        result = await events_service.ingest(
            session,
            d,
            event_type=event_type,
            ro_id=ro_id,
            source=source,
            idempotency_key=f"sim-{uuid.uuid4()}",
            payload=payload,
            occurred_at=None,
        )
        await session.commit()
        return result


def _open_payload(dealership_id: uuid.UUID, customer: Customer, vehicle: Vehicle, advisor: Advisor | None) -> dict:
    return {
        "dealership_id": str(dealership_id),
        "customer_id": str(customer.id),
        "vehicle_id": str(vehicle.id),
        "advisor_id": str(advisor.id) if advisor else None,
        "ro_number": f"RO-{random.randint(10000, 99999)}",
        "promise_at": (datetime.now(UTC) + timedelta(hours=random.uniform(3, 6))).isoformat(),
        "booked_lines": [{"op_code": "LOF"}, {"op_code": "MPI"}],
    }


async def _run_visit(d: Deps, rid: uuid.UUID, speed: float, with_parts_hold: bool) -> None:
    """The rest of one scripted visit after check-in. Delays shrink with `speed`; failures are logged, never raised."""

    async def pause(seconds: float) -> None:
        await asyncio.sleep(seconds * random.uniform(0.6, 1.4) / speed)

    try:
        await pause(30)
        await _fire(d, rid, "bay_assigned", "dispatcher", {"bay": str(random.randint(1, 8))})
        await pause(20)
        for _ in range(3):  # tech clock flicker: debounced away on the customer side
            await _fire(d, rid, "tech_clock_on", "technician", {})
            await pause(2)
            await _fire(d, rid, "tech_clock_off", "technician", {})
            await pause(2)
        await _fire(d, rid, "tech_clock_on", "technician", {})
        await pause(60)
        note = random.choice([n for n in SAMPLE_NOTES if n["op_code"] in ("BRK-PAD-FRT", "BATT-CCA", "FILTER-CABIN")])
        await _fire(d, rid, "mpi_uploaded", "technician", {"findings": [dict(note)]})
        await pause(40)
        await _fire(d, rid, "estimate_created", "advisor", {"lines": [{"op_code": note["op_code"], "menu": True}]})
        await pause(60)
        if with_parts_hold:
            await _fire(
                d,
                rid,
                "parts_hold",
                "parts",
                {"op_code": note["op_code"], "eta": (datetime.now(UTC) + timedelta(hours=6)).isoformat()},
            )
            await pause(40)
            await _fire(d, rid, "parts_arrived", "parts", {"op_code": note["op_code"]})
        await _fire(d, rid, "repair_started", "technician", {})
        await pause(90)
        await _fire(d, rid, "qc_passed", "technician", {})
        await pause(20)
        await _fire(d, rid, "vehicle_staged", "porter", {})
    except Exception:  # noqa: BLE001 - background task must not crash the loop
        log.exception("simulated visit failed")


@router.post("/replay-day")
async def replay_day(
    body: rq.SimReplay, tasks: BackgroundTasks, session: AsyncSession = Depends(get_session), d: Deps = Depends(deps)
) -> dict:
    customers = list(await session.scalars(select(Customer).where(Customer.dealership_id == body.dealership_id)))
    advisor = await session.scalar(select(Advisor).where(Advisor.dealership_id == body.dealership_id))
    vehicles = {c.id: await session.scalar(select(Vehicle).where(Vehicle.customer_id == c.id)) for c in customers}
    picks = [(c, vehicles[c.id]) for c in customers if vehicles[c.id]]
    ro_ids: list[str] = []
    # Open every RO now so the caller gets their ids; the rest of each visit runs in the background.
    for i in range(body.ro_count):
        c, veh = picks[i % len(picks)]
        opened = await events_service.ingest(
            session,
            d,
            event_type="ro_opened",
            ro_id=None,
            source="advisor",
            idempotency_key=f"replay-{uuid.uuid4()}",
            payload=_open_payload(body.dealership_id, c, veh, advisor),
            occurred_at=None,
        )
        ro_ids.append(str(opened.ro.id))
        tasks.add_task(_run_visit, d, opened.ro.id, body.speed, with_parts_hold=(i == 1))
    return {"started": True, "ro_ids": ro_ids}


# ---------------------------------------------------------------------------
# Part photos and videos from the shop floor (the advisor shares them with the customer)
# ---------------------------------------------------------------------------


async def _sim_ro(session: AsyncSession, ro_id: uuid.UUID) -> RepairOrder:
    ro = await session.get(RepairOrder, ro_id)
    if ro is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "repair order not found")
    return ro


@router.get("/ros/{ro_id}/media")
async def list_media(ro_id: uuid.UUID, session: AsyncSession = Depends(get_session)) -> dict:
    """Photos/videos on the RO plus its estimate lines (to link an upload to a repair)."""
    ro = await _sim_ro(session, ro_id)
    lines = await session.scalars(
        select(EstimateLine).where(EstimateLine.ro_id == ro.id).order_by(EstimateLine.created_at)
    )
    items = await media_service.views(await media_service.list_for(session, ro.id))
    return {
        "media": [m.model_dump(mode="json") for m in items],
        "lines": [{"id": str(ln.id), "description": ln.description} for ln in lines],
    }


@router.post("/ros/{ro_id}/media", response_model=v.MediaView)
async def upload_media(
    ro_id: uuid.UUID,
    file: Annotated[UploadFile, File()],
    caption: Annotated[str | None, Form()] = None,
    estimate_line_id: Annotated[uuid.UUID | None, Form()] = None,
    session: AsyncSession = Depends(get_session),
    d: Deps = Depends(deps),
) -> v.MediaView:
    ro = await _sim_ro(session, ro_id)
    item = await media_service.add(session, ro, file, caption=caption, estimate_line_id=estimate_line_id)
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "media")
    return (await media_service.views([item]))[0]


@router.delete("/ros/{ro_id}/media/{media_id}", status_code=204)
async def delete_media(
    ro_id: uuid.UUID, media_id: uuid.UUID, session: AsyncSession = Depends(get_session), d: Deps = Depends(deps)
) -> None:
    ro = await _sim_ro(session, ro_id)
    item = await media_service.get(session, ro.id, media_id)
    if item.shared_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "the advisor already shared this with the customer")
    await media_service.delete(session, ro, media_id, actor_type="technician")
    await realtime.ro_updated(d.http, str(ro.id), str(ro.dealership_id), "media")
