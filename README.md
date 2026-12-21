# Optimizer (werknaam) · fase 1

Google Ads optimalisatiemotor van Brandness. Eén motor, straks twee voorkanten (team en klant).

## Wat fase 1 doet
- Accounts toevoegen: intern (onder het MCC) of extern (MCC uitnodiging die de klant accepteert)
- Nachtelijke sync via de Google Ads API (cron elk uur van 01:00 tot 05:00 UTC, 8 accounts per keer)
- Zeven detectoren met vaste regels uit de PPC OS SOP's: budget herverdelen, zoektermen zonder conversie,
  tROAS/tCPA afwijking, te veel primaire conversieacties, conversiemeting valt weg, campagne zonder vertoningen, maandbudget pacing
- Actiekaarten met exacte wijziging, SOP verwijzing, geschatte impact en zekerheid; afvinken of afwijzen
- Logboek met baseline voor meting na 14 dagen
- Doelstelling per klant (marge, budget, target ROAS, target CPA)

Drempels staan bovenin `lib/detectors/index.ts` (RULES).

## Lokaal
cp .env.example .env.local, vul in, dan `npm install` en `npm run dev`.
