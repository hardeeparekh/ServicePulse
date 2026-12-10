"""Send transactional email via HTTPS webhook (e.g. Google Apps Script) or SMTP."""

from __future__ import annotations

import asyncio
import logging
import smtplib
import ssl
from email.message import EmailMessage
from html import escape

import httpx

from app.core.config import get_settings

log = logging.getLogger(__name__)


class EmailNotConfigured(RuntimeError):
    pass


def tracking_link_message(
    *, to: str, first_name: str, dealership: str, vehicle: str, ro_number: str, link: str
) -> EmailMessage:
    s = get_settings()
    msg = EmailMessage()
    msg["Subject"] = f"Track your {vehicle} service live ({ro_number})"
    msg["From"] = f"{dealership} via ServicePulse <{s.email_from or s.smtp_user or 'noreply@servicepulse.app'}>"
    msg["To"] = to
    msg.set_content(
        f"Hi {first_name},\n\n"
        f"Your {vehicle} is checked in at {dealership} ({ro_number}).\n"
        f"Follow every step of the service live here:\n{link}\n\n"
        "You can also ask your advisor questions from that page.\n\n"
        f"Thanks,\n{dealership}"
    )
    h = {
        k: escape(v)
        for k, v in dict(first_name=first_name, dealership=dealership, vehicle=vehicle, ro=ro_number, link=link).items()
    }
    msg.add_alternative(
        f"""<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0f1f3a">
  <h2 style="color:#009b8e;margin-bottom:4px">Service<span style="color:#0f1f3a">Pulse</span></h2>
  <p>Hi {h["first_name"]},</p>
  <p>Your <b>{h["vehicle"]}</b> is checked in at <b>{h["dealership"]}</b> ({h["ro"]}).
     Follow every step of the service live:</p>
  <p style="text-align:center;margin:28px 0">
    <a href="{h["link"]}" style="background:#009b8e;color:#fff;padding:12px 26px;border-radius:999px;text-decoration:none;font-weight:bold">Track my car</a>
  </p>
  <p style="font-size:12px;color:#636b78">Or open this link: <a href="{h["link"]}">{h["link"]}</a></p>
  <p>Thanks,<br>{h["dealership"]}</p>
</div>""",
        subtype="html",
    )
    return msg


def _send_sync(msg: EmailMessage) -> None:
    s = get_settings()
    ctx = ssl.create_default_context()
    if s.smtp_port == 465:
        with smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, context=ctx, timeout=20) as smtp:
            smtp.login(s.smtp_user, s.smtp_password)
            smtp.send_message(msg)
    else:
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20) as smtp:
            smtp.starttls(context=ctx)
            smtp.login(s.smtp_user, s.smtp_password)
            smtp.send_message(msg)


def _extract_bodies(msg: EmailMessage) -> tuple[str, str]:
    plain_part = msg.get_body(preferencelist=("plain",))
    html_part = msg.get_body(preferencelist=("html",))
    text_body = str(plain_part.get_content()) if plain_part is not None else ""
    html_body = str(html_part.get_content()) if html_part is not None else ""
    return text_body, html_body


async def _send_via_webhook(url: str, msg: EmailMessage) -> None:
    text_body, html_body = _extract_bodies(msg)
    payload = {
        "to": msg["To"],
        "subject": msg["Subject"],
        "text": text_body,
        "html": html_body,
    }
    async with httpx.AsyncClient(follow_redirects=True, timeout=20.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
        try:
            data = resp.json()
        except ValueError as e:
            raise RuntimeError("Email webhook did not return JSON (check Apps Script access is set to Anyone)") from e
        if not isinstance(data, dict) or not data.get("ok"):
            raise RuntimeError(f"Email webhook rejected request: {data}")


async def send(msg: EmailMessage) -> None:
    s = get_settings()
    if not s.email_configured:
        raise EmailNotConfigured(
            "Email is not set up: add EMAIL_WEBHOOK_URL or SMTP_HOST, SMTP_USER and SMTP_PASSWORD to the backend .env"
        )
    if s.email_webhook_url:
        await _send_via_webhook(s.email_webhook_url, msg)
    else:
        await asyncio.to_thread(_send_sync, msg)
    log.info("email sent to %s: %s", msg["To"], msg["Subject"])
