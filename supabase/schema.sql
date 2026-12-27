-- One row per trip. Each person can only see and change their own.
create table if not exists public.tripr_trips (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) <= 60),
  data jsonb not null check (pg_column_size(data) < 400000),
  edited_at bigint not null,
  primary key (user_id, id)
);
alter table public.tripr_trips enable row level security;
revoke all on public.tripr_trips from anon;
grant select, insert, update, delete on public.tripr_trips to authenticated;
create policy "own trips" on public.tripr_trips for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Sharing: a short code points at one trip. Anyone with the code can open that route through tripr_open, and nobody can list codes.
create table public.tripr_shares (
  code text primary key check (code ~ '^[a-z0-9]{8}$'),
  user_id uuid not null default auth.uid(),
  trip_id text not null,
  created_at timestamptz not null default now(),
  unique (user_id, trip_id),
  foreign key (user_id, trip_id) references public.tripr_trips (user_id, id) on delete cascade
);
alter table public.tripr_shares enable row level security;
revoke all on public.tripr_shares from anon, authenticated;
grant select, insert, delete on public.tripr_shares to authenticated;
create policy "own shares" on public.tripr_shares for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create function public.tripr_open(c text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', t.data->'name', 'type', t.data->'type', 'days', t.data->'days', 'km', t.data->'km',
    'region', t.data->'region', 'climb', t.data->'climb', 'path', t.data->'path')
  from public.tripr_shares s join public.tripr_trips t on t.user_id = s.user_id and t.id = s.trip_id
  where s.code = c and coalesce(t.data->>'deleted', 'false') <> 'true'
$$;
revoke all on function public.tripr_open(text) from public;
grant execute on function public.tripr_open(text) to anon, authenticated;
