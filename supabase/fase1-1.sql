-- Fase 1.1: Google Ads koppeling via de app. Draai dit eenmalig in de SQL Editor.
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
