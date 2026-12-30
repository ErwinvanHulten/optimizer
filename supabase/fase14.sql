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
