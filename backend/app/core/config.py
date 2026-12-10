"""Runtime settings. All values come from the environment (or backend/.env).

Nothing here is secret in code. See backend/.env.example for the list.
"""

from __future__ import annotations

import json
from functools import lru_cache
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: str = Field(default="dev", description="dev | demo | prod")
    log_level: str = "INFO"

    # Supabase Postgres. Use the *pooler* URL (port 6543) from the Supabase
    # dashboard for serverless hosts; the direct URL (5432) is fine locally.
    database_url: str = Field(
        default="postgresql+asyncpg://postgres:postgres@localhost:5432/servicepulse",
        description="SQLAlchemy async URL",
    )

    # Supabase project (Auth + Realtime broadcast). Optional in dev.
    supabase_url: str | None = None
    supabase_service_role_key: str | None = None
    supabase_jwt_secret: str | None = Field(default=None, description="Legacy HS256 secret; leave empty to use JWKS")

    # Shared secret for /events and /sim outside dev (sent as X-Sim-Key).
    sim_key: str | None = None

    # Dev convenience: skip advisor auth and act as this advisor id.
    dev_auth_bypass: bool = False
    dev_advisor_id: str | None = None

    # LLM
    gemini_api_key: str | None = None
    gemini_model: str | None = None  # defaults to app.intel.llm.MODEL_NAME

    # SMS
    twilio_account_sid: str | None = None
    twilio_auth_token: str | None = None
    twilio_from_number: str | None = None
    sms_dry_run: bool = Field(default=True, description="Log SMS instead of sending")

    # Razorpay (Test / Live mode)
    razorpay_key_id: str | None = None
    razorpay_key_secret: str | None = None
    usd_to_inr_rate: int = Field(default=85, ge=1, description="Conversion from USD cents to INR paise")

    # Email (SMTP, e.g. Gmail with an app password, or HTTPS webhook). Used to send the tracking link.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    email_from: str | None = Field(default=None, description="From address; defaults to smtp_user")
    email_webhook_url: str | None = Field(
        default=None, description="Optional HTTPS webhook (e.g. Google Apps Script) to send email without SMTP"
    )

    # Links
    public_base_url: str = Field(default="http://localhost:5173", description="Frontend origin for magic links")
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=lambda: ["http://localhost:5173"])

    customer_token_ttl_days: int = 10
    debounce_seconds: int = 45

    @field_validator("public_base_url", mode="after")
    @classmethod
    def _strip_public_base_slash(cls, v: str) -> str:
        return v.strip().rstrip("/")

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_cors_origins(cls, v: object) -> list[str]:
        if isinstance(v, list):
            items = [str(x) for x in v]
        elif isinstance(v, str):
            raw = v.strip()
            if not raw:
                return []
            if raw.startswith("["):
                parsed = json.loads(raw)
                items = [str(x) for x in parsed] if isinstance(parsed, list) else [raw]
            else:
                items = raw.split(",")
        else:
            return []
        return [item.strip().rstrip("/") for item in items if item.strip()]

    @field_validator("email_webhook_url", mode="after")
    @classmethod
    def _normalize_email_webhook_url(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @property
    def email_configured(self) -> bool:
        return bool(self.email_webhook_url or (self.smtp_host and self.smtp_user and self.smtp_password))

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_service_role_key)

    @property
    def razorpay_configured(self) -> bool:
        return bool(self.razorpay_key_id and self.razorpay_key_secret)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
