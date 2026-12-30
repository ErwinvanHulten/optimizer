-- Fase 16 (eenmalig, optioneel): uitsluitingen uit de zoektermbeoordeling van deze maand alsnog meetellen
-- bij "Verspilling geblokkeerd". Veilig om opnieuw te draaien: alleen meldingen zonder bedrag worden ingevuld.
update public.events e
set amount = sub.amt
from (
  select c.account_id, c.applied_at,
         (select coalesce(sum((c.details->'costs'->>a)::numeric), 0)
            from jsonb_array_elements_text(coalesce(c.details->'added', '[]'::jsonb)) a) as amt
  from public.changelog c
  where c.action_type = 'irrelevant'
    and c.applied_at >= date_trunc('month', now())
    and c.details ? 'costs'
) sub
where e.account_id = sub.account_id
  and e.amount is null
  and e.kind in ('auto', 'doorgevoerd')
  and abs(extract(epoch from (e.created_at - sub.applied_at))) < 60
  and sub.amt > 0;
