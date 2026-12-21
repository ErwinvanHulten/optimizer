# Optimizer (werknaam)

Google Ads optimalisatiemotor van Brandness.

## Fase 1
Accounts (intern via MCC, extern via uitnodiging), nachtelijke sync, prestatie detectoren, actiekaarten, logboek, doelstelling per klant, koppeling Google Ads via Instellingen.

## Fase 2
- 15 standaard checks op instellingen: apps uitsluiten, plaatsingslijst, merkuitsluiting en merkaandeel PMax, merkcampagne en merk uitsluitingen,
  Display Netwerk op zoeken, zoekpartners, locatie optie, PMax asset automatisering, AI Max, advertentierotatie, extensies, biedstatus en leerfase,
  automatisch toegepaste aanbevelingen, Merchant Center afkeuringen
- Zoektermen via N-gram analyse (woordgroep, lijst "Niet converterend (N-gram)") volgens PPC OS
- Maandelijkse checklist per account voor wat de API niet kan zien
- Claude laag (ANTHROPIC_API_KEY): volgorde, toelichting, vervolgstappen en "Vandaag eerst" per account. Optioneel de PPC OS MCP via PPCOS_MCP_URL
- Automatische meting 14 dagen na een doorgevoerde wijziging
- Elke kaart linkt naar het PPC OS document (lib/methodiek.ts)

Drempels: RULES in lib/detectors/index.ts. Standaard checks: lib/detectors/settings.ts.
