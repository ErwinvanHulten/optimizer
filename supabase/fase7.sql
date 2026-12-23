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
