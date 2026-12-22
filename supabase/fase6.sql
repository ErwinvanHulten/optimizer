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
