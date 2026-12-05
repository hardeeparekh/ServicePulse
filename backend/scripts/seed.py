"""Idempotent demo seed. Usage: python -m scripts.seed

Local Docker (auth stub present): creates two auth.users rows for the advisors.
Real Supabase: create two advisor users in the dashboard first, then pass their
ids as ADVISOR_AUTH_IDS=<uuid>,<uuid>.
"""

from __future__ import annotations

import asyncio
import os
import random
import uuid
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select, text

from app.core import db
from app.models import Advisor, Customer, Dealership, OpCodeHistory, ShopCapacity, Vehicle

DEALERSHIP = "Tekion Demo Toyota"
TIMEZONE = "Asia/Kolkata"
ADVISORS = [("Elena M.", "elena@demo.local"), ("Raj P.", "raj@demo.local")]
CUSTOMERS = [
    ("Ana", "Rivera", "+15550000001", "es", (2023, "Toyota", "RAV4", "XLE")),
    ("Marcus", "Lee", "+15550000002", "en", (2021, "Toyota", "Camry", "SE")),
    ("Priya", "Shah", "+15550000003", "en", (2022, "Toyota", "Highlander", "XLE")),
]
HISTORY = {"BRK-PAD-FRT": (1.2, 0.30), "LOF": (0.5, 0.05), "BATT-CCA": (0.3, 0.10), "TIRE-TREAD": (1.0, 0.15)}


async def advisor_ids(session) -> list[uuid.UUID]:
    env = os.environ.get("ADVISOR_AUTH_IDS")
    if env:
        return [uuid.UUID(x.strip()) for x in env.split(",")]
    has_auth = await session.scalar(text("select to_regclass('auth.users') is not null"))
    if not has_auth:
        raise SystemExit("auth.users not found and ADVISOR_AUTH_IDS not set")
    ids: list[uuid.UUID] = []
    for _, email in ADVISORS:
        found = await session.scalar(text("select id from auth.users where email = :e"), {"e": email})
        if found is None:
            found = await session.scalar(text("insert into auth.users (email) values (:e) returning id"), {"e": email})
        ids.append(found)
    return ids


async def main(*, dispose: bool = True) -> None:
    db.init_engine()
    async with db.session_factory()() as session:
        d = await session.scalar(select(Dealership).where(Dealership.name == DEALERSHIP))
        if d is None:
            d = Dealership(name=DEALERSHIP, timezone=TIMEZONE)
            session.add(d)
            await session.flush()

        ids = await advisor_ids(session)
        for (name, _), aid in zip(ADVISORS, ids, strict=False):
            if await session.get(Advisor, aid) is None:
                session.add(Advisor(id=aid, dealership_id=d.id, display_name=name))

        for first, last, phone, lang, (year, make, model, trim) in CUSTOMERS:
            c = await session.scalar(
                select(Customer).where(Customer.dealership_id == d.id, Customer.phone_e164 == phone)
            )
            if c is None:
                c = Customer(
                    dealership_id=d.id,
                    first_name=first,
                    last_name=last,
                    phone_e164=phone,
                    language=lang,
                    sms_opt_in=True,
                    opt_in_at=datetime.now(UTC),
                )
                session.add(c)
                await session.flush()
                session.add(Vehicle(customer_id=c.id, year=year, make=make, model=model, trim=trim))

        tz = ZoneInfo(d.timezone)
        today = datetime.now(tz).date()
        if await session.get(ShopCapacity, (d.id, today)) is None:
            session.add(
                ShopCapacity(
                    dealership_id=d.id,
                    day=today,
                    bay_count=4,
                    booked_hours=Decimal("6"),
                    open_at=datetime.combine(today, time(7, 30), tzinfo=tz),
                    close_at=datetime.combine(today, time(18, 0), tzinfo=tz),
                )
            )

        if not await session.scalar(select(OpCodeHistory.id).where(OpCodeHistory.dealership_id == d.id).limit(1)):
            rng = random.Random(7)
            for code, (planned, overrun) in HISTORY.items():
                for _ in range(15):
                    actual = planned * (1 + rng.gauss(overrun, 0.05))
                    session.add(
                        OpCodeHistory(
                            dealership_id=d.id,
                            op_code=code,
                            planned_hours=Decimal(str(planned)),
                            actual_hours=Decimal(f"{max(actual, 0.1):.2f}"),
                            completed_at=datetime.now(UTC) - timedelta(days=rng.randint(1, 90)),
                        )
                    )
        await session.commit()
        print(f"dealership_id={d.id}")
        print(f"DEV_ADVISOR_ID={ids[0]}")
    if dispose:
        await db.dispose()


if __name__ == "__main__":
    asyncio.run(main())
