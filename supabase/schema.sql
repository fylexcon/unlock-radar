create table if not exists public.radar_feed (
  id text primary key check (id = 'current'),
  checked_at timestamptz not null,
  payload jsonb not null
);

alter table public.radar_feed enable row level security;
revoke all privileges on table public.radar_feed from anon, authenticated;
grant select, insert, update on table public.radar_feed to service_role;

create or replace function public.publish_radar_feed(snapshot jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.radar_feed (id, checked_at, payload)
  values ('current', (snapshot->>'checkedAt')::timestamptz, snapshot)
  on conflict (id) do update
  set checked_at = excluded.checked_at, payload = excluded.payload
  where excluded.checked_at > radar_feed.checked_at;
$$;

revoke execute on function public.publish_radar_feed(jsonb) from public, anon, authenticated;
grant execute on function public.publish_radar_feed(jsonb) to service_role;
