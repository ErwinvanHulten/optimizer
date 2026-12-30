-- Optimizer fase 1: schema, rollen en RLS
-- Draai dit in één keer in de Supabase SQL editor.

create extension if not exists pgcrypto;

-- Profielen en rollen ---------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  naam text,
  role text not null default 'client' check (role in ('admin','team','client')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_team()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','team'));
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Accounts --------------------------------------------------------------------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  customer_id text not null unique,            -- zonder streepjes
  naam text not null,
  bron text not null default 'intern' check (bron in ('intern','extern')),
  model text not null default 'ecommerce' check (model in ('ecommerce','leadgen')),
  status text not null default 'active' check (status in ('pending','active','paused','refused')),
  link_resource text,
  currency text default 'EUR',
  marge numeric,                               -- 0,38 = 38%
  budget_maand numeric,
  target_roas numeric,                         -- 4 = 400%
  target_cpa numeric,
  score int,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

create table if not exists public.account_members (
  account_id uuid references public.accounts(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  primary key (account_id, user_id)
);

create or replace function public.can_see_account(a uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_team() or exists (
    select 1 from public.account_members m where m.account_id = a and m.user_id = auth.uid()
  );
$$;

-- Ruwe data per sync (wordt per run vervangen) --------------------------------
create table if not exists public.campaign_stats (
  account_id uuid references public.accounts(id) on delete cascade,
  campaign_id text not null,
  name text,
  channel text,
  status text,
  bidding text,
  target_roas numeric,
  target_cpa numeric,
  budget_daily numeric,
  cost30 numeric, conv30 numeric, value30 numeric, clicks30 numeric, impr30 numeric,
  cost14 numeric, conv14 numeric, value14 numeric,
  budget_lost_is numeric,
  search_is numeric,
  updated_at timestamptz default now(),
  primary key (account_id, campaign_id)
);

create table if not exists public.daily_stats (
  account_id uuid references public.accounts(id) on delete cascade,
  campaign_id text not null,
  date date not null,
  cost numeric, conv numeric, value numeric, impr numeric,
  primary key (account_id, campaign_id, date)
);

create table if not exists public.conversion_actions (
  account_id uuid references public.accounts(id) on delete cascade,
  resource text not null,
  name text,
  category text,
  primary_for_goal boolean,
  primary key (account_id, resource)
);

-- Actiekaarten ----------------------------------------------------------------
create table if not exists public.action_cards (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  fingerprint text not null,
  detector text not null,
  module text not null,
  prio text not null check (prio in ('kritiek','hoog','middel','laag')),
  campaign_id text,
  campaign_name text,
  title text not null,
  why_team text not null,
  title_client text,
  why_client text,
  change_text text,
  change jsonb,
  sop_ref text,
  impact_value numeric default 0,
  impact_label text,
  confidence text check (confidence in ('hoog','middel','laag')),
  status text not null default 'open' check (status in ('open','approved','applied','rejected','expired')),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  reject_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists action_cards_account_status on public.action_cards (account_id, status);
create unique index if not exists action_cards_open_fp on public.action_cards (account_id, fingerprint) where status = 'open';

create table if not exists public.changelog (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  card_id uuid references public.action_cards(id) on delete set null,
  description text not null,
  applied_by uuid references auth.users(id),
  applied_at timestamptz not null default now(),
  measure_at date,
  baseline jsonb,
  result jsonb,
  verdict text
);

create table if not exists public.runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  accounts_done int default 0,
  errors jsonb
);

-- RLS -------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.account_members enable row level security;
alter table public.campaign_stats enable row level security;
alter table public.daily_stats enable row level security;
alter table public.conversion_actions enable row level security;
alter table public.action_cards enable row level security;
alter table public.changelog enable row level security;
alter table public.runs enable row level security;

drop policy if exists p_profiles_self on public.profiles;
create policy p_profiles_self on public.profiles for select using (id = auth.uid() or public.is_team());
drop policy if exists p_profiles_admin on public.profiles;
create policy p_profiles_admin on public.profiles for update using (public.is_admin());

drop policy if exists p_accounts_read on public.accounts;
create policy p_accounts_read on public.accounts for select using (public.can_see_account(id));
drop policy if exists p_accounts_write on public.accounts;
create policy p_accounts_write on public.accounts for all using (public.is_team()) with check (public.is_team());

drop policy if exists p_members_read on public.account_members;
create policy p_members_read on public.account_members for select using (user_id = auth.uid() or public.is_team());
drop policy if exists p_members_write on public.account_members;
create policy p_members_write on public.account_members for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists p_campaign_stats on public.campaign_stats;
create policy p_campaign_stats on public.campaign_stats for select using (public.is_team());
drop policy if exists p_daily_stats on public.daily_stats;
create policy p_daily_stats on public.daily_stats for select using (public.can_see_account(account_id));
drop policy if exists p_conv on public.conversion_actions;
create policy p_conv on public.conversion_actions for select using (public.is_team());

drop policy if exists p_cards_read on public.action_cards;
create policy p_cards_read on public.action_cards for select using (public.can_see_account(account_id));
drop policy if exists p_cards_write on public.action_cards;
create policy p_cards_write on public.action_cards for update using (public.is_team()) with check (public.is_team());

drop policy if exists p_changelog_read on public.changelog;
create policy p_changelog_read on public.changelog for select using (public.can_see_account(account_id));
drop policy if exists p_changelog_write on public.changelog;
create policy p_changelog_write on public.changelog for insert with check (public.is_team());

drop policy if exists p_runs on public.runs;
create policy p_runs on public.runs for select using (public.is_team());

-- Fase 1.1: Google Ads koppeling via de app ------------------------------------
create table if not exists public.google_connection (
  id int primary key default 1 check (id = 1),
  refresh_token_enc text not null,
  email text,
  connected_by uuid references auth.users(id),
  connected_at timestamptz not null default now(),
  last_error text,
  last_error_at timestamptz
);
alter table public.google_connection enable row level security;
-- Geen policies: alleen de server (service role) kan deze tabel lezen en schrijven.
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
-- Fase 5: zoektermen review en basis op orde. Draai eenmalig in de SQL Editor.
create table if not exists public.ngram_decisions (
  account_id uuid references public.accounts(id) on delete cascade,
  ngram text not null,
  decision text not null check (decision in ('keep','exclude')),
  decided_by uuid references auth.users(id),
  decided_at timestamptz not null default now(),
  primary key (account_id, ngram)
);
alter table public.ngram_decisions enable row level security;
drop policy if exists p_ngram_read on public.ngram_decisions;
create policy p_ngram_read on public.ngram_decisions for select using (public.is_team());

alter table public.accounts add column if not exists basis_done_at timestamptz;
-- Fase 6: live analyses, conversies en funnel, startlijst uitsluitingen. Draai eenmalig in de SQL Editor.
create table if not exists public.analyses (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.accounts(id) on delete cascade,
  trigger text not null default 'nacht',
  status text not null default 'running',     -- running | done | error
  steps jsonb,
  summary jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists analyses_account_time on public.analyses (account_id, started_at desc);
alter table public.analyses enable row level security;
drop policy if exists p_analyses_read on public.analyses;
create policy p_analyses_read on public.analyses for select using (public.can_see_account(account_id));
do $$ begin
  alter publication supabase_realtime add table public.analyses;
exception when duplicate_object then null; end $$;

alter table public.accounts add column if not exists funnel jsonb;
alter table public.accounts add column if not exists starter_review jsonb;
alter table public.accounts add column if not exists early_signals jsonb;
alter table public.accounts add column if not exists starter_done_at timestamptz;

-- Brandness bibliotheek met irrelevante woorden (beheer bij Instellingen in het team menu)
create table if not exists public.negative_library (
  word text primary key,
  category text not null default 'Eigen woorden',
  model text not null default 'all' check (model in ('all','ecommerce','leadgen')),
  active boolean not null default true,
  added_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.negative_library enable row level security;
drop policy if exists p_lib_read on public.negative_library;
create policy p_lib_read on public.negative_library for select using (public.is_team());
drop policy if exists p_lib_write on public.negative_library;
create policy p_lib_write on public.negative_library for all using (public.is_team()) with check (public.is_team());

insert into public.negative_library (word, category, model) values
('vacature','Werk en vacatures','all'),
('vacatures','Werk en vacatures','all'),
('werken bij','Werk en vacatures','all'),
('baan','Werk en vacatures','all'),
('banen','Werk en vacatures','all'),
('sollicitatie','Werk en vacatures','all'),
('solliciteren','Werk en vacatures','all'),
('stage','Werk en vacatures','all'),
('stageplek','Werk en vacatures','all'),
('bijbaan','Werk en vacatures','all'),
('salaris','Werk en vacatures','all'),
('cao','Werk en vacatures','all'),
('gratis','Gratis en zelf doen','all'),
('zelf maken','Gratis en zelf doen','all'),
('zelf doen','Gratis en zelf doen','all'),
('diy','Gratis en zelf doen','all'),
('hoe maak je','Gratis en zelf doen','all'),
('zelfbouw','Gratis en zelf doen','all'),
('bouwtekening','Gratis en zelf doen','all'),
('betekenis','Informatie zoeken','all'),
('wikipedia','Informatie zoeken','all'),
('wat is','Informatie zoeken','all'),
('definitie','Informatie zoeken','all'),
('synoniem','Informatie zoeken','all'),
('vertaling','Informatie zoeken','all'),
('uitleg','Informatie zoeken','all'),
('cursus','Leren en opleiding','leadgen'),
('opleiding','Leren en opleiding','leadgen'),
('training','Leren en opleiding','leadgen'),
('certificaat','Leren en opleiding','leadgen'),
('examen','Leren en opleiding','leadgen'),
('studie','Leren en opleiding','leadgen'),
('mbo','Leren en opleiding','leadgen'),
('hbo','Leren en opleiding','leadgen'),
('voorbeeld','Voorbeelden en sjablonen','leadgen'),
('voorbeelden','Voorbeelden en sjablonen','leadgen'),
('sjabloon','Voorbeelden en sjablonen','leadgen'),
('template','Voorbeelden en sjablonen','leadgen'),
('format','Voorbeelden en sjablonen','leadgen'),
('pdf','Voorbeelden en sjablonen','leadgen'),
('tweedehands','Tweedehands','ecommerce'),
('2e hands','Tweedehands','ecommerce'),
('gebruikt','Tweedehands','ecommerce'),
('gebruikte','Tweedehands','ecommerce'),
('occasion','Tweedehands','ecommerce'),
('refurbished','Tweedehands','ecommerce'),
('marktplaats','Tweedehands','ecommerce'),
('2dehands','Tweedehands','ecommerce'),
('huren','Huren en lenen','ecommerce'),
('verhuur','Huren en lenen','ecommerce'),
('te huur','Huren en lenen','ecommerce'),
('lease','Huren en lenen','ecommerce'),
('leasen','Huren en lenen','ecommerce'),
('lenen','Huren en lenen','ecommerce'),
('reparatie','Reparatie en handleiding','ecommerce'),
('repareren','Reparatie en handleiding','ecommerce'),
('kapot','Reparatie en handleiding','ecommerce'),
('storing','Reparatie en handleiding','ecommerce'),
('handleiding','Reparatie en handleiding','ecommerce'),
('onderdelen','Reparatie en handleiding','ecommerce'),
('reserveonderdelen','Reparatie en handleiding','ecommerce'),
('groothandel','Zakelijke inkoop','ecommerce'),
('wholesale','Zakelijke inkoop','ecommerce'),
('bulk','Zakelijke inkoop','ecommerce'),
('partij','Zakelijke inkoop','ecommerce'),
('inkoop','Zakelijke inkoop','ecommerce'),
('b2b','Zakelijke inkoop','ecommerce')
on conflict (word) do nothing;
-- Fase 7: noodstop over alle klanten. Draai eenmalig in de SQL Editor.
create table if not exists public.app_settings (
  key text primary key,
  value jsonb,
  updated_by uuid references auth.users(id),
  updated_at timestamptz default now()
);
alter table public.app_settings enable row level security;
drop policy if exists p_settings_read on public.app_settings;
create policy p_settings_read on public.app_settings for select using (public.is_team());
insert into public.app_settings (key, value) values ('automation_stop', 'false') on conflict (key) do nothing;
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
-- Fase 9: bedrijfsprofiel in zes invalshoeken
alter table public.account_profile add column if not exists angles jsonb default '{}';
alter table public.account_profile add column if not exists gaps jsonb default '[]';
-- Fase 10: sturen op winst (e-commerce), productlabels, budget naar winst, meting
alter table public.accounts add column if not exists value_incl_vat boolean default false;
alter table public.accounts add column if not exists margin_label int;          -- custom label 0 tot 4 met marge per product, leeg = marge van de klant
alter table public.accounts add column if not exists feed_label int default 4;  -- custom label waarin de Optimizer het productlabel zet
alter table public.accounts add column if not exists feed_token uuid default gen_random_uuid();
alter table public.accounts add column if not exists feed_fetched_at timestamptz;

create table if not exists public.product_labels (
  account_id uuid references public.accounts(id) on delete cascade,
  item_id text not null,
  title text,
  label text not null,                 -- winnaar | verlies | zonder_verkoop | neutraal
  since date not null default current_date,
  clicks30 numeric, cost30 numeric, conv30 numeric, value30 numeric,
  margin numeric,
  updated_at timestamptz default now(),
  primary key (account_id, item_id)
);
alter table public.product_labels enable row level security;
drop policy if exists p_labels_read on public.product_labels;
create policy p_labels_read on public.product_labels for select using (public.can_see_account(account_id));
drop policy if exists p_labels_write on public.product_labels;
create policy p_labels_write on public.product_labels for all using (public.is_team()) with check (public.is_team());

-- Dagelijkse beoordeling van zoektermen op relevantie
create table if not exists public.search_term_reviews (
  account_id uuid references public.accounts(id) on delete cascade,
  term text not null,
  status text not null default 'open',      -- open | uitgesloten | relevant
  verdict text,                             -- irrelevant | relevant
  word text,                                -- voorgesteld woord of woordgroep om uit te sluiten
  exact boolean default false,              -- alleen deze zoekterm exact uitsluiten (woord botst met eigen zoekwoord)
  reason text,
  zeker text,                               -- hoog | middel
  source text,                              -- bibliotheek | claude
  campaign_name text,
  clicks numeric, cost numeric,
  first_seen date not null default current_date,
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  updated_at timestamptz default now(),
  primary key (account_id, term)
);
alter table public.search_term_reviews enable row level security;
drop policy if exists p_str_read on public.search_term_reviews;
create policy p_str_read on public.search_term_reviews for select using (public.can_see_account(account_id));
drop policy if exists p_str_write on public.search_term_reviews;
create policy p_str_write on public.search_term_reviews for all using (public.is_team()) with check (public.is_team());
-- Fase 11: verwijzingen naar werkwijzen uit bestaande taken halen
update public.action_cards set sop_ref = null, sop_url = null where sop_ref is not null or sop_url is not null;
alter table public.action_cards drop column if exists sop_ref;
alter table public.action_cards drop column if exists sop_url;


-- Fase 13: werkomgevingen
-- Elk account hoort bij één werkomgeving. Alles wat er nu is gaat naar de omgeving "Brandness".
-- Beheerders (rol admin) zien alle omgevingen. Teamleden zien de omgeving waar ze lid van zijn.
-- Draai dit in één keer in de Supabase SQL editor. Het is veilig om opnieuw te draaien.

-- 1. Tabellen -------------------------------------------------------------------
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  naam text not null,
  kind text not null default 'klant' check (kind in ('brandness','klant')),
  status text not null default 'nieuw' check (status in ('nieuw','actief','achterstand','opgezegd','geblokkeerd')),
  plan text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index if not exists workspace_members_user on public.workspace_members(user_id);

-- Nieuwe rol voor mensen die zich zelf aanmelden
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','team','client','user'));

-- 2. Bestaande data naar de omgeving Brandness ---------------------------------
alter table public.accounts add column if not exists workspace_id uuid references public.workspaces(id) on delete cascade;

do $$
declare ws uuid;
begin
  select id into ws from public.workspaces where kind = 'brandness' limit 1;
  if ws is null then
    insert into public.workspaces (naam, kind, status) values ('Brandness', 'brandness', 'actief') returning id into ws;
  end if;
  update public.accounts set workspace_id = ws where workspace_id is null;
  insert into public.workspace_members (workspace_id, user_id, role)
    select ws, p.id, case when p.role = 'admin' then 'owner' else 'member' end
    from public.profiles p where p.role in ('admin','team')
    on conflict do nothing;
end $$;

alter table public.accounts alter column workspace_id set not null;
create index if not exists accounts_workspace on public.accounts(workspace_id);

-- 3. Wie mag wat ---------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.is_ws_member(w uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace_members where workspace_id = w and user_id = auth.uid());
$$;

-- Zien: beheerder, lid van de omgeving, of een klant die aan dit account is gekoppeld (portaal)
create or replace function public.can_see_account(a uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_platform_admin()
    or exists (select 1 from public.accounts x join public.workspace_members m on m.workspace_id = x.workspace_id
               where x.id = a and m.user_id = auth.uid())
    or exists (select 1 from public.account_members m where m.account_id = a and m.user_id = auth.uid());
$$;

-- Wijzigen: beheerder of lid van de omgeving. Portaalklanten kijken alleen.
create or replace function public.can_edit_account(a uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_platform_admin()
    or exists (select 1 from public.accounts x join public.workspace_members m on m.workspace_id = x.workspace_id
               join public.profiles p on p.id = m.user_id
               where x.id = a and m.user_id = auth.uid() and p.role <> 'client');
$$;

-- 4. Beveiligingsregels opnieuw opbouwen ---------------------------------------
-- Alle tabellen met een account_id: oude regels weg, twee nieuwe erin.
do $$
declare t record; p record;
begin
  for t in
    select c.table_name from information_schema.columns c
    join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'account_id' and c.table_name <> 'account_members'
  loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t.table_name loop
      execute format('drop policy if exists %I on public.%I', p.policyname, t.table_name);
    end loop;
    execute format('alter table public.%I enable row level security', t.table_name);
    execute format('create policy ws_read on public.%I for select using (public.can_see_account(account_id))', t.table_name);
    execute format('create policy ws_write on public.%I for all using (public.can_edit_account(account_id)) with check (public.can_edit_account(account_id))', t.table_name);
  end loop;
end $$;

-- Accounts zelf
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'accounts' loop
    execute format('drop policy if exists %I on public.accounts', p.policyname);
  end loop;
end $$;
create policy ws_read on public.accounts for select using (public.can_see_account(id));
-- Accounts toevoegen alleen door Brandness (of later door de server na een eigen Google koppeling).
-- Anders zou iemand het klant ID van een account onder het Brandness MCC kunnen invullen.
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','team'));
$$;
create policy ws_insert on public.accounts for insert with check (public.is_platform_admin() or (public.is_staff() and public.is_ws_member(workspace_id)));
create policy ws_update on public.accounts for update using (public.can_edit_account(id)) with check (public.is_platform_admin() or public.is_ws_member(workspace_id));
create policy ws_delete on public.accounts for delete using (public.is_platform_admin());

-- Klant ID en omgeving van een account mogen alleen Brandness en de server wijzigen
create or replace function public.guard_account_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_staff()
     and (new.customer_id is distinct from old.customer_id or new.workspace_id is distinct from old.workspace_id) then
    raise exception 'Het klant ID en de omgeving van een account kun je niet zelf wijzigen';
  end if;
  return new;
end $$;
drop trigger if exists guard_account_update on public.accounts;
create trigger guard_account_update before update on public.accounts for each row execute function public.guard_account_update();

-- Omgevingen en leden: zelf lezen, wijzigen alleen via de server
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
drop policy if exists ws_self on public.workspaces;
create policy ws_self on public.workspaces for select using (public.is_platform_admin() or public.is_ws_member(id));
drop policy if exists wm_self on public.workspace_members;
create policy wm_self on public.workspace_members for select using (public.is_platform_admin() or user_id = auth.uid() or public.is_ws_member(workspace_id));

-- 5. Zelf aanmelden: profiel en eigen omgeving direct aanmaken -----------------
-- Alleen als bij het aanmelden "signup" = "self" is meegegeven. De rol komt nooit uit de aanmelding zelf.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare ws uuid; bedrijf text;
begin
  if coalesce(new.raw_user_meta_data->>'signup', '') = 'self' then
    bedrijf := nullif(trim(coalesce(new.raw_user_meta_data->>'bedrijf', '')), '');
    insert into public.profiles (id, email, naam, role)
      values (new.id, new.email, nullif(trim(coalesce(new.raw_user_meta_data->>'naam', '')), ''), 'user')
      on conflict (id) do nothing;
    insert into public.workspaces (naam, kind, status, created_by)
      values (coalesce(bedrijf, new.email), 'klant', 'nieuw', new.id) returning id into ws;
    insert into public.workspace_members (workspace_id, user_id, role) values (ws, new.id, 'owner');
  else
    insert into public.profiles (id, email) values (new.id, new.email) on conflict (id) do nothing;
  end if;
  return new;
end $$;

-- 6. Controle: dit moet 0 opleveren (geen account zonder omgeving)
select count(*) as accounts_zonder_omgeving from public.accounts where workspace_id is null;

-- 7. Akkoord op de voorwaarden vastleggen bij zelf aanmelden
alter table public.profiles add column if not exists terms_accepted_at timestamptz;
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare ws uuid; bedrijf text;
begin
  if coalesce(new.raw_user_meta_data->>'signup', '') = 'self' then
    bedrijf := nullif(trim(coalesce(new.raw_user_meta_data->>'bedrijf', '')), '');
    insert into public.profiles (id, email, naam, role, terms_accepted_at)
      values (new.id, new.email, nullif(trim(coalesce(new.raw_user_meta_data->>'naam', '')), ''), 'user',
              case when new.raw_user_meta_data->>'terms' = 'yes' then now() end)
      on conflict (id) do nothing;
    insert into public.workspaces (naam, kind, status, created_by)
      values (coalesce(bedrijf, new.email), 'klant', 'nieuw', new.id) returning id into ws;
    insert into public.workspace_members (workspace_id, user_id, role) values (ws, new.id, 'owner');
  else
    insert into public.profiles (id, email) values (new.id, new.email) on conflict (id) do nothing;
  end if;
  return new;
end $$;


-- Fase 14: abonnementen met Stripe
-- Draai dit in één keer in de Supabase SQL editor. Het is veilig om opnieuw te draaien.

-- 1. Pakketten, door de beheerder in te stellen ---------------------------------
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  naam text not null,
  ondertitel text,
  budget_limit numeric,                 -- maximaal advertentiebudget per maand, leeg = onbeperkt
  price_month numeric,                  -- prijs per maand bij een maandcontract, excl. btw
  price_year_month numeric,             -- prijs per maand bij een jaarcontract, excl. btw (wordt per jaar gefactureerd)
  features text[] not null default '{}',
  highlight boolean not null default false,  -- "Meest gekozen"
  op_maat boolean not null default false,    -- geen prijs, alleen contact
  active boolean not null default true,
  sort int not null default 0,
  stripe_product_id text,
  stripe_price_month_id text,
  stripe_price_year_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.plans enable row level security;
drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans for select using (auth.uid() is not null);

-- 2. Abonnement per omgeving -----------------------------------------------------
alter table public.workspaces add column if not exists plan_id uuid references public.plans(id) on delete set null;
alter table public.workspaces add column if not exists billing_interval text check (billing_interval in ('month','year'));
alter table public.workspaces add column if not exists stripe_customer_id text;
alter table public.workspaces add column if not exists stripe_subscription_id text;
alter table public.workspaces add column if not exists current_period_end timestamptz;
alter table public.workspaces add column if not exists cancel_at_period_end boolean not null default false;
-- Budgetcontrole: sinds wanneer boven de grens, en de besteding bij de laatste meting
alter table public.workspaces add column if not exists over_budget_since timestamptz;
alter table public.workspaces add column if not exists spend30 numeric;
alter table public.workspaces add column if not exists spend_checked_at timestamptz;
create unique index if not exists workspaces_stripe_sub on public.workspaces(stripe_subscription_id) where stripe_subscription_id is not null;

-- 3. Stripe berichten maar één keer verwerken -----------------------------------
create table if not exists public.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;


-- Fase 15: de Google koppeling onthoudt bij welke OAuth client hij hoort.
-- Een andere deployment met een andere client kan de koppeling dan niet meer als verbroken markeren.
alter table public.google_connection add column if not exists client_id text;
