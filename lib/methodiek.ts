// Per check: de kern en de vervolgstappen, in eigen woorden.
// Groep bepaalt de volgorde: eerst meting, dan instellingen, dan structuur en zoektermen, dan budget en biedingen.
export type Tier = 'auto' | 'akkoord' | 'handmatig';
export type Methodiek = { kern: string; stappen: string[]; groep: number };

export const METHODIEK: Record<string, Methodiek> = {
  tracking_drop: { groep: 0, kern: 'Er komen geen conversies meer binnen terwijl dit account normaal wel converteert. Zolang de meting niet klopt, stuurt Smart Bidding blind.',
    stappen: ['Kijk bij Doelen of de primaire conversieacties nog op Actief staan.', 'Doe zelf een testbestelling of testaanvraag en kijk in Tag Assistant of de tag afgaat.', 'Ga na wat er recent op de site is veranderd: checkout, cookiebanner, consent mode of een update van het thema.', 'Wijzig geen biedingen of budgetten tot de meting weer werkt.'] },
  no_impressions: { groep: 0, kern: 'Deze campagne krijgt ineens geen vertoningen meer. Elke dag stilstand kost omzet, dus eerst de oorzaak vinden.',
    stappen: ['Kijk naar de status van de campagne en de advertenties: afgekeurd, beperkt of gepauzeerd.', 'Controleer de betaalgegevens en het accountbudget.', 'Bij Shopping of PMax: bekijk de diagnose en de feed in Merchant Center.'] },
  primary_conversions: { groep: 0, kern: 'Smart Bidding stuurt op alles wat primair staat. Daar hoort alleen het echte doel in: een aankoop, een lead of een telefoontje.',
    stappen: ['Zet bij Doelen per primaire actie op een rij of het een einddoel of een tussenstap is.', 'Zet tussenstappen zoals winkelwagen, nieuwsbrief of paginaweergave op secundair, net als dubbele metingen (GA4 naast de Google Ads tag).', 'Na deze wijziging gaat de biedstrategie opnieuw leren. Doe het dus niet vlak voor een drukke periode.'] },
  merchant_disapproved: { groep: 0, kern: 'Afgekeurde producten komen niet in Shopping en PMax terecht, ook niet als ze goed verkopen.',
    stappen: ['Download in Merchant Center bij Diagnose het overzicht van de problemen per product.', 'Ontbreekt de GTIN? Vul hem aan via de leverancier. Alleen bij eigen of maatwerkproducten zet je identifier_exists op false.', 'Kloppen prijs of voorraad niet? Laat de feed vaker ophalen en zet automatische itemupdates aan.', 'Los het op in de webshop of in Channable, niet met losse aanpassingen in Merchant Center.'] },

  rsa_weak: { groep: 2, kern: 'Een advertentie met een zwakke sterkte wordt minder vaak getoond en betaalt meer per klik.',
    stappen: ['Laat bij Teksten een nieuwe advertentie schrijven op basis van de website.', 'Loop elke kop na: staat de claim echt op de site?', 'Plaats de nieuwe advertentie. De oude gaat op pauze, zodat er één advertentie per groep overblijft.'] },
  lists_unlinked: { groep: 1, kern: 'Een uitsluitingslijst doet alleen iets bij de campagnes waaraan hij gekoppeld is. Deze campagnes vallen erbuiten.',
    stappen: ['Koppel de lijsten Irrelevant en N-gram aan alle zoek, Shopping en PMax campagnes.', 'Koppel de lijst Merk alleen aan zoekcampagnes zonder merk, nooit aan de merkcampagne.', 'Controleer bij elke nieuwe campagne of de lijsten er direct aan hangen.'] },
  keyword_pause: { groep: 2, kern: 'Dit zoekwoord heeft genoeg kansen gehad: veel klikken, flink wat geld en geen enkele conversie.',
    stappen: ['Kijk eerst naar de kwaliteitsscore. Ligt die onder 5, probeer dan eerst een betere advertentie of landingspagina.', 'Bekijk welke zoektermen erachter zitten: zoeken mensen hier echt om te kopen?', 'Is er niets meer te verbeteren, pauzeer het zoekwoord dan. Het budget gaat dan naar zoekwoorden die wel opleveren.'] },
  term_promote: { groep: 2, kern: 'Deze zoekterm levert al conversies op. Als exact zoekwoord heb je er meer grip op.',
    stappen: ['Voeg hem toe als exact zoekwoord in de advertentiegroep waar hij al converteerde.', 'Kijk of de advertentie en de landingspagina goed bij de zoekterm passen.', 'Sluit hem niet uit in PMax: een exact zoekwoord in een zoekcampagne gaat daar al voor.'] },
  negative_conflict: { groep: 2, kern: 'Een uitsluiting blokkeert hier een eigen zoekwoord. Dat zoekwoord wordt dus nooit getoond, zonder dat het opvalt.',
    stappen: ['Kies per geval wat belangrijker is: het zoekwoord of de uitsluiting.', 'Maak een te brede uitsluiting liever specifieker (woordgroep of exact) dan dat je hem weghaalt.', 'Let op bij gedeelde lijsten: een wijziging geldt voor alle gekoppelde campagnes.'] },
  product_waste: { groep: 2, kern: 'Een handvol producten slokt hier een groot deel van het budget op zonder te verkopen.',
    stappen: ['Geef deze producten in Channable of via de productfeed van de Optimizer een eigen label.', 'Sluit dat label uit in Shopping en in de productgroepen van PMax, of zet ze apart met een strenger doel.', 'Kijk na 30 dagen opnieuw en haal producten terug die alsnog gaan verkopen.'] },

  merchant_not_advertised: { groep: 2, kern: 'Deze producten zijn goedgekeurd maar zitten in geen enkele campagne. Soms is dat een bewuste keuze, vaak niet.',
    stappen: ['Leg de lijst naast de bestsellers en de voorraad.', 'Bewust weggelaten, bijvoorbeeld uitverkocht of te weinig marge? Dan is het goed zo.', 'Niet bewust? Kijk in Shopping naar uitgesloten productgroepen en in PMax naar de productgroepen per assetgroep.', 'Werk met labels in de feed, dan komen nieuwe producten vanzelf in de juiste campagne.'] },
  funnel_leak: { groep: 0, kern: 'Bezoekers waarvoor al betaald is, haken af in de winkelwagen of de checkout. Elke verbetering hier levert direct meer op.',
    stappen: ['Loop zelf de bestelling door tot de bedankpagina, op je telefoon.', 'Let op de bekende afhakers: een verplicht account, verzendkosten die pas aan het eind verschijnen, te weinig betaalmethodes of een trage pagina.', 'Is er nog geen mail voor een verlaten winkelwagen? Zet die aan.', 'Vergelijk na twee weken met de cijfers van nu.'] },
  irrelevant_starter: { groep: 1, kern: 'Een vaste lijst met woorden waarop dit bedrijf nooit gevonden wil worden. Wel eerst controleren of ze echt niet passen.',
    stappen: ['Loop de woorden door. Doet dit bedrijf toch iets met verhuur, tweedehands of vacatures? Vink het woord dan uit.', 'Voeg enkelvoud, meervoud en veelgemaakte typfouten toe, want een uitsluiting vangt geen varianten.', 'Koppel de lijst aan alle zoek, Shopping en PMax campagnes.'] },

  apps_not_excluded: { groep: 1, kern: 'Advertenties in mobiele apps leveren vrijwel nooit iets op. Sluit ze uit op accountniveau, want alleen dan geldt het ook voor PMax.',
    stappen: ['Ga naar de uitsluitingen op accountniveau en sluit alle appcategorieën uit.', 'Alleen bij een campagne voor app installaties laat je ze aan.', 'Kijk na een week bij PMax waar de advertenties zijn getoond en of er nog apps tussen staan.'] },
  no_placement_exclusions: { groep: 1, kern: 'Zonder lijst met uitgesloten plaatsingen komen advertenties ook op waardeloze sites terecht, ook via PMax.',
    stappen: ['Maak in de gedeelde bibliotheek een lijst met uitgesloten plaatsingen.', 'Begin met geparkeerde domeinen, sites die alleen voor advertenties bestaan en domeinen als .click, .bid en .win.', 'Koppel de lijst op accountniveau en vul hem elke maand aan vanuit het plaatsingsrapport.'] },
  pmax_brand_exclusion: { groep: 1, kern: 'PMax pikt graag merkverkeer mee dat je ook goedkoop via de merkcampagne krijgt. Dat maakt PMax beter dan hij is.',
    stappen: ['Stel per PMax campagne merkuitsluitingen in met je eigen merk en de varianten.', 'Laat de optie uit die Shopping toch toestaat op uitgesloten merken.', 'Merkuitsluitingen missen typfouten en afkortingen. Vul aan met een lijst met merkwoorden als uitsluiting.', 'Zorg dat er een merkcampagne is die dit verkeer opvangt.'] },
  pmax_brand_share: { groep: 1, kern: 'Een groot deel van de vertoningen van PMax komt van zoekopdrachten op je eigen merk. De resultaten zien er daardoor beter uit dan ze zijn.',
    stappen: ['Bekijk bij PMax onder Inzichten de zoekcategorieën met je merk.', 'Vul de merkuitsluiting aan met nieuwe varianten en typfouten.', 'Vergelijk de prijs per klik op je merk in PMax met die in de merkcampagne. Is die in PMax hoger, dan betaal je te veel.'] },
  brand_campaign_missing: { groep: 1, kern: 'Zonder eigen merkcampagne lopen merkzoekopdrachten door de andere campagnes heen en zijn hun cijfers niet zuiver.',
    stappen: ['Maak een merkcampagne met de merknaam, merk plus product en veelgemaakte typfouten.', 'Koppel de lijst Merk aan alle zoekcampagnes zonder merk.', 'Kijk in de zoektermen van die campagnes of er nog merkverkeer tussen zit.'] },
  display_on_search: { groep: 1, kern: 'Deze zoekcampagne toont ook advertenties op het Display Netwerk. Dat verkeer is van veel lagere kwaliteit.',
    stappen: ['Vink in de campagne instellingen bij Netwerken het Display Netwerk uit.', 'Wil je toch display, maak dan een aparte Demand Gen of Display campagne met eigen doelen.'] },
  geo_presence: { groep: 1, kern: 'Met Aanwezigheid of interesse zie je ook mensen die buiten je gebied zitten en er alleen naar zoeken. Voor een webshop is dat zelden de bedoeling.',
    stappen: ['Zet bij Locaties de optie op Aanwezigheid.', 'Een locatiewijziging kan even onrust geven. Wijzig in dezelfde periode geen biedingen of budgetten.'] },
  pmax_asset_automation: { groep: 1, kern: 'Google kan zelf teksten herschrijven, URLs kiezen en beelden aanpassen in PMax. Daarmee verlies je controle over wat de klant ziet.',
    stappen: ['Zet bij Asset optimalisatie alles uit, tenzij er bewust voor gekozen is.', 'Staat tekstaanpassing bewust aan? Leg dan in de tekstrichtlijnen vast welke woorden niet mogen.', 'Kijk in het assetrapport welke assets Google zelf heeft gemaakt.'] },
  ai_max: { groep: 1, kern: 'AI Max zoekt zelf naar nieuwe zoekopdrachten en landingspagina\'s. Zonder grenzen gaat dat snel de verkeerde kant op.',
    stappen: ['Zet merkzoekopdrachten op "alleen zonder merk" of op een vaste lijst, nooit op alles.', 'Zet URL uitbreiding alleen aan met uitgesloten URLs of een paginafeed.', 'Loop de eerste weken elke week de zoektermen met de getoonde kop en pagina na.'] },
  auto_applied: { groep: 1, kern: 'Google voert hier aanbevelingen automatisch door. Die zijn vooral goed voor Google, niet altijd voor de winst van de klant.',
    stappen: ['Zet bij Aanbevelingen het automatisch toepassen uit, alleen geoptimaliseerde advertentierotatie mag aan blijven.', 'Filter de wijzigingsgeschiedenis op automatisch toegepaste aanbevelingen en draai terug wat niet past.'] },

  ngram_waste: { groep: 2, kern: 'Deze woordcombinatie kost over meerdere zoektermen samen geld zonder iets op te leveren. Eén losse zoekterm zegt weinig, een patroon wel.',
    stappen: ['Kijk naar de zoektermen achter de combinatie. Zit er een tussen die wel converteert, sluit dan niet uit.', 'Zet de combinatie als woordgroep in de lijst N-gram.', 'Koppel die lijst aan alle campagnes waar het patroon voorkomt.', 'Loop de lijst eens per jaar na.'] },
  search_partners: { groep: 2, kern: 'Het verkeer via zoekpartners haalt hier het doel niet.',
    stappen: ['Bekijk de campagne per netwerk en vergelijk ROAS of CPA van zoekpartners met Google zelf.', 'Zit het onder het doel, zet Google zoekpartners dan uit bij Netwerken.'] },
  extensions: { groep: 2, kern: 'Te weinig sitelinks en callouts. Meer extensies maken de advertentie groter en geven de klant meer redenen om te klikken.',
    stappen: ['Voeg sitelinks toe naar de belangrijkste categorieën en servicepagina\'s.', 'Voeg callouts toe met concrete voordelen die op de site staan, zoals levering, retour en advies.', 'Voeg gestructureerde fragmenten toe voor merken, typen of diensten.'] },
  ad_rotation: { groep: 2, kern: 'De advertenties worden gelijk verdeeld getoond in plaats van de beste het vaakst.',
    stappen: ['Zet bij de advertentiegroep de advertentierotatie op Optimaliseren, tenzij er een test loopt.'] },

  budget_reallocation: { groep: 3, kern: 'De ene campagne maakt verlies, de andere winst en loopt tegen zijn budget aan. Schuif budget van verlies naar winst.',
    stappen: ['Ruim eerst de zoektermen en uitsluitingen op bij de campagne die budget inlevert.', 'Haal daar hooguit een kwart van het budget weg en verhoog de ontvanger met hooguit 30%.', 'Laat beide campagnes daarna twee weken met rust en kijk dan naar het resultaat.'] },
  budget_raise: { groep: 3, kern: 'Deze campagne maakt winst maar mist vertoningen door een te klein budget.',
    stappen: ['Bespreek extra budget met de klant en laat zien wat het naar verwachting oplevert.', 'Verhoog het dagbudget met hooguit 20 tot 30% per keer.', 'Laat de campagne twee weken met rust en kijk of hij boven break-even blijft.'] },
  bidding_value: { groep: 3, kern: 'Deze webshop biedt op het aantal verkopen. Elke verkoop telt dan even zwaar, of het nu om € 10 of € 500 gaat.',
    stappen: ['Controleer dat de aankoop met de juiste orderwaarde wordt gemeten.', 'Zet de campagne op Maximale conversiewaarde, eerst zonder doel.', 'Stel na 2 tot 4 weken een doel ROAS in rond wat de campagne haalt en werk daarna stap voor stap naar break-even.'] },
  target_gap: { groep: 3, kern: 'Het doel en wat de campagne werkelijk haalt, liggen te ver uit elkaar. Het doel stuurt dan niet meer goed.',
    stappen: ['Controleer dat de campagne niet leert en de laatste 14 dagen niet is aangepast.', 'Pas het doel aan met hooguit 10% per keer.', 'Wacht minimaal 14 dagen voordat je opnieuw bijstuurt.'] },
  pacing_info: { groep: 3, kern: 'Het maandbudget wordt niet opgemaakt, maar er is geen campagne die winstgevend meer budget kan gebruiken.',
    stappen: ['Leg de klant uit dat het budget bewust niet helemaal wordt uitgegeven.', 'Kijk of een iets ruimer doel ROAS bij winstgevende campagnes meer volume geeft.', 'Denk aan extra producten, zoekwoorden of een nieuwe campagne om het budget nuttig te besteden.'] },
  pacing: { groep: 3, kern: 'Het maandbudget loopt niet op schema. Google mag op een dag tot 2x het dagbudget uitgeven, over een maand nooit meer dan 30,4x.',
    stappen: ['Reken uit wat er per dag over is: het resterende maandbudget gedeeld door de resterende dagen.', 'Rem eerst campagnes af die onder break-even zitten, geef alleen extra aan campagnes die winst maken en tegen hun budget aanlopen.', 'Wijzig een budget hooguit 15% per keer.'] },
  bidding_status: { groep: 3, kern: 'De biedstrategie staat op Beperkt of Verkeerd ingesteld, of leert al langer dan te verklaren is.',
    stappen: ['Open de biedstrategie en lees wat Google als reden geeft.', 'Verkeerd ingesteld? Los de genoemde oorzaak op, zoals de conversieacties, een gedeeld budget of het type strategie.', 'Leert hij al lang? Wijzig niets meer, kijk of er genoeg conversies zijn en voeg eventueel campagnes samen.'] }
};

export const methodiekFor = (detector: string): Methodiek | undefined => METHODIEK[detector];

// Welke kaarten de app zelf kan doorvoeren, en op welk niveau
export type ActionKey = 'apps' | 'display_off' | 'ngram' | 'brand_negatives' | 'geo' | 'pmax_automation' | 'rotation'
  | 'budget_shift' | 'troas' | 'tcpa' | 'partners_off' | 'conversions' | 'irrelevant' | 'term_exclude'
  | 'link_lists' | 'pacing' | 'add_keywords' | 'pause_keywords' | 'remove_conflicts'
  | 'create_rsa' | 'create_sitelinks' | 'create_callouts' | 'create_campaign';

export const ACTION_INFO: Record<ActionKey, { label: string; tier: Tier }> = {
  apps: { label: 'Mobiele apps uitsluiten', tier: 'auto' },
  display_off: { label: 'Display Netwerk uit op zoekcampagnes', tier: 'auto' },
  ngram: { label: 'N-gram uitsluitingen toevoegen', tier: 'auto' },
  brand_negatives: { label: 'Merk uitsluiten in niet merk campagnes', tier: 'auto' },
  geo: { label: 'Locatie op Aanwezigheid', tier: 'auto' },
  pmax_automation: { label: 'PMax asset automatisering uit', tier: 'auto' },
  rotation: { label: 'Advertentierotatie op Optimaliseren', tier: 'auto' },
  budget_shift: { label: 'Budget verschuiven', tier: 'akkoord' },
  troas: { label: 'tROAS aanpassen', tier: 'akkoord' },
  tcpa: { label: 'tCPA aanpassen', tier: 'akkoord' },
  partners_off: { label: 'Zoekpartners uit', tier: 'akkoord' },
  conversions: { label: 'Conversieactie naar secundair', tier: 'akkoord' },
  irrelevant: { label: 'Irrelevante woorden uitsluiten', tier: 'akkoord' },
  term_exclude: { label: 'Irrelevante zoektermen met hoge zekerheid uitsluiten', tier: 'auto' },
  link_lists: { label: 'Uitsluitingslijsten koppelen aan nieuwe campagnes', tier: 'auto' },
  pacing: { label: 'Budget pacing richting maandbudget', tier: 'auto' },
  add_keywords: { label: 'Converterende zoektermen als zoekwoord', tier: 'akkoord' },
  pause_keywords: { label: 'Zoekwoorden zonder conversie pauzeren', tier: 'akkoord' },
  remove_conflicts: { label: 'Blokkerende uitsluitingen weghalen', tier: 'akkoord' },
  create_rsa: { label: 'Nieuwe advertentie plaatsen', tier: 'akkoord' },
  create_sitelinks: { label: 'Sitelinks plaatsen', tier: 'akkoord' },
  create_callouts: { label: 'Callouts plaatsen', tier: 'akkoord' },
  create_campaign: { label: 'Nieuwe zoekcampagne klaarzetten', tier: 'akkoord' }
};

// Regels die alleen draaien als ze per klant expliciet zijn aangezet (standaard uit)
export const OPT_IN: string[] = ['pacing', 'targets', 'profit_budget', 'term_exclude'];
export function autoOn(key: string, prefs: { action_key: string; enabled: boolean }[] | null | undefined) {
  const row = (prefs ?? []).find((p) => p.action_key === key);
  return OPT_IN.includes(key) ? !!row?.enabled : row ? row.enabled : true;
}

export function actionKeyFor(card: { detector: string; fingerprint: string; change?: any }): ActionKey | null {
  switch (card.detector) {
    case 'apps_not_excluded': return 'apps';
    case 'display_on_search': return 'display_off';
    case 'ngram_waste': return 'ngram';
    case 'brand_campaign_missing': return card.fingerprint === 'settings:brand_negatives' ? 'brand_negatives' : null;
    case 'geo_presence': return 'geo';
    case 'pmax_asset_automation': return 'pmax_automation';
    case 'ad_rotation': return 'rotation';
    case 'budget_reallocation': return 'budget_shift';
    case 'target_gap': return card.change?.type === 'tcpa' ? 'tcpa' : 'troas';
    case 'search_partners': return 'partners_off';
    case 'primary_conversions': return (card.change?.suspects?.length ?? 0) > 0 ? 'conversions' : null;
    case 'lists_unlinked': return 'link_lists';
    case 'pacing': return 'pacing';
    case 'term_promote': return 'add_keywords';
    case 'keyword_pause': return 'pause_keywords';
    case 'negative_conflict': return 'remove_conflicts';
    default: return null;
  }
}

const CONF: Record<string, number> = { hoog: 1, middel: 0.7, laag: 0.4 };
const PRIO: Record<string, number> = { kritiek: 0, hoog: 1, middel: 2, laag: 3 };

// Vaste volgorde: kritiek eerst, dan groep (meting > instellingen > structuur > biedingen), dan prioriteit, dan impact x zekerheid
export function orderCards<T extends { prio: string; detector: string; impact_value: number | string | null; confidence: string | null }>(cards: T[]): T[] {
  return [...cards].sort((a, b) => {
    const ka = a.prio === 'kritiek' ? 0 : 1, kb = b.prio === 'kritiek' ? 0 : 1;
    if (ka !== kb) return ka - kb;
    const ga = METHODIEK[a.detector]?.groep ?? 9, gb = METHODIEK[b.detector]?.groep ?? 9;
    if (ga !== gb) return ga - gb;
    if (PRIO[a.prio] !== PRIO[b.prio]) return PRIO[a.prio] - PRIO[b.prio];
    return Number(b.impact_value || 0) * (CONF[b.confidence ?? 'middel'] ?? 0.7) - Number(a.impact_value || 0) * (CONF[a.confidence ?? 'middel'] ?? 0.7);
  });
}

// Basis op orde: wat op dag 1 van de onboarding goed moet staan
export const BASIS_AUTO: ActionKey[] = ['apps', 'display_off', 'geo', 'pmax_automation', 'rotation', 'brand_negatives'];
export const BASIS_MANUAL: { detector: string; fingerprint?: string }[] = [
  { detector: 'no_placement_exclusions' }, { detector: 'auto_applied' }, { detector: 'extensions' },
  { detector: 'pmax_brand_exclusion' }, { detector: 'brand_campaign_missing', fingerprint: 'settings:brand_campaign' }
];
export function basisKind(card: { detector: string; fingerprint: string; change?: any }): 'auto' | 'manual' | null {
  const k = actionKeyFor(card);
  if (k && BASIS_AUTO.includes(k)) return 'auto';
  if (BASIS_MANUAL.some((m) => m.detector === card.detector && (!m.fingerprint || m.fingerprint === card.fingerprint))) return 'manual';
  return null;
}
export const BASIS_LABELS: Record<string, { label: string; uitleg: string }> = {
  apps: { label: 'Mobiele apps uitsluiten', uitleg: 'Alle app categorieën uitsluiten op accountniveau, zodat er geen budget naar apps en games gaat.' },
  display_off: { label: 'Display Netwerk uit op zoekcampagnes', uitleg: 'Zoekcampagnes alleen in Google zoeken laten draaien.' },
  geo: { label: 'Locatie op Aanwezigheid', uitleg: 'Alleen mensen die echt in je doelgebied zijn, niet mensen die er interesse in tonen.' },
  pmax_automation: { label: 'PMax asset automatisering uit', uitleg: 'Google mag niet zelf teksten en beelden verzinnen of URL\'s uitbreiden.' },
  rotation: { label: 'Advertentierotatie op Optimaliseren', uitleg: 'Google toont de advertenties die het beste werken vaker.' },
  brand_negatives: { label: 'Merkuitsluitingen in niet merk campagnes', uitleg: 'Merkzoekopdrachten gaan naar de merkcampagne, zodat de cijfers zuiver blijven.' }
};
