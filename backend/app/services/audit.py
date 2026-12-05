from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog


async def record(
    session: AsyncSession,
    *,
    ro_id: uuid.UUID | None,
    actor_type: str,
    action: str,
    actor_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    session.add(AuditLog(ro_id=ro_id, actor_type=actor_type, actor_id=actor_id, action=action, details=details or {}))
