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
