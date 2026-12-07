"""Runtime settings. All values come from the environment (or backend/.env).

Nothing here is secret in code. See backend/.env.example for the list.
"""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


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

    # Shared secret for /events and /sim outside dev (header X-Sim-Key).
    sim_key: str | None = None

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

    # Links
    public_base_url: str = Field(default="http://localhost:5173", description="Frontend origin for magic links")
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5173"])

    # Shared secret for /events and /sim outside dev.
    sim_key: str | None = None

    customer_token_ttl_days: int = 10
    debounce_seconds: int = 45

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_service_role_key)

    @property
    def razorpay_configured(self) -> bool:
        return bool(self.razorpay_key_id and self.razorpay_key_secret)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
