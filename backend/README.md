# ServicePulse backend

FastAPI service: receives DMS events, explains inspection findings, scores delay risk, gates every customer message, and serves the customer, advisor and simulator APIs. The API is specified in `../docs/api-contract.md`.

## Layout

```
app/
  domain/    pure logic, no I/O: stage machine, ETD score, OEM spec check, policy gate, debounce
  intel/     LLM calls (Gemini, offline template fallback): explain, Q&A, advisor reply drafts, transcription
  models/    SQLAlchemy models mirroring supabase/migrations/0001_init.sql
  services/  DB-backed use cases: events ingestion, estimates, findings, ETD, messaging, views
  api/       FastAPI routes: /c (customer), /advisor, /events, /sim, /healthz
specs/       OEM limits, op-code templates, menu prices
scripts/     seed.py (demo data), smoke_visit.py (walks one visit over HTTP)
tests/       domain tests + end-to-end tests against Postgres in Docker
```

## Run locally (no Supabase needed)

Requires Docker and Python 3.12 (`uv` recommended).

```bash
# from the repo root: Postgres with the schema applied
docker compose up -d db

cd backend
uv venv -p 3.12 .venv
uv pip install -p .venv/bin/python -e ".[dev]"
cp .env.example .env          # then set DEV_AUTH_BYPASS=true and the local DATABASE_URL below
#   DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/servicepulse

.venv/bin/python -m scripts.seed          # prints DEV_ADVISOR_ID
.venv/bin/uvicorn app.main:app --reload --port 8000
curl localhost:8000/healthz
.venv/bin/python -m scripts.smoke_visit   # optional: walk one visit end to end
```

Without `GEMINI_API_KEY` the explanations come from the op-code templates, so the demo works offline. With `SMS_DRY_RUN=true` texts are logged and listed at `GET /api/v1/sim/outbox`.

## Tests

```bash
.venv/bin/python -m pytest -q   # starts a throwaway Postgres container (sp-test-db, port 55432)
.venv/bin/ruff check .
```

## Point at Supabase

1. Run `supabase/migrations/0001_init.sql` in the Supabase SQL editor (skip `supabase/local/`, that is a local auth stub).
2. Create two advisor users in Authentication, then seed with their ids:
   `ADVISOR_AUTH_IDS=<uuid>,<uuid> .venv/bin/python -m scripts.seed`
3. In `.env` set `DATABASE_URL` (session pooler URL with `postgresql+asyncpg://`), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `DEV_AUTH_BYPASS=false`. Leave `SUPABASE_JWT_SECRET` empty unless the project still uses the legacy HS256 secret; the backend then verifies tokens through the project's JWKS.
4. Optional: `GEMINI_API_KEY` for live explanations and Q&A, Twilio values plus `SMS_DRY_RUN=false` for real texts.

## Design rules worth knowing

- Every customer message goes through `app/domain/policy.evaluate`. Default is advisor approval for everything; a dealership can enable auto-send per kind. Safety items, totals over the threshold and spec mismatches are always held.
- Prices come only from `estimate_lines`. The LLM never sees a price. A dollar amount that differs from the DMS total is rejected in code and again by a database trigger.
- The customer sees an estimate line only after its card is sent. "Ready" means staged at the front, not QC passed.
- Events are idempotent on `(ro_id, idempotency_key)`. An event invalid for the current stage returns 409 and is stored with its error.
