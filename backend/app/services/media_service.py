"""Photos and videos of parts: the shop floor uploads them, the advisor shares them with the customer.

Files live in the private Supabase Storage bucket `part-media`; views carry short-lived signed URLs.
"""

from __future__ import annotations

import logging
import time
import uuid
from datetime import UTC, datetime

import httpx
from fastapi import HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import EstimateLine, PartMedia, RepairOrder
from app.schemas import views as v
from app.services import audit

log = logging.getLogger(__name__)

BUCKET = "part-media"
MAX_PHOTO_BYTES = 10 * 1024 * 1024
MAX_VIDEO_BYTES = 50 * 1024 * 1024
MAX_PER_RO = 30
SIGNED_URL_SECONDS = 3600
# Reuse a signed URL until it has this long left, so polling clients keep a stable URL (and the browser cache).
_RESIGN_BEFORE_SECONDS = 600
_EXT = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "video/webm": "webm",
}

_signed: dict[str, tuple[str, float]] = {}
_http: httpx.AsyncClient | None = None


def _client() -> httpx.AsyncClient:
    global _http
    if _http is None:
        _http = httpx.AsyncClient(timeout=60)
    return _http


def _storage() -> tuple[str, dict[str, str]]:
    s = get_settings()
    if not s.supabase_configured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "file storage is not configured (Supabase)")
    key = s.supabase_service_role_key or ""
    return f"{s.supabase_url}/storage/v1", {"apikey": key, "Authorization": f"Bearer {key}"}


def _sniff(data: bytes) -> str | None:
    """Content type from the file's magic bytes; the browser-supplied type is not trusted."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        return "video/webm"
    if data[4:8] == b"ftyp":
        brand = data[8:12]
        if brand == b"qt  ":
            return "video/quicktime"
        if brand.startswith((b"iso", b"mp4", b"avc", b"M4V", b"3gp", b"dash", b"mmp4")):
            return "video/mp4"
    return None


async def _sign(paths: list[str]) -> dict[str, str]:
    """Signed URLs for storage paths, cached until close to expiry. Missing ones are left out."""
    # Wall clock: the signed URL expires on Supabase's clock, and monotonic time pauses while the machine sleeps.
    now = time.time()
    out: dict[str, str] = {}
    for p in paths:
        hit = _signed.get(p)
        if hit and hit[1] - now > _RESIGN_BEFORE_SECONDS:
            out[p] = hit[0]
    todo = [p for p in paths if p not in out]
    if not todo:
        return out
    try:
        base, headers = _storage()
        resp = await _client().post(
            f"{base}/object/sign/{BUCKET}", headers=headers, json={"expiresIn": SIGNED_URL_SECONDS, "paths": todo}
        )
        resp.raise_for_status()
        for item in resp.json():
            signed, path = item.get("signedURL"), item.get("path")
            if signed and path:
                url = f"{base}{signed}"
                _signed[path] = (url, now + SIGNED_URL_SECONDS)
                out[path] = url
    except (httpx.HTTPError, HTTPException) as exc:
        log.warning("signing media URLs failed: %s", exc)
    return out


async def views(rows: list[PartMedia]) -> list[v.MediaView]:
    urls = await _sign([m.storage_path for m in rows]) if rows else {}
    return [
        v.MediaView(
            id=m.id,
            kind=m.kind,
            content_type=m.content_type,
            url=urls.get(m.storage_path),
            caption=m.caption,
            estimate_line_id=m.estimate_line_id,
            shared=m.shared_at is not None,
            customer_decision=m.customer_decision,
            customer_note=m.customer_note,
            customer_decided_at=m.customer_decided_at,
            created_at=m.created_at,
        )
        for m in rows
    ]


async def list_for(session: AsyncSession, ro_id: uuid.UUID) -> list[PartMedia]:
    rows = await session.scalars(select(PartMedia).where(PartMedia.ro_id == ro_id).order_by(PartMedia.created_at))
    return list(rows)


async def add(
    session: AsyncSession, ro: RepairOrder, file: UploadFile, *, caption: str | None, estimate_line_id: uuid.UUID | None
) -> PartMedia:
    """Shop-floor upload. Hidden from the customer until an advisor shares it."""
    data = await file.read(MAX_VIDEO_BYTES + 1)
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "empty file")
    content_type = _sniff(data)
    if content_type is None:
        raise HTTPException(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "only JPEG, PNG or WebP photos and MP4, MOV or WebM videos"
        )
    kind = "video" if content_type.startswith("video/") else "photo"
    limit = MAX_VIDEO_BYTES if kind == "video" else MAX_PHOTO_BYTES
    if len(data) > limit:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, f"{kind} must be {limit // (1024 * 1024)} MB or smaller")

    count = await session.scalar(select(func.count()).select_from(PartMedia).where(PartMedia.ro_id == ro.id))
    if (count or 0) >= MAX_PER_RO:
        raise HTTPException(status.HTTP_409_CONFLICT, f"at most {MAX_PER_RO} photos and videos per repair order")
    if estimate_line_id is not None:
        line = await session.get(EstimateLine, estimate_line_id)
        if line is None or line.ro_id != ro.id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "estimate line is not on this repair order")

    media_id = uuid.uuid4()
    path = f"{ro.id}/{media_id}.{_EXT[content_type]}"
    base, headers = _storage()
    try:
        resp = await _client().post(
            f"{base}/object/{BUCKET}/{path}", headers={**headers, "Content-Type": content_type}, content=data
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "could not reach file storage") from exc
    if resp.status_code >= 300:
        log.warning("storage upload failed %s: %s", resp.status_code, resp.text[:200])
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "file storage rejected the upload")

    item = PartMedia(
        id=media_id,
        ro_id=ro.id,
        estimate_line_id=estimate_line_id,
        kind=kind,
        caption=(caption or "").strip()[:200] or None,
        content_type=content_type,
        size_bytes=len(data),
        storage_path=path,
    )
    session.add(item)
    await session.flush()
    await session.refresh(item, ["created_at"])
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="technician",
        action="media.uploaded",
        details={
            "media_id": str(media_id),
            "kind": kind,
            "estimate_line_id": str(estimate_line_id) if estimate_line_id else None,
        },
    )
    return item


async def get(session: AsyncSession, ro_id: uuid.UUID, media_id: uuid.UUID) -> PartMedia:
    item = await session.scalar(select(PartMedia).where(PartMedia.id == media_id, PartMedia.ro_id == ro_id))
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown photo or video")
    return item


async def share(session: AsyncSession, ro: RepairOrder, media_id: uuid.UUID, advisor_id: uuid.UUID) -> PartMedia:
    item = await get(session, ro.id, media_id)
    if item.shared_at is None:
        item.shared_at = datetime.now(UTC)
        item.shared_by = advisor_id
        await audit.record(
            session,
            ro_id=ro.id,
            actor_type="advisor",
            actor_id=str(advisor_id),
            action="media.shared",
            details={"media_id": str(media_id)},
        )
    return item


async def customer_decide(
    session: AsyncSession, ro: RepairOrder, item: PartMedia, decision: str, note: str | None
) -> PartMedia:
    """The customer approves or declines a photo / video the advisor shared. They may change their mind."""
    if item.shared_at is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown photo or video")
    item.customer_decision = decision
    item.customer_note = (note or "").strip()[:500] or None
    item.customer_decided_at = datetime.now(UTC)
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type="customer",
        action=f"media.{decision}",
        details={"media_id": str(item.id), "note": item.customer_note},
    )
    return item


async def delete(
    session: AsyncSession, ro: RepairOrder, media_id: uuid.UUID, *, actor_type: str, actor_id: str | None = None
) -> None:
    item = await get(session, ro.id, media_id)
    path = item.storage_path
    await session.delete(item)
    await audit.record(
        session,
        ro_id=ro.id,
        actor_type=actor_type,
        actor_id=actor_id,
        action="media.deleted",
        details={"media_id": str(media_id)},
    )
    await session.flush()
    _signed.pop(path, None)
    try:
        base, headers = _storage()
        await _client().request("DELETE", f"{base}/object/{BUCKET}", headers=headers, json={"prefixes": [path]})
    except (httpx.HTTPError, HTTPException) as exc:
        log.warning("storage delete failed for %s: %s", path, exc)
