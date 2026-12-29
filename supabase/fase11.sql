-- Fase 11: verwijzingen naar werkwijzen uit bestaande taken halen
update public.action_cards set sop_ref = null, sop_url = null where sop_ref is not null or sop_url is not null;
alter table public.action_cards drop column if exists sop_ref;
alter table public.action_cards drop column if exists sop_url;
