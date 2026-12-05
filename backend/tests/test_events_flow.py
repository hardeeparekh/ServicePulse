"""End-to-end visit through the HTTP API against real Postgres (Docker)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest


async def event(c, ro_id, etype, source, payload=None, key=None):
    return await c.post(
        "/events",
        json={
            "ro_id": ro_id,
            "event_type": etype,
            "source": source,
            "idempotency_key": key or str(uuid.uuid4()),
            "payload": payload or {},
        },
    )


async def open_ro(c, customer_index=1):
    cat = (await c.get("/sim/catalog")).json()
    cust, adv = cat["customers"][customer_index], cat["advisors"][0]
    r = await c.post(
        "/sim/ro",
        json={
            "dealership_id": cust["dealership_id"],
            "customer_id": cust["id"],
            "vehicle_id": cust["vehicles"][0]["id"],
            "advisor_id": adv["id"],
            "promise_in_hours": 5,
            "booked_op_codes": ["LOF", "MPI"],
        },
    )
    assert r.status_code == 200, r.text
    body = r.json()
    return body["ro_id"], body["customer_link"].rsplit("/", 1)[1]


async def to_quote(c, ro_id, note):
    for etype, src in (("bay_assigned", "dispatcher"), ("tech_clock_on", "technician")):
        assert (await event(c, ro_id, etype, src)).status_code == 200
    assert (await event(c, ro_id, "mpi_uploaded", "technician", {"findings": [note]})).status_code == 200
    r = await event(c, ro_id, "estimate_created", "advisor", {"lines": [{"op_code": note["op_code"], "menu": True}]})
    assert r.status_code == 200, r.text


WORN_PADS = {"op_code": "BRK-PAD-FRT", "tech_severity": "red", "transcript": "Front pads at 3 millimeters, replace."}
HEALTHY_PADS_MARKED_RED = {"op_code": "BRK-PAD-FRT", "tech_severity": "red", "transcript": "Pads at 6 mm, marking red."}


async def test_check_in_shows_first_step(client):
    _, token = await open_ro(client)
    view = (await client.get(f"/c/{token}")).json()
    assert view["customer_step"] == "check_in"
    assert view["timeline"][0]["reached_at"] is not None


async def test_clock_flicker_does_not_reach_customer(client):
    ro_id, token = await open_ro(client)
    await event(client, ro_id, "bay_assigned", "dispatcher")
    await event(client, ro_id, "tech_clock_on", "technician")
    await event(client, ro_id, "tech_clock_off", "technician")
    view = (await client.get(f"/c/{token}")).json()
    in_bay = next(s for s in view["timeline"] if s["step"] == "in_bay")
    assert in_bay["reached_at"] is None  # still inside the debounce window


async def test_estimate_is_queued_until_advisor_sends(client):
    ro_id, token = await open_ro(client)
    await to_quote(client, ro_id, WORN_PADS)

    view = (await client.get(f"/c/{token}")).json()
    assert not [ln for ln in view["lines"] if ln["is_asr"]]

    detail = (await client.get(f"/advisor/ros/{ro_id}")).json()
    msg = next(m for m in detail["messages"] if m["kind"] == "estimate")
    assert msg["status"] == "draft"
    assert "$357.79" in msg["draft_en"]

    sent = await client.post(f"/advisor/messages/{msg['id']}/send", json={})
    assert sent.status_code == 200 and sent.json()["status"] == "sent"

    view = (await client.get(f"/c/{token}")).json()
    line = next(ln for ln in view["lines"] if ln["is_asr"])
    assert line["total_cents"] == 35779
    assert "3 mm" in line["explanation"]
    assert view["stage"] == "awaiting_decision"


async def test_advisor_edit_cannot_change_price(client):
    ro_id, _ = await open_ro(client)
    await to_quote(client, ro_id, WORN_PADS)
    detail = (await client.get(f"/advisor/ros/{ro_id}")).json()
    msg = next(m for m in detail["messages"] if m["kind"] == "estimate")
    r = await client.post(f"/advisor/messages/{msg['id']}/send", json={"text": "Pads are only $199.00 today."})
    assert r.status_code == 422
    assert "price" in r.json()["detail"].lower() or "estimate" in r.json()["detail"].lower()


async def test_spec_mismatch_holds_the_card(client):
    ro_id, _ = await open_ro(client)
    await to_quote(client, ro_id, HEALTHY_PADS_MARKED_RED)
    detail = (await client.get(f"/advisor/ros/{ro_id}")).json()
    assert detail["findings"][0]["spec_check"] == "mismatch"
    msg = next(m for m in detail["messages"] if m["kind"] == "estimate")
    assert msg["status"] == "held"
    queue = (await client.get("/advisor/queue")).json()
    item = next(i for i in queue if i["ro_id"] == ro_id)
    assert "held" in item["attention"] and "spec_mismatch" in item["attention"]


async def test_late_part_flips_etd_and_drafts_delay(client):
    ro_id, token = await open_ro(client)
    await to_quote(client, ro_id, WORN_PADS)
    detail = (await client.get(f"/advisor/ros/{ro_id}")).json()
    msg = next(m for m in detail["messages"] if m["kind"] == "estimate")
    await client.post(f"/advisor/messages/{msg['id']}/send", json={})
    view = (await client.get(f"/c/{token}")).json()
    line = next(ln for ln in view["lines"] if ln["is_asr"])
    assert (
        await client.post(f"/c/{token}/lines/{line['id']}/decision", json={"decision": "approved"})
    ).status_code == 200

    eta = (datetime.now(UTC) + timedelta(hours=10)).isoformat()
    r = await event(client, ro_id, "parts_hold", "parts", {"op_code": "BRK-PAD-FRT", "eta": eta})
    assert r.json()["etd"]["status"] in ("late", "at_risk")
    detail = (await client.get(f"/advisor/ros/{ro_id}")).json()
    assert any(m["kind"] == "delay" and m["status"] == "draft" for m in detail["messages"])


async def test_deferred_work_is_saved(client):
    ro_id, token = await open_ro(client)
    await to_quote(client, ro_id, WORN_PADS)
    detail = (await client.get(f"/advisor/ros/{ro_id}")).json()
    msg = next(m for m in detail["messages"] if m["kind"] == "estimate")
    await client.post(f"/advisor/messages/{msg['id']}/send", json={})
    line = next(ln for ln in (await client.get(f"/c/{token}")).json()["lines"] if ln["is_asr"])
    r = await client.post(f"/c/{token}/lines/{line['id']}/decision", json={"decision": "deferred"})
    assert r.json()["lines"][-1]["status"] == "deferred" or any(ln["status"] == "deferred" for ln in r.json()["lines"])


async def test_price_question_is_handed_off(client):
    _, token = await open_ro(client)
    r = (await client.post(f"/c/{token}/questions", json={"question": "How much is the oil change?"})).json()
    assert r["handoff"] is True
    r = (await client.post(f"/c/{token}/questions", json={"question": "When will it be ready?"})).json()
    assert r["handoff"] is False


async def test_ready_means_staged(client):
    ro_id, token = await open_ro(client)
    for etype, src in (
        ("bay_assigned", "dispatcher"),
        ("tech_clock_on", "technician"),
        ("repair_started", "technician"),
        ("qc_passed", "technician"),
    ):
        assert (await event(client, ro_id, etype, src)).status_code == 200, etype
    assert (await client.get(f"/c/{token}")).json()["is_ready"] is False
    await event(client, ro_id, "vehicle_staged", "porter")
    view = (await client.get(f"/c/{token}")).json()
    assert view["is_ready"] is True and view["pay_url"]
    detail = (await client.get(f"/advisor/ros/{ro_id}")).json()
    assert any(m["kind"] == "ready" for m in detail["messages"])


async def test_idempotent_replay_and_out_of_order(client):
    ro_id, _ = await open_ro(client)
    first = await event(client, ro_id, "bay_assigned", "dispatcher", key="same-key")
    again = await event(client, ro_id, "bay_assigned", "dispatcher", key="same-key")
    assert first.json()["duplicate"] is False and again.json()["duplicate"] is True
    bad = await event(client, ro_id, "qc_passed", "technician")
    assert bad.status_code == 409


@pytest.mark.parametrize("bad_link", ["not-a-token", "x" * 43])
async def test_unknown_link_is_404(client, bad_link):
    assert (await client.get(f"/c/{bad_link}")).status_code == 404
