-- Fase 4: live feed en uurcheck. Draai eenmalig in de SQL Editor.
create table if not exists public.events (
  id bigint generated always as identity primary key,
  account_id uuid references public.accounts(id) on delete cascade,
  kind text not null,            -- analyse | gevonden | auto | doorgevoerd | teruggedraaid | meting | check | alert
  title text not null,
  detail text,
  amount numeric,                -- bijvoorbeeld geblokkeerde verspilling in euro
  meta jsonb,
  created_at timestamptz not null default now()
);
create index if not exists events_account_time on public.events (account_id, created_at desc);
create index if not exists events_time on public.events (created_at desc);
alter table public.events enable row level security;
drop policy if exists p_events_read on public.events;
create policy p_events_read on public.events for select using (public.can_see_account(account_id));

-- Live updates naar de browser
do $$ begin
  alter publication supabase_realtime add table public.events;
exception when duplicate_object then null; end $$;

alter table public.accounts add column if not exists last_pulse_at timestamptz;
alter table public.accounts add column if not exists pulse_status text;   -- ok | let_op
alter table public.accounts add column if not exists pulse_text text;
