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
