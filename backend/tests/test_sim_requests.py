"""Unit tests for SimCreateRo request validation and name splitting."""

from __future__ import annotations

import uuid

import pytest
from pydantic import ValidationError

from app.api.routes.sim import _split_name
from app.schemas.requests import SimCreateRo


def test_sim_create_ro_accepts_new_customer_fields() -> None:
    req = SimCreateRo(
        dealership_id=uuid.uuid4(),
        customer_name="  Alex Patel ",
        email=" alex@example.com ",
        phone_e164=" ",
        vehicle_number=" gj01ab1234 ",
        booked_op_codes=["LOF"],
        other_booked_work=" AC cooling check ",
    )
    assert req.customer_name == "Alex Patel"
    assert req.email == "alex@example.com"
    assert req.phone_e164 is None
    assert req.vehicle_number == "gj01ab1234"
    assert req.other_booked_work == "AC cooling check"


def test_sim_create_ro_requires_valid_email_and_vehicle_number() -> None:
    with pytest.raises(ValidationError):
        SimCreateRo(
            dealership_id=uuid.uuid4(),
            customer_name="Alex Patel",
            email="not-an-email",
            vehicle_number="GJ01AB1234",
        )
    with pytest.raises(ValidationError):
        SimCreateRo(
            dealership_id=uuid.uuid4(),
            customer_name="Alex Patel",
            email="alex@example.com",
            vehicle_number="   ",
        )


def test_sim_create_ro_still_accepts_legacy_ids() -> None:
    req = SimCreateRo(
        dealership_id=uuid.uuid4(),
        customer_id=uuid.uuid4(),
        vehicle_id=uuid.uuid4(),
    )
    assert req.customer_id is not None and req.vehicle_id is not None


def test_split_name() -> None:
    assert _split_name("Alex") == ("Alex", None)
    assert _split_name("Alex Patel Kumar") == ("Alex", "Patel Kumar")
