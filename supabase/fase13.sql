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
