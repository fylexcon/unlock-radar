create table if not exists public.radar_feed (
  id text primary key check (id = 'current'),
  checked_at timestamptz not null,
  payload jsonb not null
);

alter table public.radar_feed enable row level security;
revoke all privileges on table public.radar_feed from anon, authenticated;
grant select, insert, update on table public.radar_feed to service_role;

create table if not exists public.radar_event_updates (
  event_id text not null,
  state text not null,
  symbol text not null,
  observed_at timestamptz not null,
  recorded_at timestamptz not null,
  summary text not null,
  tx_signature text,
  primary key (event_id, state)
);

alter table public.radar_event_updates enable row level security;
revoke all privileges on table public.radar_event_updates from anon, authenticated;
grant select, insert, update on table public.radar_event_updates to service_role;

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
  where excluded.checked_at >= public.radar_feed.checked_at
    and coalesce((excluded.payload->>'lastAttemptAt')::timestamptz, excluded.checked_at)
      > coalesce((public.radar_feed.payload->>'lastAttemptAt')::timestamptz, public.radar_feed.checked_at);

  insert into public.radar_event_updates (
    event_id,
    state,
    symbol,
    observed_at,
    recorded_at,
    summary,
    tx_signature
  )
  select
    item->>'eventId',
    item->>'state',
    item->>'symbol',
    (item->>'at')::timestamptz,
    (item->>'recordedAt')::timestamptz,
    item->>'summary',
    item->>'txSignature'
  from jsonb_array_elements(
    case
      when jsonb_typeof(snapshot->'updates') = 'array' then snapshot->'updates'
      else '[]'::jsonb
    end
  ) as item
  on conflict (event_id, state) do nothing;
$$;

revoke execute on function public.publish_radar_feed(jsonb) from public, anon, authenticated;
grant execute on function public.publish_radar_feed(jsonb) to service_role;
