-- Fase 2: standaard checks, checklist, AI laag en meting. Draai eenmalig in de SQL Editor.
alter table public.accounts add column if not exists brand_terms text;
alter table public.accounts add column if not exists ai_summary text;
alter table public.accounts add column if not exists ai_updated_at timestamptz;

alter table public.action_cards add column if not exists sop_url text;
alter table public.action_cards add column if not exists ai_notes jsonb;

-- Waarnemingen die over meerdere runs gevolgd worden (bijv. hoe lang een campagne al leert)
create table if not exists public.observations (
  account_id uuid references public.accounts(id) on delete cascade,
  key text not null,
  first_seen date not null default current_date,
  last_seen date not null default current_date,
  primary key (account_id, key)
);
alter table public.observations enable row level security;
drop policy if exists p_obs on public.observations;
create policy p_obs on public.observations for select using (public.is_team());

-- Maandelijkse checklist per account
create table if not exists public.checklist_checks (
  account_id uuid references public.accounts(id) on delete cascade,
  period text not null,          -- 2026-12
  item_key text not null,
  checked_by uuid references auth.users(id),
  checked_at timestamptz not null default now(),
  note text,
  primary key (account_id, period, item_key)
);
alter table public.checklist_checks enable row level security;
drop policy if exists p_check_read on public.checklist_checks;
create policy p_check_read on public.checklist_checks for select using (public.is_team());
drop policy if exists p_check_write on public.checklist_checks;
create policy p_check_write on public.checklist_checks for all using (public.is_team()) with check (public.is_team());

-- Meting: team mag logboekregels bijwerken (resultaat)
drop policy if exists p_changelog_update on public.changelog;
create policy p_changelog_update on public.changelog for update using (public.is_team()) with check (public.is_team());
