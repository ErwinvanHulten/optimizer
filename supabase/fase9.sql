-- Fase 9: bedrijfsprofiel in zes invalshoeken
alter table public.account_profile add column if not exists angles jsonb default '{}';
alter table public.account_profile add column if not exists gaps jsonb default '[]';
