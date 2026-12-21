// Koppeling detector -> PPC OS document. Teksten zijn eigen samenvattingen, geen kopie van PPC OS.
export type Methodiek = { sop: string; url: string; kern: string };

const B = 'https://os.ppcmastery.com';

export const METHODIEK: Record<string, Methodiek> = {
  budget_reallocation: { sop: 'SOP Handle Budget Limited Campaigns', url: `${B}/sops/sop-handle-budget-limited-campaigns`, kern: 'Eerst verspilling weg, dan budget weghalen bij campagnes die 30 dagen onder break even zitten (20 tot 30%), nooit bij de beste campagne.' },
  ngram_waste: { sop: 'SOP Run N-gram Analysis', url: `${B}/sops/sop-run-n-gram-analysis`, kern: 'Uitsluiten op prestaties gaat via woordcombinaties over alle zoektermen heen, als woordgroep, nooit op één losse zoekterm. Combinaties die ook in converterende termen zitten blijven staan.' },
  target_gap: { sop: 'Bid Strategy Health Checklist', url: `${B}/checklists/bid-strategy-health-checklist`, kern: 'Werkelijk binnen 20% van het target. Targets in stappen van 5 tot 10%, nooit meer dan 20% tegelijk, en niet tijdens een leerfase.' },
  primary_conversions: { sop: 'Conversion Action Reference', url: `${B}/references/conversion-action-reference`, kern: 'Alleen macro conversies (aankoop, lead, belletje) primair. Micro conversies en dubbele metingen secundair.' },
  tracking_drop: { sop: 'SOP Run a Daily Account Health Check', url: `${B}/sops/sop-run-a-daily-account-health-check`, kern: 'Nul conversies bij een account dat normaal converteert is altijd urgent: eerst de meting controleren.' },
  no_impressions: { sop: 'SOP Run a Daily Account Health Check', url: `${B}/sops/sop-run-a-daily-account-health-check`, kern: 'Campagne die stilvalt: afkeuringen, budget, facturering en feed controleren.' },
  pacing: { sop: 'Budget Pacing Reference', url: `${B}/references/budget-pacing-reference`, kern: 'Maandbudget binnen 10% op schema houden.' },
  apps_not_excluded: { sop: 'Content Exclusion Guidelines', url: `${B}/guidelines/content-exclusion-guidelines`, kern: 'Alle app categorieën uitsluiten op accountniveau. Voor PMax kan het alleen daar.' },
  no_placement_exclusions: { sop: 'Placement Performance Reference', url: `${B}/references/placement-performance-reference`, kern: 'Een uitsluitingslijst op accountniveau voor slechte en onveilige plaatsingen, die ook voor PMax geldt.' },
  pmax_brand_exclusion: { sop: 'SOP Run PMax Ecommerce Optimization Cycle, merkbescherming', url: `${B}/sops/sop-run-pmax-ecommerce-optimization-cycle`, kern: 'Merk uitsluiten in PMax met merkuitsluitingen en een lijst met uitsluitingswoorden. Merk hoort in een eigen zoekcampagne.' },
  pmax_brand_share: { sop: 'SOP Run PMax Ecommerce Optimization Cycle, zoektermen', url: `${B}/sops/sop-run-pmax-ecommerce-optimization-cycle`, kern: 'Merk onder 30% van de PMax vertoningen. Daarboven worden de resultaten opgeblazen door merkverkeer.' },
  brand_campaign_missing: { sop: 'Brand Separation Reference', url: `${B}/references/brand-separation-reference`, kern: 'Een aparte merkcampagne met exacte merkzoekwoorden en voldoende budget.' },
  display_on_search: { sop: 'Search Campaign Settings Guidelines', url: `${B}/guidelines/search-campaign-settings-guidelines`, kern: 'Display Netwerk uit op zoekcampagnes, dit is de grootste verspilling in instellingen.' },
  search_partners: { sop: 'Search Campaign Settings Guidelines', url: `${B}/guidelines/search-campaign-settings-guidelines`, kern: 'Zoekpartners testen en uitzetten als ROAS of CPA in dat segment niet voldoet.' },
  geo_presence: { sop: 'SOP Launch Standard Shopping Campaign', url: `${B}/sops/sop-launch-standard-shopping-campaign`, kern: 'Shopping op Aanwezigheid in plaats van Aanwezigheid of interesse.' },
  pmax_asset_automation: { sop: 'PMax Configuration Guidelines', url: `${B}/guidelines/pmax-configuration-guidelines`, kern: 'Tekst aanpassen, URL uitbreiding, afbeelding en video verbetering en landingspagina afbeeldingen uit, tenzij bewust gekozen.' },
  ai_max: { sop: 'Search Campaign Launch Checklist', url: `${B}/checklists/search-campaign-launch-checklist`, kern: 'AI Max alleen met merkinstellingen op unbranded, URL uitsluitingen en tekstrichtlijnen.' },
  ad_rotation: { sop: 'Search Campaign Settings Guidelines', url: `${B}/guidelines/search-campaign-settings-guidelines`, kern: 'Advertentierotatie op Optimaliseren, behalve tijdens een experiment.' },
  extensions: { sop: 'Search Campaign Health Checklist', url: `${B}/checklists/search-campaign-health-checklist`, kern: 'Minimaal 4 sitelinks en 4 callouts per campagne, plus gestructureerde fragmenten.' },
  bidding_status: { sop: 'Account Health Checklist', url: `${B}/checklists/account-health-checklist`, kern: 'Geen biedstrategie op Beperkt of Verkeerd ingesteld. Leren moet te verklaren zijn uit een wijziging van de laatste 14 dagen.' },
  auto_applied: { sop: 'Google Recommendations Management Guidelines', url: `${B}/guidelines/google-recommendations-management-guidelines`, kern: 'Automatisch toepassen van aanbevelingen uit, behalve geoptimaliseerde advertentierotatie.' },
  merchant_disapproved: { sop: 'Feed Auditor', url: `${B}`, kern: 'Afgekeurde producten in Merchant Center oplossen via de bron of een aanvullende feed.' }
};

export const methodiekFor = (detector: string): Methodiek | undefined => METHODIEK[detector];
