"""Unit tests for transactional email delivery (HTTPS webhook and SMTP gating)."""

from __future__ import annotations

import httpx
import pytest

from app.core.config import Settings
from app.services import email_service


def _sample_msg():
    return email_service.tracking_link_message(
        to="alex@example.com",
        first_name="Alex",
        dealership="Test Motors",
        vehicle="GJ01AB1234",
        ro_number="RO-1001",
        link="https://servicepulse.example/c/tok",
    )


async def test_send_uses_webhook_and_posts_bodies(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["body"] = request.content
        return httpx.Response(200, json={"ok": True})

    transport = httpx.MockTransport(handler)
    orig_client = httpx.AsyncClient

    def make_client(**kwargs):
        return orig_client(transport=transport, **kwargs)

    monkeypatch.setattr(email_service.httpx, "AsyncClient", make_client)
    monkeypatch.setattr(
        email_service,
        "get_settings",
        lambda: Settings(_env_file=None, email_webhook_url="https://script.google.com/macros/s/abc/exec"),
    )

    msg = _sample_msg()
    await email_service.send(msg)
    assert captured["url"] == "https://script.google.com/macros/s/abc/exec"
    text, html = email_service._extract_bodies(msg)
    assert "RO-1001" in text
    assert "Track my car" in html


async def test_webhook_rejects_non_json_or_not_ok(monkeypatch: pytest.MonkeyPatch) -> None:
    def html_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="<html>Sign in</html>")

    transport = httpx.MockTransport(html_handler)
    orig_client = httpx.AsyncClient
    monkeypatch.setattr(email_service.httpx, "AsyncClient", lambda **kwargs: orig_client(transport=transport, **kwargs))
    monkeypatch.setattr(
        email_service,
        "get_settings",
        lambda: Settings(_env_file=None, email_webhook_url="https://script.google.com/macros/s/abc/exec"),
    )

    with pytest.raises(RuntimeError, match="did not return JSON"):
        await email_service.send(_sample_msg())
