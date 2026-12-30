-- Fase 15: de Google koppeling onthoudt bij welke OAuth client hij hoort.
-- Een andere deployment met een andere client kan de koppeling dan niet meer als verbroken markeren.
alter table public.google_connection add column if not exists client_id text;
