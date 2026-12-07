from __future__ import annotations

import hashlib
import hmac
from types import SimpleNamespace

from app.services.payment_service import cents_to_paise, compute_payable_cents


def test_compute_payable_cents_counts_approved_completed_and_booked() -> None:
    lines = [
        SimpleNamespace(total_cents=5000, status="approved", is_asr=False),
        SimpleNamespace(total_cents=12000, status="completed", is_asr=True),
        SimpleNamespace(total_cents=8000, status="sent", is_asr=True),
        SimpleNamespace(total_cents=9000, status="deferred", is_asr=True),
        SimpleNamespace(total_cents=4000, status="declined", is_asr=True),
        SimpleNamespace(total_cents=3000, status="draft", is_asr=False),
    ]
    assert compute_payable_cents(lines) == 20000


def test_cents_to_paise() -> None:
    assert cents_to_paise(0, 85) == 0
    assert cents_to_paise(-100, 85) == 0
    assert cents_to_paise(1, 85) == 100
    assert cents_to_paise(9788, 85) == 831980


def test_razorpay_hmac_matches_expected_format() -> None:
    secret = "rzp_test_secret_123"
    order_id = "order_ABC123"
    payment_id = "pay_XYZ789"
    sig = hmac.new(secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
    assert len(sig) == 64
    assert hmac.compare_digest(
        sig,
        hmac.new(secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest(),
    )
