-- ServicePulse schema (Supabase / Postgres 15+)
-- Run in Supabase SQL editor or via `supabase db push`.
--
-- Design notes
--  * Money is stored in integer cents. Never floats.
--  * Every customer-facing price must come from estimate_lines (price lock).
--    The trigger enforce_price_lock() refuses customer_messages whose text
--    contains a dollar amount that is not the linked estimate total.
--  * Debouncing: ro_milestones.visible_after hides noisy stage flips from the
--    customer for a short window; the API only returns milestones whose
--    visible_after <= now().
--  * RLS is ON for every table. The backend uses the service role (bypasses
--    RLS). Advisors read their own dealership through the authenticated role.
--    The anon role can read nothing; customers go through the backend with a
--    magic-link token.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type ro_stage as enum (
  'checked_in',        -- RO opened at write-up
  'dispatched',        -- bay assigned by dispatcher
  'in_bay',            -- tech clocked on
  'inspection',        -- MPI uploaded
  'quote',             -- advisor built estimate(s)
  'awaiting_decision', -- estimate sent to customer
  'parts_hold',        -- waiting on parts (side state)
  'repair',            -- approved work in progress
  'qc',                -- QC passed, wash / staging pending
  'staged',            -- car washed and at the front: customer-facing "Ready"
  'picked_up',
  'closed'
);

create type etd_status as enum ('on_track', 'at_risk', 'late');

create type line_severity as enum ('green', 'yellow', 'red', 'safety');

create type line_status as enum ('draft', 'sent', 'approved', 'deferred', 'declined', 'completed');

create type spec_check_result as enum ('pass', 'mismatch', 'no_spec');

create type message_kind as enum (
  'checked_in', 'in_bay', 'estimate', 'delay', 'ready', 'wrapup', 'answer', 'reminder'
);

create type message_status as enum (
  'draft',       -- generated, waiting in advisor queue
  'held',        -- blocked by policy (safety / high value / spec mismatch)
  'approved',    -- advisor tapped Send, not yet delivered
  'sent',
  'failed',
  'suppressed'   -- opt-out or quiet hours, never sent
);

create type decision_kind as enum ('approved', 'deferred', 'ask_advisor');

create type pickup_choice_kind as enum ('new_slot', 'shuttle', 'loaner', 'overnight');

create type actor_type as enum ('system', 'advisor', 'customer', 'technician', 'parts', 'dispatcher', 'porter');

create type language_code as enum ('en', 'es');

-- ---------------------------------------------------------------------------
-- Dealership and people
-- ---------------------------------------------------------------------------
create table dealerships (
  id                           uuid primary key default gen_random_uuid(),
  name                         text not null,
  timezone                     text not null default 'America/Los_Angeles',
  quiet_hours_start            time not null default '21:00',
  quiet_hours_end              time not null default '08:00',
  -- Advisors approve every message by default. A store can relax per kind.
  auto_send_status_updates     boolean not null default false,
  auto_send_estimates          boolean not null default false,
  -- Estimates at or above this total always wait for the advisor.
  advisor_hold_threshold_cents integer not null default 50000 check (advisor_hold_threshold_cents >= 0),
  -- Minutes without a customer decision before the advisor queue flags it.
  decision_wait_flag_minutes   integer not null default 20,
  created_at                   timestamptz not null default now()
);

-- One row per Supabase auth user who is an advisor. id = auth.users.id
create table advisors (
  id            uuid primary key references auth.users (id) on delete cascade,
  dealership_id uuid not null references dealerships (id) on delete cascade,
  display_name  text not null,
  created_at    timestamptz not null default now()
);
create index advisors_dealership_idx on advisors (dealership_id);

create table customers (
  id            uuid primary key default gen_random_uuid(),
  dealership_id uuid not null references dealerships (id) on delete cascade,
  first_name    text not null,
  last_name     text,
  phone_e164    text not null,
  language      language_code not null default 'en',
  sms_opt_in    boolean not null default false,
  opt_in_at     timestamptz,
  opt_out_at    timestamptz,
  created_at    timestamptz not null default now(),
  unique (dealership_id, phone_e164)
);

create table vehicles (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers (id) on delete cascade,
  year        smallint,
  make        text not null,
  model       text not null,
  trim        text,
  vin         text,
  created_at  timestamptz not null default now()
);
create index vehicles_customer_idx on vehicles (customer_id);

-- ---------------------------------------------------------------------------
-- Repair order
-- ---------------------------------------------------------------------------
create table repair_orders (
  id                 uuid primary key default gen_random_uuid(),
  dealership_id      uuid not null references dealerships (id) on delete cascade,
  customer_id        uuid not null references customers (id),
  vehicle_id         uuid not null references vehicles (id),
  advisor_id         uuid references advisors (id),
  ro_number          text not null,
  stage              ro_stage not null default 'checked_in',
  -- stage the RO was in before entering parts_hold, so it can return there
  stage_before_hold  ro_stage,
  promise_at         timestamptz not null,
  etd_status         etd_status not null default 'on_track',
  etd_window_start   timestamptz,
  etd_window_end     timestamptz,
  etd_reasons        jsonb not null default '[]'::jsonb,
  -- latest time a customer can approve ASR work and still get the car today
  approve_by_for_same_day timestamptz,
  -- sha256 of the magic-link token; raw token is only in the SMS link
  access_token_hash  text not null unique,
  token_expires_at   timestamptz not null,
  frustration_flag   boolean not null default false,
  opened_at          timestamptz not null default now(),
  staged_at          timestamptz,
  picked_up_at       timestamptz,
  closed_at          timestamptz,
  updated_at         timestamptz not null default now(),
  unique (dealership_id, ro_number)
);
create index repair_orders_dealership_stage_idx on repair_orders (dealership_id, stage);
create index repair_orders_customer_idx on repair_orders (customer_id);

-- Raw DMS events, exactly as received. Idempotent on (ro_id, idempotency_key).
create table ro_events (
  id              bigint generated always as identity primary key,
  ro_id           uuid not null references repair_orders (id) on delete cascade,
  event_type      text not null check (event_type in (
                    'ro_opened', 'bay_assigned', 'tech_clock_on', 'tech_clock_off',
                    'mpi_uploaded', 'estimate_created', 'parts_hold', 'parts_arrived',
                    'repair_started', 'qc_passed', 'vehicle_staged', 'vehicle_picked_up', 'ro_closed'
                  )),
  source          actor_type not null default 'system',
  payload         jsonb not null default '{}'::jsonb,
  idempotency_key text not null,
  occurred_at     timestamptz not null default now(),
  processed_at    timestamptz,
  error           text,
  unique (ro_id, idempotency_key)
);
create index ro_events_ro_idx on ro_events (ro_id, occurred_at);

-- Clean customer-facing stage history (after debouncing).
create table ro_milestones (
  id            bigint generated always as identity primary key,
  ro_id         uuid not null references repair_orders (id) on delete cascade,
  stage         ro_stage not null,
  -- Customer sees this milestone only after visible_after. Rapid clock on/off
  -- flips within the window collapse into the final state.
  visible_after timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index ro_milestones_ro_idx on ro_milestones (ro_id, created_at);

-- ---------------------------------------------------------------------------
-- Estimates and findings
-- ---------------------------------------------------------------------------
create table estimate_lines (
  id              uuid primary key default gen_random_uuid(),
  ro_id           uuid not null references repair_orders (id) on delete cascade,
  op_code         text not null,
  description     text not null,
  severity        line_severity not null default 'yellow',
  is_asr          boolean not null default true,  -- additional service request vs. booked work
  parts_cents     integer not null default 0 check (parts_cents >= 0),
  labor_cents     integer not null default 0 check (labor_cents >= 0),
  tax_cents       integer not null default 0 check (tax_cents >= 0),
  total_cents     integer generated always as (parts_cents + labor_cents + tax_cents) stored,
  labor_hours     numeric(5, 2) not null default 0 check (labor_hours >= 0),
  parts_in_stock  boolean not null default true,
  parts_eta       timestamptz,
  menu_priced     boolean not null default false,
  status          line_status not null default 'draft',
  created_by      uuid references advisors (id),
  created_at      timestamptz not null default now(),
  decided_at      timestamptz
);
create index estimate_lines_ro_idx on estimate_lines (ro_id);

create table inspection_findings (
  id               uuid primary key default gen_random_uuid(),
  ro_id            uuid not null references repair_orders (id) on delete cascade,
  estimate_line_id uuid references estimate_lines (id) on delete set null,
  op_code          text not null,
  tech_severity    line_severity not null,
  transcript       text,
  clip_url         text,
  reading          numeric(8, 2),
  reading_unit     text,
  spec_limit       numeric(8, 2),
  spec_check       spec_check_result not null default 'no_spec',
  explanation_en   text,
  explanation_es   text,
  model_version    text,
  created_at       timestamptz not null default now()
);
create index inspection_findings_ro_idx on inspection_findings (ro_id);

-- ---------------------------------------------------------------------------
-- Customer communication
-- ---------------------------------------------------------------------------
create table customer_messages (
  id                  uuid primary key default gen_random_uuid(),
  ro_id               uuid not null references repair_orders (id) on delete cascade,
  kind                message_kind not null,
  estimate_line_id    uuid references estimate_lines (id) on delete set null,
  language            language_code not null default 'en',
  draft_en            text not null,
  draft_es            text,
  final_text          text,
  status              message_status not null default 'draft',
  hold_reason         text,
  approved_by         uuid references advisors (id),
  approved_at         timestamptz,
  sent_at             timestamptz,
  provider_message_id text,
  created_at          timestamptz not null default now()
);
create index customer_messages_ro_idx on customer_messages (ro_id, created_at);
create index customer_messages_queue_idx on customer_messages (status) where status in ('draft', 'held');

create table customer_questions (
  id             uuid primary key default gen_random_uuid(),
  ro_id          uuid not null references repair_orders (id) on delete cascade,
  question       text not null,
  answer         text,
  handoff        boolean not null default false,
  handoff_reason text,
  advisor_draft  text,
  advisor_reply  text,
  answered_by    uuid references advisors (id),
  answered_at    timestamptz,
  created_at     timestamptz not null default now()
);
create index customer_questions_ro_idx on customer_questions (ro_id, created_at);

create table customer_decisions (
  id               uuid primary key default gen_random_uuid(),
  ro_id            uuid not null references repair_orders (id) on delete cascade,
  estimate_line_id uuid not null references estimate_lines (id) on delete cascade,
  decision         decision_kind not null,
  decided_at       timestamptz not null default now()
);
create index customer_decisions_ro_idx on customer_decisions (ro_id);

create table pickup_choices (
  id         uuid primary key default gen_random_uuid(),
  ro_id      uuid not null references repair_orders (id) on delete cascade,
  choice     pickup_choice_kind not null,
  slot_at    timestamptz,
  note       text,
  created_at timestamptz not null default now()
);

create table deferred_work (
  id               uuid primary key default gen_random_uuid(),
  customer_id      uuid not null references customers (id) on delete cascade,
  vehicle_id       uuid not null references vehicles (id) on delete cascade,
  origin_ro_id     uuid not null references repair_orders (id) on delete cascade,
  estimate_line_id uuid references estimate_lines (id) on delete set null,
  op_code          text not null,
  description      text not null,
  severity         line_severity not null,
  remind_after     timestamptz not null,
  status           text not null default 'open' check (status in ('open', 'reminded', 'booked', 'dismissed')),
  created_at       timestamptz not null default now()
);
create index deferred_work_customer_idx on deferred_work (customer_id, status);

create table ratings (
  id            uuid primary key default gen_random_uuid(),
  ro_id         uuid not null unique references repair_orders (id) on delete cascade,
  clarity_score smallint not null check (clarity_score between 1 and 5),
  comment       text,
  created_at    timestamptz not null default now()
);

-- Page opens, repeated questions, etc. Feeds the frustration flag.
create table engagement_signals (
  id         bigint generated always as identity primary key,
  ro_id      uuid not null references repair_orders (id) on delete cascade,
  kind       text not null check (kind in ('page_open', 'question', 'repeat_question', 'decision_wait')),
  created_at timestamptz not null default now()
);
create index engagement_signals_ro_idx on engagement_signals (ro_id, created_at);

-- ---------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------
create table audit_log (
  id         bigint generated always as identity primary key,
  ro_id      uuid references repair_orders (id) on delete cascade,
  actor_type actor_type not null,
  actor_id   text,
  action     text not null,
  details    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_ro_idx on audit_log (ro_id, created_at);

-- ---------------------------------------------------------------------------
-- ETD inputs: per op-code history and shop capacity
-- ---------------------------------------------------------------------------
create table op_code_history (
  id               bigint generated always as identity primary key,
  dealership_id    uuid not null references dealerships (id) on delete cascade,
  op_code          text not null,
  planned_hours    numeric(5, 2) not null,
  actual_hours     numeric(5, 2) not null,
  parts_lead_hours numeric(6, 2),
  completed_at     timestamptz not null default now()
);
create index op_code_history_idx on op_code_history (dealership_id, op_code);

create table shop_capacity (
  dealership_id    uuid not null references dealerships (id) on delete cascade,
  day              date not null,
  open_at          timestamptz not null,
  close_at         timestamptz not null,
  bay_count        smallint not null check (bay_count > 0),
  booked_hours     numeric(6, 2) not null default 0,
  primary key (dealership_id, day)
);

-- ---------------------------------------------------------------------------
-- Price lock trigger: any $ amount in a customer message linked to an
-- estimate line must equal that line's total. The LLM explains, never prices.
-- ---------------------------------------------------------------------------
create or replace function enforce_price_lock() returns trigger
language plpgsql as $$
declare
  line_total integer;
  amount     text;
  cents      integer;
  txt        text;
begin
  if new.estimate_line_id is null then
    return new;
  end if;
  select total_cents into line_total from estimate_lines where id = new.estimate_line_id;
  txt := coalesce(new.final_text, '') || ' ' || coalesce(new.draft_en, '') || ' ' || coalesce(new.draft_es, '');
  for amount in
    select m[1] || coalesce('.' || m[2], '')
    from regexp_matches(txt, '\$\s?([0-9]{1,3}(?:,[0-9]{3})*|[0-9]+)(?:\.([0-9]{2}))?', 'g') as m
  loop
    cents := round(replace(amount, ',', '')::numeric * 100);
    if cents <> line_total then
      raise exception 'price lock: message contains $% but estimate total is $%',
        amount, to_char(line_total / 100.0, 'FM999999990.00')
        using errcode = 'check_violation';
    end if;
  end loop;
  return new;
end;
$$;

create trigger customer_messages_price_lock
  before insert or update of draft_en, draft_es, final_text on customer_messages
  for each row execute function enforce_price_lock();

-- updated_at maintenance
create or replace function touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger repair_orders_touch before update on repair_orders
  for each row execute function touch_updated_at();

-- ---------------------------------------------------------------------------
-- Advisor queue view: what needs a human right now.
-- ---------------------------------------------------------------------------
-- security_invoker: the view runs with the caller's RLS, so the Supabase REST API
-- cannot leak other dealerships' queues to anon or to another advisor.
create or replace view advisor_queue with (security_invoker = true) as
select
  ro.dealership_id,
  ro.id                       as ro_id,
  ro.ro_number,
  ro.stage,
  ro.etd_status,
  ro.frustration_flag,
  c.first_name                as customer_first_name,
  v.year || ' ' || v.make || ' ' || v.model as vehicle,
  (select count(*) from customer_messages m
     where m.ro_id = ro.id and m.status in ('draft', 'held'))      as pending_messages,
  (select count(*) from customer_messages m
     where m.ro_id = ro.id and m.status = 'held')                  as held_messages,
  (select count(*) from customer_questions q
     where q.ro_id = ro.id and q.handoff and q.answered_at is null) as open_questions,
  (select count(*) from inspection_findings f
     where f.ro_id = ro.id and f.spec_check = 'mismatch')           as spec_mismatches,
  (select min(m.sent_at) from customer_messages m
     where m.ro_id = ro.id and m.kind = 'estimate' and m.status = 'sent'
       and exists (select 1 from estimate_lines l
                   where l.id = m.estimate_line_id and l.status = 'sent')) as oldest_undecided_sent_at,
  ro.promise_at,
  ro.etd_window_end
from repair_orders ro
join customers c on c.id = ro.customer_id
join vehicles  v on v.id = ro.vehicle_id
where ro.stage not in ('picked_up', 'closed');

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table dealerships         enable row level security;
alter table advisors            enable row level security;
alter table customers           enable row level security;
alter table vehicles            enable row level security;
alter table repair_orders       enable row level security;
alter table ro_events           enable row level security;
alter table ro_milestones       enable row level security;
alter table estimate_lines      enable row level security;
alter table inspection_findings enable row level security;
alter table customer_messages   enable row level security;
alter table customer_questions  enable row level security;
alter table customer_decisions  enable row level security;
alter table pickup_choices      enable row level security;
alter table deferred_work       enable row level security;
alter table ratings             enable row level security;
alter table engagement_signals  enable row level security;
alter table audit_log           enable row level security;
alter table op_code_history     enable row level security;
alter table shop_capacity       enable row level security;

-- Helper: dealership of the signed-in advisor.
create or replace function current_dealership_id() returns uuid
language sql stable security definer as $$
  select dealership_id from advisors where id = auth.uid()
$$;

-- Advisors: read-only access to their own dealership. All writes go through
-- the backend (service role) so the policy gate and audit log are always in path.
create policy advisors_read_own_dealership on dealerships
  for select to authenticated using (id = current_dealership_id());
create policy advisors_read_self on advisors
  for select to authenticated using (dealership_id = current_dealership_id());
create policy advisors_read_customers on customers
  for select to authenticated using (dealership_id = current_dealership_id());
create policy advisors_read_vehicles on vehicles
  for select to authenticated using (
    customer_id in (select id from customers where dealership_id = current_dealership_id()));
create policy advisors_read_ros on repair_orders
  for select to authenticated using (dealership_id = current_dealership_id());

-- Child tables: visible when the parent RO is visible.
create policy advisors_read_ro_events on ro_events for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_milestones on ro_milestones for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_lines on estimate_lines for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_findings on inspection_findings for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_messages on customer_messages for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_questions on customer_questions for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_decisions on customer_decisions for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_pickups on pickup_choices for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_deferred on deferred_work for select to authenticated
  using (origin_ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_ratings on ratings for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_signals on engagement_signals for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_audit on audit_log for select to authenticated
  using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
create policy advisors_read_history on op_code_history for select to authenticated
  using (dealership_id = current_dealership_id());
create policy advisors_read_capacity on shop_capacity for select to authenticated
  using (dealership_id = current_dealership_id());

-- anon: no policies, therefore no access. Customers never touch tables directly.
