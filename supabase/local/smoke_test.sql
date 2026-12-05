-- Smoke test for the schema: run after 0000_auth_stub.sql + 0001_init.sql on
-- a throwaway database. Exercises the generated total, the price-lock
-- trigger (second insert must fail) and the advisor_queue view.
insert into dealerships (id, name) values ('00000000-0000-0000-0000-000000000001', 'Demo');
insert into customers (id, dealership_id, first_name, phone_e164, sms_opt_in)
  values ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'Ana', '+15550000001', true);
insert into vehicles (id, customer_id, make, model)
  values ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000002', 'Toyota', 'RAV4');
insert into repair_orders (id, dealership_id, customer_id, vehicle_id, ro_number, promise_at, access_token_hash, token_expires_at)
  values ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001',
          '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003',
          'RO-1', now() + interval '4 hours', 'h1', now() + interval '10 days');
insert into estimate_lines (id, ro_id, op_code, description, parts_cents, labor_cents, tax_cents)
  values ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000004', 'BRK-PAD-FRT', 'pads', 14900, 18000, 2879);
select total_cents from estimate_lines;

-- exact total: accepted
insert into customer_messages (ro_id, kind, estimate_line_id, draft_en)
  values ('00000000-0000-0000-0000-000000000004', 'estimate', '00000000-0000-0000-0000-000000000005',
          'Pads come to $357.79 including tax.');
-- wrong total: must raise
insert into customer_messages (ro_id, kind, estimate_line_id, draft_en)
  values ('00000000-0000-0000-0000-000000000004', 'estimate', '00000000-0000-0000-0000-000000000005',
          'Pads come to $299.00 including tax.');

select count(*) as accepted_messages from customer_messages;
select ro_number, pending_messages from advisor_queue;
