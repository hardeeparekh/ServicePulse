"""Print row counts of the key tables for the configured DATABASE_URL. Usage: python -m scripts.dbstatus"""
from __future__ import annotations

import asyncio

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.core.db import _connect_args

TABLES = ("dealerships", "advisors", "customers", "vehicles", "repair_orders", "op_code_history")


async def main() -> None:
    url = get_settings().database_url
    engine = create_async_engine(url, connect_args=_connect_args(url))
    async with engine.connect() as conn:
        host = url.split("@")[-1].split("/")[0]
        print(f"database host: {host}")
        for table in TABLES:
            print(f"  {table:16} {await conn.scalar(text(f'select count(*) from {table}'))}")
        print(f"  {'auth.users':16} {await conn.scalar(text('select count(*) from auth.users'))}")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
