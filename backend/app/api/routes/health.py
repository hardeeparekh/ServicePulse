from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.db import get_session

router = APIRouter(tags=["health"])


@router.get("/healthz")
async def healthz(request: Request, session: AsyncSession = Depends(get_session)) -> dict:
    s = get_settings()
    try:
        await session.execute(text("select 1"))
        db = "ok"
    except Exception:  # noqa: BLE001 - health endpoint reports, never raises
        db = "error"
    return {
        "ok": db == "ok",
        "db": db,
        "llm": request.app.state.llm.name,
        "supabase": s.supabase_configured,
        "sms_dry_run": s.sms_dry_run,
    }
