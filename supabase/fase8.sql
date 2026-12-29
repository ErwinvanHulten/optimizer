-- Fase 8: bedrijfsprofiel, websitegegevens en concepten van Claude. Draai eenmalig in de SQL Editor.
create table if not exists public.account_profile (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  website text,
  description text,
  audience text,
  usps jsonb default '[]',          -- [{text, bron}]
  highlights jsonb default '[]',    -- korte teksten voor callouts
  countries text[] default array['NL'],
  language text default 'nl',
  updated_by uuid references auth.users(id),
  updated_at timestamptz default now()
);
alter table public.account_profile enable row level security;
drop policy if exists p_profile_read on public.account_profile;
create policy p_profile_read on public.account_profile for select using (public.can_see_account(account_id));
drop policy if exists p_profile_write on public.account_profile;
create policy p_profile_write on public.account_profile for all using (public.is_team()) with check (public.is_team());

create table if not exists public.site_snapshots (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  url text,
  pages jsonb,                       -- [{url, title, text}]
  fetched_at timestamptz default now()
);
alter table public.site_snapshots enable row level security;
drop policy if exists p_site_read on public.site_snapshots;
create policy p_site_read on public.site_snapshots for select using (public.is_team());

create table if not exists public.ad_drafts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.accounts(id) on delete cascade,
  kind text not null,                -- rsa | sitelinks | callouts | campaign
  target jsonb,                      -- advertentiegroep, campagne
  content jsonb not null,
  status text not null default 'concept',   -- concept | geplaatst | afgewezen
  created_by uuid references auth.users(id),
  created_at timestamptz default now(),
  placed_at timestamptz,
  changelog_id uuid
);
create index if not exists ad_drafts_account on public.ad_drafts (account_id, created_at desc);
alter table public.ad_drafts enable row level security;
drop policy if exists p_drafts_read on public.ad_drafts;
create policy p_drafts_read on public.ad_drafts for select using (public.is_team());
