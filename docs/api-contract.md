# ServicePulse API contract (v1)

Base URL: `http://localhost:8000/api/v1`. JSON everywhere. Times are ISO-8601 with offset. Money is integer cents in the API; the frontend formats.

Auth
- Customer routes: path token from the magic link. No header.
- Advisor routes: `Authorization: Bearer <Supabase access token>`. In dev with `DEV_AUTH_BYPASS=true` the header is optional.
- Simulator and events routes: `X-Sim-Key: <SIM_KEY>` header in demo; open in dev.

Realtime
- Backend broadcasts on Supabase Realtime channels after every write:
  - topic `ro:<ro_id>`, event `ro.updated`, payload `{ "ro_id": "...", "reason": "milestone|estimate|message|etd|decision|question|ready" }`
  - topic `dealership:<dealership_id>`, event `queue.updated`, payload `{ "ro_id": "..." }`
- Clients refetch the relevant GET on a broadcast. If Supabase is not configured, clients poll every 5 s.

---

## Shared shapes

```ts
type Stage = 'checked_in'|'dispatched'|'in_bay'|'inspection'|'quote'|'awaiting_decision'|'parts_hold'|'repair'|'qc'|'staged'|'picked_up'|'closed';
type CustomerStep = 'check_in'|'in_bay'|'inspection'|'decision'|'repair'|'qc'|'ready'|'done';
type EtdStatus = 'on_track'|'at_risk'|'late';
type Severity = 'green'|'yellow'|'red'|'safety';
type Urgency = 'now'|'soon'|'monitor';
type LineStatus = 'draft'|'sent'|'approved'|'deferred'|'declined'|'completed';
type MessageKind = 'checked_in'|'in_bay'|'estimate'|'delay'|'ready'|'wrapup'|'answer'|'reminder';
type MessageStatus = 'draft'|'held'|'approved'|'sent'|'failed'|'suppressed';
type Language = 'en'|'es';

interface TimelineStep { step: CustomerStep; reached_at: string | null; current: boolean }

interface EstimateLineView {
  id: string; op_code: string; description: string; severity: Severity; urgency: Urgency | null;
  total_cents: number; parts_cents: number; labor_cents: number; tax_cents: number;
  status: LineStatus; is_asr: boolean; parts_in_stock: boolean; parts_eta: string | null;
  explanation: string | null;        // in the customer's language
  clip_url: string | null;
  reading: number | null; reading_unit: string | null; spec_limit: number | null;
  approve_by_for_same_day: string | null;   // null = cannot finish today or not applicable
}

interface Etd { status: EtdStatus; window_start: string | null; window_end: string | null; reasons: string[] }
```

---

## Customer (`/c/{token}`)

`GET /c/{token}` → `CustomerRoView`
```ts
interface CustomerRoView {
  ro_id: string; ro_number: string;
  vehicle: { year: number | null; make: string; model: string; trim: string | null };
  customer: { first_name: string; language: Language; sms_opt_in: boolean };
  dealership: { name: string; phone: string | null };
  advisor: { display_name: string } | null;
  stage: Stage; customer_step: CustomerStep; is_ready: boolean;
  promise_at: string; etd: Etd;
  timeline: TimelineStep[];
  lines: EstimateLineView[];        // only lines with status in (sent, approved, deferred, declined, completed)
  delay: { active: boolean; message: string | null; options: ('new_slot'|'shuttle'|'loaner'|'overnight')[]; chosen: string | null };
  questions: { id: string; question: string; answer: string | null; handoff: boolean; advisor_reply: string | null; created_at: string }[];
  wrapup: { completed: string[]; deferred: string[]; next_service_due: string | null; rated: boolean } | null;  // non-null when stage ∈ staged|picked_up|closed
  pay_url: string | null;           // mock Tekion Pay handoff when ready
}
```
Side effect: records an `engagement_signals(kind='page_open')`.

`POST /c/{token}/lines/{line_id}/decision` body `{ "decision": "approved"|"deferred"|"ask_advisor", "question"?: string }` → `CustomerRoView`
- `approved` → line.status=approved, decision row, audit, ETD recomputed, broadcast.
- `deferred` → line.status=deferred, deferred_work row (remind_after = +90 days), audit.
- `ask_advisor` → creates customer_questions row with handoff=true and the optional question text.

`POST /c/{token}/questions` body `{ "question": string }` → `{ id, answer, handoff }`
- Runs `intel.qa.answer`. Non-handoff answers are returned at once. Handoffs create an open question for the advisor and return the handoff text.

`POST /c/{token}/pickup` body `{ "choice": 'new_slot'|'shuttle'|'loaner'|'overnight', "slot_at"?: string, "note"?: string }` → `CustomerRoView`

`POST /c/{token}/rating` body `{ "clarity_score": 1-5, "comment"?: string }` → `{ ok: true }`

`POST /c/{token}/language` body `{ "language": Language }` → `{ ok: true }`

`POST /c/{token}/opt-out` → `{ ok: true }` (sets customers.opt_out_at; future messages suppressed)

Errors: `404 { "detail": "unknown or expired link" }`.

---

## Advisor (`/advisor`)

`GET /advisor/me` → `{ advisor_id, display_name, dealership: { id, name, timezone, auto_send_status_updates, auto_send_estimates, advisor_hold_threshold_cents } }`

`GET /advisor/queue` → `QueueItem[]` sorted: held > open_questions > spec_mismatch > frustration > decision_wait > at_risk/late > rest
```ts
interface QueueItem {
  ro_id: string; ro_number: string; customer_first_name: string; vehicle: string;
  stage: Stage; etd: Etd; frustration_flag: boolean;
  pending_messages: number; held_messages: number; open_questions: number; spec_mismatches: number;
  decision_waiting_minutes: number | null;    // since the oldest undecided estimate was sent
  promise_at: string;
  attention: ('held'|'question'|'spec_mismatch'|'frustration'|'decision_wait'|'delay')[];
}
```

`GET /advisor/ros/{ro_id}` → `AdvisorRoView`
```ts
interface AdvisorRoView extends CustomerRoView {
  customer: { first_name: string; last_name: string | null; phone_e164: string; language: Language; sms_opt_in: boolean };
  all_lines: EstimateLineView[];      // every status incl. draft
  findings: { id: string; op_code: string; tech_severity: Severity; reading: number | null; reading_unit: string | null;
              spec_limit: number | null; spec_check: 'pass'|'mismatch'|'no_spec'; transcript: string | null;
              explanation_en: string | null; explanation_es: string | null; estimate_line_id: string | null }[];
  messages: { id: string; kind: MessageKind; status: MessageStatus; draft_en: string; draft_es: string | null;
              final_text: string | null; hold_reason: string | null; estimate_line_id: string | null;
              created_at: string; sent_at: string | null }[];
  open_questions: { id: string; question: string; advisor_draft: string | null; created_at: string }[];
  etd_detail: { status: EtdStatus; projected_done: string | null; approve_by_for_same_day: string | null; reasons: string[]; inputs: Record<string, unknown> };
  audit: { id: number; actor_type: string; actor_id: string | null; action: string; details: Record<string, unknown>; created_at: string }[];
  events: { id: number; event_type: string; source: string; occurred_at: string; payload: Record<string, unknown> }[];
}
```

`POST /advisor/messages/{message_id}/send` body `{ "text"?: string }` → message
- Optional edited text replaces draft (policy gate + price lock re-run). Status → approved → sent (or dry-run sent). Audit `advisor.sent_message`.

`POST /advisor/messages/{message_id}/hold` body `{ "reason"?: string }` → message

`POST /advisor/messages/{message_id}/call-instead` → message (status=suppressed, hold_reason='advisor will call', audit)

`POST /advisor/questions/{question_id}/reply` body `{ "text": string }` → question
- Sets advisor_reply, creates an `answer` customer_message that goes through the gate (always queued), then sent on the same tap in one step: this endpoint performs send. Audit.

`POST /advisor/ros/{ro_id}/etd/override` body `{ "window_start": string, "window_end": string, "note"?: string }` → `Etd`
- Advisor-chosen window wins over the computed one until the next event recomputes; audit records both.

`POST /advisor/ros/{ro_id}/lines` body `{ "op_code": string, "description"?: string, "severity"?: Severity, "parts_cents"?: number, "labor_cents"?: number, "labor_hours"?: number, "parts_in_stock"?: boolean, "parts_eta"?: string, "menu": boolean }` → `EstimateLineView`
- Advisor builds a quote (same as DMS `estimate_created`). `menu=true` pulls price from menu_prices.json. Triggers card drafting.

---

## Events (`/events`) — DMS/simulator entry point

`POST /events` body
```ts
interface DmsEvent {
  ro_id?: string;              // omit only for ro_opened
  event_type: 'ro_opened'|'bay_assigned'|'tech_clock_on'|'tech_clock_off'|'mpi_uploaded'|'estimate_created'|'parts_hold'|'parts_arrived'|'repair_started'|'qc_passed'|'vehicle_staged'|'vehicle_picked_up'|'ro_closed';
  source: 'system'|'advisor'|'technician'|'parts'|'dispatcher'|'porter';
  idempotency_key: string;      // client-generated; replay is a no-op 200
  occurred_at?: string;
  payload: Record<string, unknown>;
}
```
Payloads by type:
- `ro_opened`: `{ dealership_id, customer_id, vehicle_id, advisor_id?, ro_number, promise_at, booked_lines: [{op_code, labor_hours}] }` → creates RO + magic link + `checked_in` message draft.
- `bay_assigned`: `{ bay: string }`
- `tech_clock_on` / `tech_clock_off`: `{ tech_id?: string }`
- `mpi_uploaded`: `{ findings: [{ op_code, tech_severity: Severity, transcript?: string, reading?: number, clip_url?: string, audio_url?: string }] }` → spec check + explanation per finding; stores inspection_findings. No customer message yet.
- `estimate_created`: `{ lines: [{ op_code, menu?: boolean, description?, parts_cents?, labor_cents?, labor_hours?, parts_in_stock?, parts_eta?, severity? }] }` → creates estimate_lines, links findings by op_code, drafts `estimate` message per ASR line through the policy gate, recomputes ETD.
- `parts_hold`: `{ op_code, eta?: string }` → line.parts_in_stock=false, parts_eta; ETD recomputed; if status becomes at_risk/late drafts a `delay` message (queued).
- `parts_arrived`: `{ op_code }`
- `repair_started`: `{}`
- `qc_passed`: `{}`
- `vehicle_staged`: `{}` → drafts `ready` message (status kind) + wrapup data.
- `vehicle_picked_up`: `{}` → drafts `wrapup` message.
- `ro_closed`: `{}`

Response `200 { "ro_id": string, "stage": Stage, "customer_step": CustomerStep, "etd": Etd, "messages_created": number, "duplicate": boolean }`.
Invalid transition → `409 { "detail": "event qc_passed is not valid in stage checked_in" }` and the event row stores the error.

---

## Simulator (`/sim`)

`GET /sim/catalog` → `{ dealerships: [...], customers: [{id, first_name, phone_e164, language, vehicles: [...]}], advisors: [...], op_codes: [{op_code, dms_label, customer_name_en, menu_price_cents, has_spec}], sample_notes: [{op_code, transcript, reading, tech_severity}] }`

`POST /sim/ro` body `{ dealership_id, customer_id, vehicle_id, advisor_id?, promise_in_hours: number, booked_op_codes: string[] }` → `{ ro_id, ro_number, customer_link: string }`
- Convenience wrapper over `ro_opened`. Returns the full magic link for the demo.

`POST /sim/replay-day` body `{ dealership_id, ro_count: number, speed: number }` → `{ started: true, ro_ids: string[] }`
- Fires a scripted sequence of events for N ROs with jitter; runs as a background task. `speed` scales delays (10 = ten times faster).

`GET /sim/outbox?limit=50` → `{ messages: [{ id, ro_id, to: string, text: string, kind, status, sent_at }] }` (dry-run SMS log, newest first)

`GET /sim/ros` → `[{ ro_id, ro_number, stage, etd_status, customer_link }]` active ROs for the dealer panel

---

## Health

`GET /healthz` → `{ ok: true, db: 'ok'|'error', llm: string, supabase: boolean, sms_dry_run: boolean }`
