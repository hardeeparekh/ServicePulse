"""Unit tests for deployment-friendly Settings parsing."""

from __future__ import annotations

from app.core.config import Settings


def test_cors_origins_accepts_json_or_comma_separated() -> None:
    s1 = Settings(_env_file=None, cors_origins='["https://app.vercel.app/", "http://localhost:5173"]')
    assert s1.cors_origins == ["https://app.vercel.app", "http://localhost:5173"]

    s2 = Settings(_env_file=None, cors_origins="https://app.vercel.app/, https://preview.vercel.app")
    assert s2.cors_origins == ["https://app.vercel.app", "https://preview.vercel.app"]


def test_public_base_url_strips_trailing_slash() -> None:
    s = Settings(_env_file=None, public_base_url="https://app.vercel.app/")
    assert s.public_base_url == "https://app.vercel.app"


def test_email_webhook_config_enables_email() -> None:
    s_empty = Settings(_env_file=None, email_webhook_url="   ")
    assert s_empty.email_webhook_url is None
    assert not s_empty.email_configured

    s_hook = Settings(_env_file=None, email_webhook_url=" https://script.google.com/macros/s/test/exec ")
    assert s_hook.email_webhook_url == "https://script.google.com/macros/s/test/exec"
    assert s_hook.email_configured
