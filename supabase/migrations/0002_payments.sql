-- Payments table for Razorpay (INR) checkout and status tracking.

create table if not exists payments (
  id                  uuid primary key default gen_random_uuid(),
  ro_id               uuid not null references repair_orders (id) on delete cascade,
  razorpay_order_id   text not null unique,
  razorpay_payment_id text,
  razorpay_signature  text,
  amount_cents        integer not null check (amount_cents > 0),
  amount_paise        integer not null check (amount_paise > 0),
  currency            text not null default 'INR',
  status              text not null default 'created' check (status in ('created', 'paid', 'failed')),
  paid_at             timestamptz,
  created_at          timestamptz not null default now()
);
create index if not exists payments_ro_idx on payments (ro_id, created_at desc);

alter table payments enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'payments' and policyname = 'advisors_read_payments'
  ) then
    create policy advisors_read_payments on payments for select to authenticated
      using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
  end if;
end
$$;
