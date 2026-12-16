-- Photos and videos of parts (old part removed, new part fitted, damage found).
-- The shop floor (dealer / technician) uploads them; the customer sees one only
-- after the advisor shares it (shared_at). Files live in the private Storage
-- bucket `part-media`; the API hands out short-lived signed URLs.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'part-media', 'part-media', false, 52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm']
)
on conflict (id) do nothing;

create table if not exists part_media (
  id               uuid primary key default gen_random_uuid(),
  ro_id            uuid not null references repair_orders (id) on delete cascade,
  estimate_line_id uuid references estimate_lines (id) on delete set null,
  kind             text not null check (kind in ('photo', 'video')),
  caption          text,
  content_type     text not null,
  size_bytes       bigint not null check (size_bytes > 0),
  storage_path     text not null unique,
  shared_at        timestamptz,
  shared_by        uuid references advisors (id),
  created_at       timestamptz not null default now()
);
create index if not exists part_media_ro_idx on part_media (ro_id, created_at);

alter table part_media enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'part_media' and policyname = 'advisors_read_part_media'
  ) then
    create policy advisors_read_part_media on part_media for select to authenticated
      using (ro_id in (select id from repair_orders where dealership_id = current_dealership_id()));
  end if;
end
$$;
