# ServicePulse

**ServicePulse** is a proactive car dealership service tracker and customer communication platform.

When someone drops their car off at a dealership for maintenance or repairs, they usually have no idea what is happening until someone calls hours later, often with a surprise repair bill. **ServicePulse** solves this by turning internal garage activity into clear, live updates on the customer's phone, while keeping a **human Service Advisor** in control of every price, safety issue, and message.

## Live Deployment

* **Frontend (Vercel):** https://service-pulse-tau.vercel.app/
  * **Dealer / DMS Simulator:** https://service-pulse-tau.vercel.app/sim
  * **Service Advisor Console:** https://service-pulse-tau.vercel.app/advisor
* **Backend API (Railway):** https://blissful-stillness-production-00ab8d48.up.railway.app/healthz

## How the Project Works (The 3 Roles)

Think of ServicePulse like a live order tracker for a car repair shop, built around three screens and roles:

### 1. Dealer Simulator (`/sim`): The Garage and Shop Software (DMS)
In a real dealership, technicians, dispatchers, parts staff, and porters update a Dealer Management System (DMS) as they work on a vehicle. During a demo without a live garage, **`/sim` acts as the shop floor**:
* **Live Shop Floor Board:** Displays all active vehicles parked across the 8 customer-facing bays, color-coded by ETD status (**On track**, **At risk**, **Late**).
* **Create Repair Orders (ROs):** Takes **Customer name**, **unique Vehicle number**, **Email** (required), **Phone** (optional), Advisor, promised pickup hours, and **Booked work** (menu items plus a custom **Other** option), and generates a private tracking link (`/c/<token>`).
* **Customer Details & Email Tracking Link:** Shows full customer, vehicle, booked work, and tracking link actions (**Copy link**, **Open customer view**, and **Email link to customer** via SMTP).
* **Trigger Shop Events:** Walks a car through each real step: assigning a service bay, technician clocking on or off, uploading inspection notes, creating repair estimates, putting a job on parts hold, passing quality check (QC), and staging the washed car up front.
* **Replay a Busy Day:** Launches multiple simulated vehicle visits in the background (`ro_count` + `speed`) to test a busy shop and populate the Advisor queue.

### 2. Service Advisor Console (`/advisor`): The Human Gatekeeper
A **Service Advisor** is the dealership representative who bridges the mechanics and the car owner. In ServicePulse, `/advisor` is their control desk:
* **Prioritized Attention Queue:** Lists active vehicles sorted by urgency (`Held` estimates, `Question` handoffs, `Spec mismatch` warnings, `Frustration` flags, long `Decision wait` times, and `Delay` notices).
* **Customer & Vehicle Summary:** Displays customer name, unique vehicle number, email, phone, current stage, and preferred language right at the top of each RO.
* **Draggable Stage Control & Inline Message Gate:** Shows the vehicle's live Journey Card where advisors can drag the car to advance stages (with confirmation) and review drafted customer messages (`Send`, `Edit`, `Hold`, or `Call instead`) before anything reaches the customer.
* **Inspection Spec Review:** Flags if a technician's severity rating disagrees with manufacturer specs so mistakes are caught before quoting the customer.
* **Floating Customer Q&A Chat:** Surfaces sensitive customer questions (pricing, discounts, warranties, or complaints) in a chat drawer alongside an AI-suggested reply using verified prices.
* **ETD Panel & Estimate Lines:** Shows deterministic ETD risk inputs, allows manually overriding the pickup window, and lets advisors view or add estimate lines.

### 3. Customer Status Tracker (`/c/:token`): What the Car Owner Sees
A mobile-friendly web page opened from a private magic link (no app download or login needed, with instant **EN / ES** language switching):
* **Live 8-Step Progress Timeline:** Maps 12 internal shop stages into 8 clean customer steps (`Check in`, `In bay`, `Inspection`, `Decision`, `Repair`, `QC`, `Ready`, `Done`).
* **Estimated Pickup Window (ETD):** Shows whether the car is **On track**, **Running a little behind**, or **Delayed**. If delayed, the customer can request a new pickup time, shuttle ride, loaner car, or overnight stay.
* **Interactive Repair Quote Cards:** Once released by the advisor, recommended repairs appear with plain explanations, technician measurements vs. factory limits, itemized pricing (parts, labor, tax), same-day `Approve by` deadlines, and **Approve**, **Not today, remind me**, or **Ask my advisor** actions.
* **Live Q&A:** Customers can ask questions directly from the status page and get instant answers from verified order facts or a handoff to their advisor.
* **Razorpay Express Checkout & Visit Wrap-Up:** Once the car is staged at the front, shows the ready card with USD & INR (`₹`) totals and live **Pay with Razorpay** checkout (with server-side HMAC-SHA256 verification), followed by a visit summary (completed work, deferred work, next service due date, and 1 to 5 clarity rating) plus SMS opt-out.

## Key Features and Safety Guardrails

* **Strict Stage Machine and Idempotency:** Rejects invalid or out-of-order shop events (`409 Conflict`) and prevents duplicate processing with idempotency keys.
* **Noisy Event Debouncing:** Technicians clock on and off often for parts runs or breaks. Short flips are hidden behind a 45-second debounce window (`visible_after`) so customers do not see flickering statuses.
* **OEM Spec Verification:** Numeric technician readings (brake pad thickness, tire tread, battery health, brake fluid moisture) are checked against factory wear limits in `backend/specs/oem_specs.json`. Any mismatch or missing reading holds the quote for advisor review.
* **Price Lock (Code and Database Trigger):** AI models never see prices or invent dollar amounts. Every price comes strictly from `estimate_lines` in integer cents, and both Python checks and a PostgreSQL trigger (`enforce_price_lock`) reject any message containing an unverified dollar figure.
* **Unified Message Policy Gate:** Every customer message passes through `app/domain/policy.py`, which enforces SMS opt-out, dealership quiet hours, auto-send settings, and mandatory holds for safety items, high-value estimates, and spec mismatches.
* **Deterministic ETD Risk Scoring:** Calculates projected completion time, pickup window, and same-day approval deadlines from bay capacity, booked hours, out-of-stock parts ETAs, and historical job overrun data without LLM guessing.
* **AI with Offline Fallback:** Uses Google Gemini when `GEMINI_API_KEY` is set, and falls back to deterministic op-code templates (`TemplateLLM`) when running offline without an API key.
* **Transactional Email, Payments & Live Updates:** Sends HTML tracking-link emails over SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`), supports Razorpay INR order creation and signature verification (`payments` table), uses Supabase Realtime broadcasts (`ro:<id>` and `dealership:<id>`) with polling fallback, and supports Twilio SMS delivery (or `SMS_DRY_RUN=true`).

## Tech Stack

| Layer | Technologies Used |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v3, TanStack React Query, React Router v6, `@supabase/supabase-js`, `i18next`, `oxlint` |
| **Backend** | Python 3.12+, FastAPI, Uvicorn, SQLAlchemy 2 (Async) + `asyncpg`, Pydantic v2, HTTPX |
| **AI, Payments & Messaging** | Google GenAI SDK (`google-genai`) with offline `TemplateLLM` fallback, Razorpay Orders + Checkout, SMTP Email (`smtplib`), Twilio Python SDK |
| **Database and Auth** | PostgreSQL 16 (Supabase or local Docker), Row Level Security (RLS), PL/pgSQL triggers, Supabase Auth (JWT via JWKS / HS256), Supabase Realtime |
| **Deployment & Tooling** | Vercel (`frontend/vercel.json`), Railway (`backend/Dockerfile`, `backend/Procfile`), Docker Compose, `pytest`, `pytest-asyncio`, `ruff`, `tsx` |

## Quick Start

### Demo Advisor Login (For Evaluators)

To test the **Service Advisor Console** (`/advisor`) on the live deployment without creating a new account, sign in with the demo advisor credentials:

* **Email:** `hardeeparekh36@gmail.com`
* **Password:** `abc123`

### Option 1: Full Stack (Backend + Frontend + Postgres or Supabase)

1. **Database:** Run `docker compose up -d db` for local Postgres, or apply all migrations in `supabase/migrations/` (`0001_init.sql`, `0002_customer_email_vehicle_number.sql`, `0002_payments.sql`) in your Supabase SQL Editor.
2. **Backend (`backend/`):**
   * Create a Python 3.12 virtual environment and install dependencies (`pip install -e ".[dev]"` or `uv`).
   * Configure `backend/.env` with `DATABASE_URL`, `DEV_AUTH_BYPASS`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PUBLIC_BASE_URL`, `CORS_ORIGINS`, `SIM_KEY` (when `APP_ENV != dev`), and optional `GEMINI_API_KEY`, `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET`, `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASSWORD`/`EMAIL_FROM`.
   * Seed demo data with `python -m scripts.seed` and start the API with `uvicorn app.main:app --reload --port 8000`.
3. **Frontend (`frontend/`):**
   * Run `npm install`, configure `frontend/.env` (`VITE_API_BASE`, `VITE_MOCK_API=false`, `VITE_SIM_KEY`, and Supabase keys), and start with `npm run dev`.

### Option 2: Frontend-Only Mock Mode (No Backend Required)

Set `VITE_MOCK_API=true` in `frontend/.env` and run `npm run dev` to explore the app using the in-browser mock engine and pre-seeded demo links (`/c/demo-flow`, `/c/demo-delay`, `/c/demo-held`).
