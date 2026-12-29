// Methodiek per check: PPC OS document, kern en vervolgstappen.
// Alle teksten zijn eigen samenvattingen op basis van de PPC OS knowledge base, geen kopie.
// Groep bepaalt de volgorde: eerst meting, dan instellingen, dan structuur en zoektermen, dan budget en biedingen.
export type Tier = 'auto' | 'akkoord' | 'handmatig';
export type Methodiek = { sop: string; url: string; kern: string; stappen: string[]; groep: number };

const B = 'https://os.ppcmastery.com';

export const METHODIEK: Record<string, Methodiek> = {
  tracking_drop: { groep: 0, sop: 'SOP Run a Daily Account Health Check', url: `${B}/sops/sop-run-a-daily-account-health-check`,
    kern: 'Nul conversies bij een account dat normaal converteert is altijd urgent.',
    stappen: ['Doelen > Overzicht: staan alle primaire conversieacties op Actief?', 'Plaats een testbestelling of testaanvraag en controleer of de tag afgaat (Tag Assistant of GTM voorbeeld).', 'Controleer consent mode en recente wijzigingen aan de site, checkout of cookiebanner.', 'Geen bod of budgetwijzigingen tot de meting weer klopt.'] },
  no_impressions: { groep: 0, sop: 'SOP Run a Daily Account Health Check', url: `${B}/sops/sop-run-a-daily-account-health-check`,
    kern: 'Een campagne die stilvalt kost omzet: oorzaak zoeken voor er iets anders gebeurt.',
    stappen: ['Bekijk de status van de campagne en de advertenties (afgekeurd, beperkt).', 'Controleer facturering en het account budget.', 'Bij Shopping of PMax: Merchant Center diagnose en feedstatus nalopen.'] },
  primary_conversions: { groep: 0, sop: 'Conversion Action Reference', url: `${B}/references/conversion-action-reference`,
    kern: 'Alleen macro conversies (aankoop, lead, belletje) primair. Micro conversies en dubbele metingen secundair.',
    stappen: ['Doelen > Overzicht: noteer per primaire actie of het een macro of micro conversie is.', 'Zet micro conversies (winkelwagen, nieuwsbrief, paginaweergave) en dubbele metingen (GA4 naast Google Ads tag) op secundair.', 'Let op: bij een wisseling van primaire acties gaat de biedstrategie opnieuw leren. Plan dit niet vlak voor een piekperiode.'] },
  merchant_disapproved: { groep: 0, sop: 'Merchant Center Reference', url: `${B}/references/merchant-center-reference`,
    kern: 'Afgekeurde producten doen niet mee in Shopping en PMax.',
    stappen: ['Merchant Center > Diagnose > Problemen met items: download het rapport.', 'Ontbrekende GTIN: aanvullen vanuit verpakking of fabrikant. Alleen bij maatwerk producten identifier_exists op false.', 'Prijs of voorraad wijkt af: feed vaker laten ophalen en automatische itemupdates aanzetten.', 'Los het op in de bron of via een aanvullende feed (Channable), niet met losse handmatige aanpassingen.'] },

  rsa_weak: { groep: 2, sop: 'SOP Write Compelling RSAs', url: `${B}/sops/sop-write-compelling-rsas`,
    kern: 'Een advertentie met zwakke sterkte krijgt minder vertoningen en betaalt meer per klik.',
    stappen: ['Open de tab Teksten en laat Claude een nieuwe advertentie schrijven op basis van de website.', 'Controleer elke kop en de bron eronder: alleen claims die op de site staan.', 'Plaats de nieuwe advertentie; de oude gaat op pauze, zodat er één advertentie per groep blijft.'] },
  lists_unlinked: { groep: 1, sop: 'SOP Build Search Campaign Structure', url: `${B}/sops/sop-build-search-campaign-structure`,
    kern: 'Gedeelde uitsluitingslijsten werken alleen voor campagnes die eraan gekoppeld zijn.',
    stappen: ['Koppel Irrelevant en N-gram aan alle zoek, Shopping en PMax campagnes.', 'Koppel de merklijst alleen aan niet merk zoekcampagnes, nooit aan de merkcampagne.', 'Check bij elke nieuwe campagne of de koppelingen er direct op staan.'] },
  keyword_pause: { groep: 2, sop: 'Keyword Performance Analysis Mental Model', url: `${B}/mental-models/keyword-performance-analysis-mental-model`,
    kern: 'Pas na 100 klikken en 2x de target CPA zonder conversie is een zoekwoord echt mislukt. Daarvoor is het ruis.',
    stappen: ['Kijk naar de kwaliteitsscore: onder 5 eerst advertentie en landingspagina verbeteren.', 'Bekijk de zoektermen achter het zoekwoord: is de intentie wel koopintentie?', 'Is er geen verbeterpad, pauzeer het zoekwoord en laat het budget naar zoekwoorden die wel converteren.'] },
  term_promote: { groep: 2, sop: 'SOP Analyze Search Term Reports', url: `${B}/sops/sop-analyze-search-term-reports`,
    kern: 'Zoektermen die bewezen converteren, horen als exact zoekwoord in het account.',
    stappen: ['Voeg de term toe als exact zoekwoord in de advertentiegroep waar hij al converteerde.', 'Check of de advertentietekst en landingspagina aansluiten bij de term.', 'Zet de term niet als uitsluiting in PMax: exact in Search heeft al voorrang.'] },
  negative_conflict: { groep: 2, sop: 'Negative Keyword Reference', url: `${B}/references/negative-keyword-reference`,
    kern: 'Een uitsluiting die een eigen zoekwoord raakt, zet dat zoekwoord stil zonder dat iemand het ziet.',
    stappen: ['Bepaal per conflict wat zwaarder weegt: het zoekwoord of de uitsluiting.', 'Maak een te brede uitsluiting specifieker (woordgroep of exact) in plaats van hem weg te halen.', 'Let op bij gedeelde lijsten: weghalen geldt voor alle gekoppelde campagnes.'] },
  product_waste: { groep: 2, sop: 'Shopping Campaign Health Checklist', url: `${B}/checklists/shopping-campaign-health-checklist`,
    kern: 'Een paar producten kunnen het grootste deel van de verspilling in Shopping en PMax veroorzaken.',
    stappen: ['Maak in Channable een regel die deze producten een custom label geeft, bijvoorbeeld "geen rendement".', 'Sluit dat label uit in Shopping en in de listing groups van PMax, of zet ze in een aparte campagne met een hoger target.', 'Kijk na 30 dagen opnieuw: producten die gaan verkopen, haal je terug.'] },

  merchant_not_advertised: { groep: 2, sop: 'Shopping Campaign Health Checklist', url: `${B}/checklists/shopping-campaign-health-checklist`,
    kern: 'Een goedgekeurd product dat in geen campagne zit, levert niets op. Soms bewust, vaak per ongeluk.',
    stappen: ['Download de lijst met producten en leg hem naast je bestsellers en voorraad.', 'Bewust uitgesloten (uitverkocht, lage marge)? Dan is er niets aan de hand.', 'Niet bewust: kijk in Shopping naar uitgesloten productgroepen en in PMax naar de listing groups per assetgroep.', 'Werk met custom labels in de feed, zodat nieuwe producten automatisch in de juiste campagne vallen.'] },
  funnel_leak: { groep: 0, sop: 'SOP Optimize Cart and Checkout Flow', url: `${B}/sops/sop-optimize-cart-and-checkout-flow`,
    kern: 'Betaald verkeer dat afhaakt in winkelwagen of checkout is het duurste lek in het account.',
    stappen: ['Loop zelf de route van winkelwagen tot bevestiging door, op mobiel.', 'Check de grote afhakers: verplicht account, verzendkosten pas aan het eind, weinig betaalmethodes, trage pagina.', 'Zet een verlaten winkelwagen flow aan in de e-mail als die er nog niet is.', 'Meet na twee weken opnieuw tegen de huidige cijfers.'] },
  irrelevant_starter: { groep: 1, sop: 'Negative Keyword Catalog', url: `${B}/catalogs/negative-keyword-catalog`,
    kern: 'Een lijst Irrelevant voor woorden die nooit converteren, maar altijd getoetst aan het eigen bedrijf.',
    stappen: ['Loop de voorgestelde woorden door: verkoopt of biedt dit bedrijf het wel (verhuur, tweedehands, vacatures)? Dan vinkt je het uit.', 'Voeg enkelvoud, meervoud en veelvoorkomende spelfouten toe, uitsluitingen matchen geen varianten.', 'Koppel de lijst aan alle zoek, Shopping en PMax campagnes.'] },

  apps_not_excluded: { groep: 1, sop: 'Content Exclusion Guidelines', url: `${B}/guidelines/content-exclusion-guidelines`,
    kern: 'Alle app categorieën uitsluiten op accountniveau. Voor PMax kan het alleen daar.',
    stappen: ['Accountniveau > Inhoud > Uitsluitingen > App categorieën: alle categorieën uitsluiten.', 'Uitzondering alleen bij een app installatie campagne.', 'Controleer na een week bij PMax > Waar advertenties werden getoond of er nog app plaatsingen tussen staan.'] },
  no_placement_exclusions: { groep: 1, sop: 'Placement Performance Reference', url: `${B}/references/placement-performance-reference`,
    kern: 'Eén uitsluitingslijst op accountniveau voor slechte plaatsingen, die ook voor PMax geldt.',
    stappen: ['Gedeelde bibliotheek > Uitsluitingslijsten > Plaatsingen: maak een lijst aan.', 'Begin met geparkeerde domeinen, sites die alleen voor advertenties bestaan en riskante extensies (.click, .bid, .win).', 'Koppel de lijst op accountniveau en vul hem maandelijks aan vanuit het plaatsingsrapport.'] },
  pmax_brand_exclusion: { groep: 1, sop: 'Brand Separation Reference', url: `${B}/references/brand-separation-reference`,
    kern: 'Merk uitsluiten in PMax met merkuitsluitingen plus een lijst met merk uitsluitingswoorden.',
    stappen: ['Per PMax campagne: Instellingen > Merkuitsluitingen > Specifieke merken uitsluiten, eigen merk en varianten.', 'Laat het vinkje uit dat Shopping toch toestaat op uitgesloten merken.', 'Merkuitsluitingen vangen geen typfouten en afkortingen: vul aan met een lijst met merk uitsluitingswoorden.', 'Controleer dat er een merkcampagne is die het merkverkeer opvangt.'] },
  pmax_brand_share: { groep: 1, sop: 'SOP Run PMax Ecommerce Optimization Cycle', url: `${B}/sops/sop-run-pmax-ecommerce-optimization-cycle`,
    kern: 'Merk onder 30% van de PMax vertoningen, anders zijn de resultaten opgeblazen door merkverkeer.',
    stappen: ['PMax > Inzichten > Zoektermen: bekijk de merkcategorieën.', 'Merkuitsluiting controleren en aanvullen met nieuwe varianten en typfouten.', 'Vergelijk de merk CPC in PMax met die in de merkcampagne. Hoger in PMax betekent overbieden.'] },
  brand_campaign_missing: { groep: 1, sop: 'Brand Separation Reference', url: `${B}/references/brand-separation-reference`,
    kern: 'Merk apart in een eigen campagne, en brede merk uitsluitingen in alle niet merk zoekcampagnes.',
    stappen: ['Merkcampagne met alle merkzoekwoorden: merknaam, merk plus product, typfouten.', 'Gedeelde lijst "Merk" met brede uitsluitingen koppelen aan alle niet merk zoekcampagnes.', 'Controleer in de zoektermen van niet merk campagnes of er nog merkverkeer doorlekt.'] },
  display_on_search: { groep: 1, sop: 'Search Campaign Settings Guidelines', url: `${B}/guidelines/search-campaign-settings-guidelines`,
    kern: 'Display Netwerk uit op zoekcampagnes: de grootste verspilling in instellingen.',
    stappen: ['Campagne instellingen > Netwerken: Display Netwerk uitvinken.', 'Wil je display bereik, gebruik dan een aparte Demand Gen of Display campagne met eigen doelen.'] },
  geo_presence: { groep: 1, sop: 'SOP Launch Standard Shopping Campaign', url: `${B}/sops/sop-launch-standard-shopping-campaign`,
    kern: 'Shopping op Aanwezigheid, niet op Aanwezigheid of interesse.',
    stappen: ['Campagne instellingen > Locaties > Locatieopties: Aanwezigheid.', 'Let op: een locatiewijziging kan een korte leerperiode geven. Niet combineren met bod of budgetwijzigingen.'] },
  pmax_asset_automation: { groep: 1, sop: 'PMax Configuration Guidelines', url: `${B}/guidelines/pmax-configuration-guidelines`,
    kern: 'Tekst aanpassen, URL uitbreiding, beeld en video verbetering en landingspagina afbeeldingen standaard uit.',
    stappen: ['Campagne instellingen > Asset optimalisatie: alles uit, tenzij er bewust voor gekozen is.', 'Staat Tekst aanpassen bewust aan, zorg dan voor tekstrichtlijnen met uitgesloten termen.', 'Controleer in het asset rapport welke assets door Google AI zijn gemaakt.'] },
  ai_max: { groep: 1, sop: 'Search Campaign Launch Checklist', url: `${B}/checklists/search-campaign-launch-checklist`,
    kern: 'AI Max alleen met merkinstellingen, URL uitsluitingen en tekstrichtlijnen.',
    stappen: ['Merkzoekopdrachten op "alleen zonder merk" of gecontroleerd, nooit op alle relevante zoekopdrachten.', 'URL uitbreiding alleen aan met uitsluitingen of een paginafeed.', 'Eerste weken wekelijks de zoektermen met kop en landingspagina nalopen.'] },
  auto_applied: { groep: 1, sop: 'Google Recommendations Management Guidelines', url: `${B}/guidelines/google-recommendations-management-guidelines`,
    kern: 'Automatisch toepassen van aanbevelingen uit, behalve geoptimaliseerde advertentierotatie.',
    stappen: ['Aanbevelingen > Automatisch toepassen: alles uit behalve geoptimaliseerde advertentierotatie.', 'Wijzigingsgeschiedenis filteren op "Automatisch toegepaste aanbeveling" en terugdraaien wat niet past.'] },

  ngram_waste: { groep: 2, sop: 'SOP Run N-gram Analysis', url: `${B}/sops/sop-run-n-gram-analysis`,
    kern: 'Uitsluiten op prestaties via woordcombinaties over alle zoektermen heen, nooit op één losse zoekterm.',
    stappen: ['Controleer per combinatie de onderliggende zoektermen: zit er een goede tussen, dan niet uitsluiten.', 'Voeg toe aan de gedeelde lijst "Niet converterend (N-gram)" als woordgroep.', 'Koppel de lijst aan alle zoek, Shopping en PMax campagnes waar het patroon speelt.', 'Deze lijst eens per jaar nalopen.'] },
  search_partners: { groep: 2, sop: 'Search Campaign Settings Guidelines', url: `${B}/guidelines/search-campaign-settings-guidelines`,
    kern: 'Zoekpartners uitzetten als ROAS of CPA in dat segment niet voldoet.',
    stappen: ['Segmenteer de campagne op Netwerk (met zoekpartners) en vergelijk ROAS of CPA.', 'Onder de grens: Instellingen > Netwerken > Google zoekpartners uit.'] },
  extensions: { groep: 2, sop: 'Search Campaign Health Checklist', url: `${B}/checklists/search-campaign-health-checklist`,
    kern: 'Minimaal 4 sitelinks en 4 callouts per campagne, plus gestructureerde fragmenten.',
    stappen: ['Voeg sitelinks toe naar de belangrijkste categorieën en service pagina\'s.', 'Callouts met concrete voordelen die op de site staan (verzending, retour, service).', 'Gestructureerde fragmenten voor merken, typen of diensten.'] },
  ad_rotation: { groep: 2, sop: 'Search Campaign Settings Guidelines', url: `${B}/guidelines/search-campaign-settings-guidelines`,
    kern: 'Advertentierotatie op Optimaliseren, behalve tijdens een experiment.',
    stappen: ['Advertentiegroep instellingen > Advertentierotatie: Optimaliseren.'] },

  budget_reallocation: { groep: 3, sop: 'SOP Handle Budget Limited Campaigns', url: `${B}/sops/sop-handle-budget-limited-campaigns`,
    kern: 'Eerst verspilling weg, dan budget weghalen bij campagnes die 30 dagen onder break even zitten, nooit bij de beste campagne.',
    stappen: ['Controleer dat de zoektermen en N-gram uitsluitingen van de donor campagne zijn bijgewerkt.', 'Verlaag de donor met maximaal 30% en verhoog de ontvanger met maximaal x1,3.', 'Daarna twee weken niets aan beide campagnes wijzigen en de meting afwachten.'] },
  budget_raise: { groep: 3, sop: 'SOP Handle Budget Limited Campaigns', url: `${B}/sops/sop-handle-budget-limited-campaigns`,
    kern: 'Een winstgevende campagne die door budget wordt beperkt, verdient extra budget, in stappen van maximaal 20 tot 30%.',
    stappen: ['Bespreek het extra budget met de klant, met de verwachte winst erbij.', 'Verhoog het dagbudget met maximaal 20 tot 30% per keer.', 'Laat de campagne daarna twee weken met rust en kijk of de ROAS boven break-even blijft.'] },
  bidding_value: { groep: 3, sop: 'Bidding Strategy Reference', url: `${B}/references/bidding-strategy-reference`,
    kern: 'Webshops met conversiewaarde sturen op waarde, niet op aantal.',
    stappen: ['Controleer dat de aankoop met de juiste orderwaarde wordt gemeten.', 'Zet de campagne op Maximale conversiewaarde zonder doel.', 'Na 2 tot 4 weken een doel ROAS instellen dicht bij wat de campagne haalt, daarna stap voor stap richting break-even.'] },
  target_gap: { groep: 3, sop: 'Bid Strategy Health Checklist', url: `${B}/checklists/bid-strategy-health-checklist`,
    kern: 'Werkelijk binnen 20% van het target. Stappen van 5 tot 10%, nooit meer dan 20% tegelijk, niet tijdens leren.',
    stappen: ['Controleer dat de campagne niet in leren staat en de laatste 14 dagen niet is aangepast.', 'Pas het target aan met maximaal 10%.', 'Wacht een tot twee conversiecycli voor je opnieuw bijstuurt.'] },
  pacing_info: { groep: 3, sop: 'Budget Pacing Reference', url: `${B}/references/budget-pacing-reference`,
    kern: 'Meer dagbudget helpt alleen bij campagnes die winst maken en tegen hun budget aanlopen.',
    stappen: ['Bespreek met de klant dat het budget bewust niet volledig wordt ingezet.', 'Kijk of een minder streng doel ROAS bij winstgevende campagnes meer volume geeft.', 'Overweeg extra producten, zoekwoorden of een nieuwe campagne om het budget zinvol te besteden.'] },
  pacing: { groep: 3, sop: 'Budget Pacing Reference', url: `${B}/references/budget-pacing-reference`,
    kern: 'Maandbudget binnen 10% op schema. Google mag per dag tot 2x het dagbudget uitgeven, per maand nooit meer dan 30,4x.',
    stappen: ['Bereken het resterende dagbudget: resterend maandbudget gedeeld door de resterende dagen.', 'Pas dagbudgetten aan, eerst bij campagnes onder de winstgrens.', 'Wijzig budgetten niet meer dan 30% per keer.'] },
  bidding_status: { groep: 3, sop: 'Account Health Checklist', url: `${B}/checklists/account-health-checklist`,
    kern: 'Geen biedstrategie op Beperkt of Verkeerd ingesteld. Leren moet te verklaren zijn uit een recente wijziging.',
    stappen: ['Open de biedstrategie en lees de statusmelding.', 'Verkeerd ingesteld: los de genoemde oorzaak op (conversieacties, gedeeld budget, strategietype).', 'Leert al lang: niets meer wijzigen, conversievolume controleren en eventueel campagnes samenvoegen.'] }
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
