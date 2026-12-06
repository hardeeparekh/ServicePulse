"""ServicePulse API entrypoint."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import advisor, customer, events, health, sim
from app.core import db
from app.core.config import get_settings
from app.intel.llm import build_llm
from app.intel.transcribe import Transcriber


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    db.init_engine()
    app.state.http = httpx.AsyncClient()
    app.state.llm = build_llm(settings.gemini_api_key, settings.gemini_model)
    app.state.transcriber = Transcriber(settings.gemini_api_key)
    logging.getLogger(__name__).info(
        "ServicePulse up: llm=%s supabase=%s sms_dry_run=%s",
        app.state.llm.name,
        settings.supabase_configured,
        settings.sms_dry_run,
    )
    yield
    await app.state.http.aclose()
    await db.dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="ServicePulse API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(health.router)
    for r in (customer.router, advisor.router, events.router, sim.router):
        app.include_router(r, prefix="/api/v1")
    return app


app = create_app()
