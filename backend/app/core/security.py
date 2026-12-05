"""Magic-link tokens for customers and Supabase JWT verification for advisors."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import jwt
from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.models import Advisor, RepairOrder

# ---------------------------------------------------------------------------
# Customer magic link
# ---------------------------------------------------------------------------


def new_customer_token() -> tuple[str, str]:
    """Return (raw_token, sha256_hex). Only the hash is stored."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_token(raw)


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def token_expiry(settings: Settings) -> datetime:
    return datetime.now(UTC) + timedelta(days=settings.customer_token_ttl_days)


async def resolve_customer_token(token: str, session: AsyncSession) -> RepairOrder:
    ro = await session.scalar(select(RepairOrder).where(RepairOrder.access_token_hash == hash_token(token)))
    if ro is None or ro.token_expires_at < datetime.now(UTC):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown or expired link")
    return ro


async def customer_ro(token: str, session: AsyncSession = Depends(get_session)) -> RepairOrder:
    return await resolve_customer_token(token, session)


# ---------------------------------------------------------------------------
# Advisor auth (Supabase)
# ---------------------------------------------------------------------------

_jwks_cache: dict[str, jwt.PyJWKSet] = {}


async def _jwks(settings: Settings, client: httpx.AsyncClient, *, refresh: bool = False) -> jwt.PyJWKSet:
    base = (settings.supabase_url or "").rstrip("/")
    url = f"{base}/auth/v1/.well-known/jwks.json"
    if refresh or url not in _jwks_cache:
        resp = await client.get(url, timeout=5)
        resp.raise_for_status()
        _jwks_cache[url] = jwt.PyJWKSet.from_dict(resp.json())
    return _jwks_cache[url]


async def _verify_supabase_jwt(token: str, settings: Settings, client: httpx.AsyncClient) -> str:
    """Return the `sub` claim or raise 401."""
    try:
        if settings.supabase_jwt_secret:
            claims = jwt.decode(token, settings.supabase_jwt_secret, algorithms=["HS256"], audience="authenticated")
        else:
            if not settings.supabase_url:
                raise HTTPException(status.HTTP_401_UNAUTHORIZED, "advisor auth is not configured")
            header = jwt.get_unverified_header(token)
            kid = header.get("kid")
            if not kid:
                raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token: missing key id")
            jwks = await _jwks(settings, client)
            try:
                key = jwks[kid]
            except KeyError:
                jwks = await _jwks(settings, client, refresh=True)
                try:
                    key = jwks[kid]
                except KeyError as exc:
                    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token: unknown key id") from exc
            claims = jwt.decode(token, key.key, algorithms=["ES256", "RS256"], audience="authenticated")
    except httpx.HTTPError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "auth provider unreachable") from exc
    except jwt.PyJWTError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, f"invalid token: {exc}") from exc
    sub = claims.get("sub")
    if not sub:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token: missing subject")
    return str(sub)


async def current_advisor(
    request: Request,
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> Advisor:
    if settings.dev_auth_bypass:
        stmt = select(Advisor)
        if settings.dev_advisor_id:
            stmt = stmt.where(Advisor.id == uuid.UUID(settings.dev_advisor_id))
        advisor = await session.scalar(stmt.order_by(Advisor.created_at).limit(1))
        if advisor is None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "no advisor seeded; run scripts/seed.py")
        return advisor

    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "missing bearer token")
    sub = await _verify_supabase_jwt(authorization.split(" ", 1)[1], settings, request.app.state.http)
    try:
        advisor_id = uuid.UUID(sub)
    except ValueError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token: invalid subject") from exc
    advisor = await session.get(Advisor, advisor_id)
    if advisor is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "signed-in user is not an advisor")
    return advisor


# ---------------------------------------------------------------------------
# Simulator / DMS key
# ---------------------------------------------------------------------------


async def require_sim_key(
    x_sim_key: str | None = Header(default=None), settings: Settings = Depends(get_settings)
) -> None:
    if settings.app_env == "dev":
        return
    if not settings.sim_key or x_sim_key != settings.sim_key:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid simulator key")
