"""Async SQLAlchemy engine and session management."""

from __future__ import annotations

from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings

_engine: AsyncEngine | None = None
_sessions: async_sessionmaker[AsyncSession] | None = None


def _connect_args(url: str) -> dict:
    """Supabase needs TLS. Its transaction pooler (port 6543) also rejects prepared statements."""
    if "supabase.co" not in url and "supabase.com" not in url:
        return {}
    args: dict = {"ssl": "require"}
    if ":6543/" in url:
        args["statement_cache_size"] = 0
    return args


def init_engine(url: str | None = None) -> AsyncEngine:
    global _engine, _sessions
    if _engine is None:
        url = url or get_settings().database_url
        _engine = create_async_engine(
            url, pool_pre_ping=True, pool_size=5, max_overflow=5, connect_args=_connect_args(url)
        )
        _sessions = async_sessionmaker(_engine, expire_on_commit=False)
    return _engine


async def dispose() -> None:
    global _engine, _sessions
    if _engine is not None:
        await _engine.dispose()
    _engine = None
    _sessions = None


def session_factory() -> async_sessionmaker[AsyncSession]:
    if _sessions is None:
        init_engine()
    assert _sessions is not None
    return _sessions


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency: one transaction per request, rolled back on error."""
    async with session_factory()() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
