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
