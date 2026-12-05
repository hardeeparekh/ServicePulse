# ServicePulse frontend

React + TypeScript + Vite + Tailwind CSS v3. Routes:

- `/c/:token` customer status page (mobile first)
- `/advisor` advisor console (two panes)
- `/sim` dealer simulator

## Run

```
npm install
cp .env.example .env
npm run dev        # http://localhost:5173
npm run build      # tsc + vite build
npm run lint
```

## Mock mode (no backend)

Set `VITE_MOCK_API=true` in `.env` (or run `VITE_MOCK_API=true npm run dev`). The client then serves in-memory fixtures with the same shapes as `docs/api-contract.md`. State resets on reload.

Seeded repair orders and their customer links:

- `/c/demo-flow` starts at check-in. Open `/sim`, select the RO and fire events in order to walk it through every stage.
- `/c/demo-delay` is in a parts hold with an active delay, a decision waiting and an open question (Spanish customer).
- `/c/demo-held` has a held estimate and a technician severity that disagrees with the factory spec.

## Backend and Supabase

- `VITE_API_BASE` points at the API (default `http://localhost:8000/api/v1`).
- `VITE_SIM_KEY` is sent as `X-Sim-Key` on `/sim` and `/events` calls when set.
- With `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` set, advisors sign in with Supabase email and password (the access token is sent as a bearer token), and pages subscribe to Realtime broadcasts (`ro:<id>` event `ro.updated`, `dealership:<id>` event `queue.updated`).
- Without them, the advisor page runs in dev mode (no token, the backend needs `DEV_AUTH_BYPASS=true`) and pages poll every 5 s.
