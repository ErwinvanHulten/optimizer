# Optimizer (werknaam)

Google Ads optimalisatiemotor van Brandness.

## Fase 1
Accounts (intern via MCC, extern via uitnodiging), nachtelijke sync, prestatie detectoren, actiekaarten, logboek, doelstelling per klant, koppeling Google Ads via Instellingen.

## Fase 2
- 15 standaard checks op instellingen: apps uitsluiten, plaatsingslijst, merkuitsluiting en merkaandeel PMax, merkcampagne en merk uitsluitingen,
  Display Netwerk op zoeken, zoekpartners, locatie optie, PMax asset automatisering, AI Max, advertentierotatie, extensies, biedstatus en leerfase,
  automatisch toegepaste aanbevelingen, Merchant Center afkeuringen
- Zoektermen via N-gram analyse (woordgroep, lijst "Niet converterend (N-gram)")
- Maandelijkse checklist per account voor wat de API niet kan zien
- Claude als schrijflaag (ANTHROPIC_API_KEY): bedrijfsprofiel, advertenties, extensies, campagneplan en beoordeling van zoektermen
- Automatische meting 14 dagen na een doorgevoerde wijziging
- Elke kaart heeft een kern en vervolgstappen in eigen woorden (lib/methodiek.ts)

Drempels: RULES in lib/detectors/index.ts. Standaard checks: lib/detectors/settings.ts.
