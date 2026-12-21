-- Fase 3: schrijflaag, automatisering per account, waarschuwingen. Draai eenmalig in de SQL Editor.
alter table public.accounts add column if not exists automation_enabled boolean not null default false;

create table if not exists public.account_automation (
  account_id uuid references public.accounts(id) on delete cascade,
  action_key text not null,
  enabled boolean not null default true,
  primary key (account_id, action_key)
);
alter table public.account_automation enable row level security;
drop policy if exists p_auto_read on public.account_automation;
create policy p_auto_read on public.account_automation for select using (public.is_team());
drop policy if exists p_auto_write on public.account_automation;
create policy p_auto_write on public.account_automation for all using (public.is_team()) with check (public.is_team());

alter table public.action_cards add column if not exists warnings jsonb;
alter table public.campaign_stats add column if not exists bidding_status text;

alter table public.changelog add column if not exists source text default 'manual';
alter table public.changelog add column if not exists action_type text;
alter table public.changelog add column if not exists undo jsonb;
alter table public.changelog add column if not exists details jsonb;
alter table public.changelog add column if not exists reverted_at timestamptz;
alter table public.changelog add column if not exists reverted_by uuid references auth.users(id);
