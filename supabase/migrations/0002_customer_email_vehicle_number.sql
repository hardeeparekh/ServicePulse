-- Add customer email, make phone_e164 optional, and add unique vehicle_number on vehicles.
-- Safe to run in the Supabase SQL Editor on an existing database.

alter table customers
  add column if not exists email text;

alter table customers
  alter column phone_e164 drop not null;

alter table vehicles
  add column if not exists vehicle_number text;

create unique index if not exists vehicles_vehicle_number_uq
  on vehicles (upper(trim(vehicle_number)))
  where vehicle_number is not null;

create index if not exists customers_dealership_email_idx
  on customers (dealership_id, lower(trim(email)))
  where email is not null;
