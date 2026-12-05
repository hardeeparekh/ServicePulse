"""Dealer simulator: stands in for the DMS during the demo.

Everything here goes through events_service.ingest, the same path a real
Tekion webhook adapter would use.
"""

from __future__ import annotations

import asyncio
import logging
import random
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import deps
from app.core.db import get_session, session_factory
from app.core.security import require_sim_key
from app.models import Advisor, Customer, CustomerMessage, Dealership, RepairOrder, RoEvent, Vehicle
from app.schemas import requests as rq
from app.services import estimate_service, events_service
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
    customers = []
    for c in await session.scalars(select(Customer).order_by(Customer.first_name)):
        vehicles = list(await session.scalars(select(Vehicle).where(Vehicle.customer_id == c.id)))
        customers.append(
            {
                "id": str(c.id),
                "dealership_id": str(c.dealership_id),
                "first_name": c.first_name,
                "phone_e164": c.phone_e164,
                "language": c.language,
                "vehicles": [{"id": str(x.id), "label": x.label} for x in vehicles],
            }
        )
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


def _ro_open_payload(body: rq.SimCreateRo, customer: Customer) -> dict:
    return {
        "dealership_id": str(customer.dealership_id),
        "customer_id": str(body.customer_id),
        "vehicle_id": str(body.vehicle_id),
        "advisor_id": str(body.advisor_id) if body.advisor_id else None,
        "ro_number": f"RO-{random.randint(10000, 99999)}",
        "promise_at": (datetime.now(UTC) + timedelta(hours=body.promise_in_hours)).isoformat(),
        "booked_lines": [{"op_code": c} for c in body.booked_op_codes],
    }


@router.post("/ro")
async def create_ro(
    body: rq.SimCreateRo, session: AsyncSession = Depends(get_session), d: Deps = Depends(deps)
) -> dict:
    customer = await session.get(Customer, body.customer_id)
    result = await events_service.ingest(
        session,
        d,
        event_type="ro_opened",
        ro_id=None,
        source="advisor",
        idempotency_key=f"open-{uuid.uuid4()}",
        payload=_ro_open_payload(body, customer),
        occurred_at=None,
    )
    return {
        "ro_id": str(result.ro.id),
        "ro_number": result.ro.ro_number,
        "customer_link": result.ro.__dict__.get("_customer_link"),
    }


@router.get("/ros")
async def active_ros(session: AsyncSession = Depends(get_session)) -> list[dict]:
    rows = await session.scalars(
        select(RepairOrder).where(RepairOrder.stage.not_in(["closed"])).order_by(RepairOrder.opened_at.desc()).limit(50)
    )
    out = []
    for r in rows:
        opened = await session.scalar(select(RoEvent).where(RoEvent.ro_id == r.id, RoEvent.event_type == "ro_opened"))
        out.append(
            {
                "ro_id": str(r.id),
                "ro_number": r.ro_number,
                "stage": r.stage,
                "etd_status": r.etd_status,
                "customer_first_name": r.customer.first_name,
                "vehicle": r.vehicle.label,
                "customer_link": opened.payload.get("customer_link") if opened else None,
            }
        )
    return out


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
                "to": ro.customer.phone_e164,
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
