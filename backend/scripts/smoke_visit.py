"""Walk one visit through a running API and print what each role sees.

Usage: python -m scripts.smoke_visit [http://localhost:8000]

Advisor routes need a login unless DEV_AUTH_BYPASS=true. Set ADVISOR_EMAIL and
ADVISOR_PASSWORD (a Supabase Auth user) and the script signs in with them.
"""

from __future__ import annotations

import os
import sys
import uuid
from datetime import UTC, datetime, timedelta

import httpx

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000") + "/api/v1"


def advisor_headers(c: httpx.Client) -> dict:
    """Sign in through Supabase Auth when credentials are given; else rely on DEV_AUTH_BYPASS."""
    email, password = os.environ.get("ADVISOR_EMAIL"), os.environ.get("ADVISOR_PASSWORD")
    if not (email and password):
        return {}
    from app.core.config import get_settings

    s = get_settings()
    anon = os.environ.get("SUPABASE_ANON_KEY") or _frontend_anon_key()
    r = c.post(f"{s.supabase_url}/auth/v1/token?grant_type=password", json={"email": email, "password": password},
               headers={"apikey": anon})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _frontend_anon_key() -> str:
    env = (__import__("pathlib").Path(__file__).resolve().parents[2] / "frontend" / ".env").read_text()
    return next(line.split("=", 1)[1].strip() for line in env.splitlines() if line.startswith("VITE_SUPABASE_ANON_KEY="))


def step(c: httpx.Client, ro_id: str, etype: str, source: str, payload: dict | None = None) -> dict:
    r = c.post(
        f"{BASE}/events",
        json={
            "ro_id": ro_id,
            "event_type": etype,
            "source": source,
            "idempotency_key": str(uuid.uuid4()),
            "payload": payload or {},
        },
    )
    print(f"  {etype:18} -> {r.status_code} {r.json().get('stage', r.text[:80])}")
    r.raise_for_status()
    return r.json()


def main() -> None:
    with httpx.Client(timeout=20) as c:
        auth = advisor_headers(c)
        cat = c.get(f"{BASE}/sim/catalog").json()
        cust = cat["customers"][1]  # Marcus, en
        adv = cat["advisors"][0]
        created = c.post(
            f"{BASE}/sim/ro",
            json={
                "dealership_id": cust["dealership_id"],
                "customer_id": cust["id"],
                "vehicle_id": cust["vehicles"][0]["id"],
                "advisor_id": adv["id"],
                "promise_in_hours": 4,
                "booked_op_codes": ["LOF", "MPI"],
            },
        ).json()
        ro_id, link = created["ro_id"], created["customer_link"]
        token = link.rsplit("/", 1)[1]
        print("RO", created["ro_number"], link)

        step(c, ro_id, "bay_assigned", "dispatcher", {"bay": "3"})
        step(c, ro_id, "tech_clock_on", "technician")
        step(
            c,
            ro_id,
            "mpi_uploaded",
            "technician",
            {
                "findings": [
                    {
                        "op_code": "BRK-PAD-FRT",
                        "tech_severity": "red",
                        "transcript": "Front pads measuring 3 millimeters, recommend replace.",
                    }
                ]
            },
        )
        step(c, ro_id, "estimate_created", "advisor", {"lines": [{"op_code": "BRK-PAD-FRT", "menu": True}]})

        view = c.get(f"{BASE}/c/{token}").json()
        print("customer sees ASR lines before advisor sends:", sum(ln["is_asr"] for ln in view["lines"]))

        ar = c.get(f"{BASE}/advisor/ros/{ro_id}", headers=auth).json()
        est = next(m for m in ar["messages"] if m["kind"] == "estimate")
        print("advisor queue message:", est["status"], "|", est["draft_en"])
        sent = c.post(f"{BASE}/advisor/messages/{est['id']}/send", json={}, headers=auth)
        print("advisor send:", sent.status_code, sent.json().get("status"))

        view = c.get(f"{BASE}/c/{token}").json()
        line = next(ln for ln in view["lines"] if ln["is_asr"] and ln["status"] == "sent")
        print("customer sees:", line["description"], line["total_cents"], "|", line["explanation"])
        d = c.post(f"{BASE}/c/{token}/lines/{line['id']}/decision", json={"decision": "approved"})
        print("approve:", d.status_code)

        q = c.post(f"{BASE}/c/{token}/questions", json={"question": "When will it be ready?"}).json()
        print("answer:", q["handoff"], q["answer"])
        q2 = c.post(f"{BASE}/c/{token}/questions", json={"question": "Can I get a discount?"}).json()
        print("price question handoff:", q2["handoff"])

        late = (datetime.now(UTC) + timedelta(hours=9)).isoformat()
        step(c, ro_id, "parts_hold", "parts", {"op_code": "BRK-PAD-FRT", "eta": late})
        view = c.get(f"{BASE}/c/{token}").json()
        print("etd after parts hold:", view["etd"]["status"], view["etd"]["reasons"][:2])
        step(c, ro_id, "parts_arrived", "parts", {"op_code": "BRK-PAD-FRT"})
        step(c, ro_id, "repair_started", "technician")
        step(c, ro_id, "qc_passed", "technician")
        step(c, ro_id, "vehicle_staged", "porter")
        view = c.get(f"{BASE}/c/{token}").json()
        print("ready:", view["is_ready"], view["pay_url"])

        bad = c.post(
            f"{BASE}/events",
            json={
                "ro_id": ro_id,
                "event_type": "bay_assigned",
                "source": "dispatcher",
                "idempotency_key": "x1",
                "payload": {},
            },
        )
        print("out-of-order event:", bad.status_code, bad.json().get("detail"))
        print("outbox:", len(c.get(f"{BASE}/sim/outbox").json()["messages"]), "texts")


if __name__ == "__main__":
    main()
