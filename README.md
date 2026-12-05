# ServicePulse

**ServicePulse** is a proactive car dealership service tracker and customer communication platform.

When someone drops their car off at a dealership for maintenance or repairs, they usually have no idea what is happening until someone calls hours later, often with a surprise repair bill. **ServicePulse** solves this by turning internal garage activity into clear, live updates on the customer's phone, while keeping a **human Service Advisor** in control of every price, safety issue, and message.

## How the Project Works (The 3 Roles)

Think of ServicePulse like a live order tracker for a car repair shop, built around three screens and roles:

### 1. Dealer Simulator (`/sim`): The Garage and Shop Software (DMS)
In a real dealership, technicians, dispatchers, parts staff, and valets update a Dealer Management System (DMS) as they work on a vehicle. During a demo without a live garage, **`/sim` acts as the shop floor**:
* **Create Repair Orders (ROs):** Simulates a customer dropping off a car and generates their private tracking link (`/c/<token>`).
* **Trigger Shop Events:** Walks a car through each real step: assigning a service bay, technician clocking on or off, uploading inspection notes, creating repair estimates, putting a job on parts hold, passing quality check (QC), and staging the washed car up front.
* **Replay a Day:** Launches multiple simulated vehicle visits in the background to test a busy shop.
* **SMS Outbox:** Shows every text message that would be sent to customers while SMS dry run mode is enabled.

### 2. Service Advisor Console (`/advisor`): The Human Gatekeeper
A **Service Advisor** is the dealership representative who bridges the mechanics and the car owner. In ServicePulse, `/advisor` is their control desk:
* **Prioritized Attention Queue:** Lists active vehicles sorted by urgency (`Held` estimates, `Open questions`, `Spec mismatch` warnings, `Frustration` flags, long `Decision wait` times, and `Delay` notices).
* **Message Approval Gate:** ServicePulse drafts customer SMS updates automatically, but holds them as `Draft` or `Held` by default so an advisor can **Send**, **Edit**, **Hold**, or choose **Call instead** before anything reaches the customer.
* **Inspection Spec Review:** Flags if a technician's severity rating disagrees with manufacturer specs so mistakes are caught before quoting the customer.
* **Question Handoffs:** Surfaces sensitive customer questions (pricing, discounts, warranties, or complaints) alongside a suggested reply using verified prices.
* **ETD Override and Audit Trail:** Allows manually adjusting the pickup window and viewing the full audit log and raw event history.

### 3. Customer Status Tracker (`/c/:token`): What the Car Owner Sees
A mobile friendly web page opened from a private magic link (no app download or login needed):
* **Live Progress Timeline:** Maps 12 internal shop stages into 8 clean customer steps (`Check in`, `In bay`, `Inspection`, `Decision`, `Repair`, `QC`, `Ready`, `Done`).
* **Estimated Pickup Window (ETD):** Shows whether the car is **On track**, **At risk**, or **Late**. If delayed, the customer can request a new pickup slot, shuttle, loaner, or overnight stay.
* **Interactive Repair Quote Cards:** Once released by the advisor, recommended repairs appear with plain explanations, technician measurements vs. factory limits, itemized pricing (parts, labor, tax), and **Approve**, **Defer**, or **Ask advisor** actions.
* **Live Q&A:** Customers can ask questions directly from the status page and get instant answers from verified order facts or a handoff to their advisor.
* **Express Wrap Up:** Once the car is staged at the front, shows a ready notice, payment link, completed and deferred work summary, next service due date, and a 1 to 5 clarity rating.

## Key Features and Safety Guardrails

* **Strict Stage Machine and Idempotency:** Rejects invalid or out of order shop events (`409 Conflict`) and prevents duplicate processing with idempotency keys.
* **Noisy Event Debouncing:** Technicians clock on and off often for parts runs or breaks. Short flips are hidden behind a debounce window (`visible_after`) so customers do not see flickering statuses.
* **OEM Spec Verification:** Numeric technician readings (brake pad thickness, tire tread, battery health, brake fluid moisture) are checked against factory wear limits in `backend/specs/oem_specs.json`. Any mismatch or missing reading holds the quote for advisor review.
* **Price Lock (Code and Database Trigger):** AI models never see prices or invent dollar amounts. Every price comes strictly from `estimate_lines` in integer cents, and both Python checks and a PostgreSQL trigger (`enforce_price_lock`) reject any message containing an unverified dollar figure.
* **Unified Message Policy Gate:** Every customer message passes through `app/domain/policy.py`, which enforces SMS opt out, dealership quiet hours, auto send settings, and mandatory holds for safety items, high value estimates, and spec mismatches.
* **Deterministic ETD Risk Scoring:** Calculates projected completion time, pickup window, and same day approval deadlines from bay capacity, booked hours, out of stock parts ETAs, and historical job overrun data without LLM guessing.
* **AI with Offline Fallback:** Uses Google Gemini (`gemini-2.5-flash`) when `GEMINI_API_KEY` is set, and falls back to deterministic op code templates (`TemplateLLM`) when running offline without an API key.
* **Live Updates and SMS Delivery:** Uses Supabase Realtime broadcasts (`ro:<id>` and `dealership:<id>`) with a 5 second polling fallback in dev mode, plus Twilio SMS delivery (or `SMS_DRY_RUN=true` outbox logging).

## Tech Stack

| Layer | Technologies Used |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v3, TanStack React Query, React Router v6, `@supabase/supabase-js`, `oxlint` |
| **Backend** | Python 3.12+, FastAPI, Uvicorn, SQLAlchemy 2 (Async) + `asyncpg`, Pydantic v2, HTTPX |
| **AI and Messaging** | Google GenAI SDK (`google-genai`, Gemini 2.5 Flash) with offline `TemplateLLM` fallback, Twilio Python SDK |
| **Database and Auth** | PostgreSQL 16 (Supabase or local Docker), Row Level Security (RLS), PL/pgSQL triggers, Supabase Auth (JWT via JWKS / HS256), Supabase Realtime |
| **Testing and Tooling** | `pytest`, `pytest-asyncio`, `ruff`, `mypy`, `tsx`, Docker Compose |

## Quick Start

### Option 1: Full Stack (Backend + Frontend + Postgres or Supabase)

1. **Database:** Run `docker compose up -d db` for local Postgres, or apply `supabase/migrations/0001_init.sql` in your Supabase SQL Editor.
2. **Backend (`backend/`):**
   * Create a Python 3.12 virtual environment and install dependencies (`pip install -e ".[dev]"` or `uv`).
   * Configure `backend/.env` with `DATABASE_URL`, `DEV_AUTH_BYPASS`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PUBLIC_BASE_URL`, and `CORS_ORIGINS`.
   * Seed demo data with `python -m scripts.seed` and start the API with `uvicorn app.main:app --reload --port 8000`.
3. **Frontend (`frontend/`):**
   * Run `npm install`, configure `frontend/.env` (`VITE_API_BASE`, `VITE_MOCK_API=false`, and optional Supabase keys), and start with `npm run dev`.

### Option 2: Frontend Only Mock Mode (No Backend Required)

Set `VITE_MOCK_API=true` in `frontend/.env` and run `npm run dev` to explore the app using the in browser mock engine and pre seeded demo links (`/c/demo-flow`, `/c/demo-delay`, `/c/demo-held`).
