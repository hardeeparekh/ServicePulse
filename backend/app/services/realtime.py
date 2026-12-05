"""Supabase Realtime broadcast. Clients refetch on these signals.

Never raises: a realtime hiccup must not fail a DMS event.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.core.config import get_settings

log = logging.getLogger(__name__)


async def broadcast(client: httpx.AsyncClient | None, topic: str, event: str, payload: dict[str, Any]) -> None:
    settings = get_settings()
    if client is None or not settings.supabase_configured:
        log.debug("realtime (disabled) %s %s %s", topic, event, payload)
        return
    try:
        resp = await client.post(
            f"{settings.supabase_url}/realtime/v1/api/broadcast",
            headers={
                "apikey": settings.supabase_service_role_key or "",
                "Authorization": f"Bearer {settings.supabase_service_role_key}",
            },
            json={"messages": [{"topic": topic, "event": event, "payload": payload}]},
            timeout=3,
        )
        if resp.status_code >= 300:
            log.warning("realtime broadcast failed %s: %s", resp.status_code, resp.text[:200])
    except httpx.HTTPError as exc:
        log.warning("realtime broadcast error: %s", exc)


async def ro_updated(client: httpx.AsyncClient | None, ro_id: str, dealership_id: str, reason: str) -> None:
    await broadcast(client, f"ro:{ro_id}", "ro.updated", {"ro_id": ro_id, "reason": reason})
    await broadcast(client, f"dealership:{dealership_id}", "queue.updated", {"ro_id": ro_id})
