// Standaard checks op instellingen en hygiëne, volgens PPC OS richtlijnen.
import type { SettingsData } from '../gads-settings';
import type { Account, Campaign, CardDraft } from './index';
import { eur, num, pct } from '../format';

export type SettingsInput = {
  account: Account; campaigns: Campaign[]; s: SettingsData;
  brandTerms: string[]; negatives: Set<string>; keywords: Set<string>;
  learningDays: Map<string, number>; // campagne id -> aantal dagen achtereen in leren
};

const UPPER = ['PERFORMANCE_MAX', 'DISPLAY', 'DEMAND_GEN', 'VIDEO', 'DISCOVERY'];
const list = (names: string[], max = 8) => names.slice(0, max).join('\n') + (names.length > max ? `\n+ ${names.length - max} andere` : '');
const perfOf = (campaigns: Campaign[], id: string) => campaigns.find((c) => c.campaign_id === id);

export function runSettingsChecks(i: SettingsInput): CardDraft[] {
  const out: CardDraft[] = [];
  const { s, account, campaigns, brandTerms } = i;
  const cs = s.campaigns ?? [];
  const be = account.marge ? 1 / account.marge : null;

  // 1. Apps uitsluiten op accountniveau
  if (s.exclusions && cs.some((c) => UPPER.includes(c.channel)) && s.exclusions.appCategories === 0 && s.exclusions.apps === 0) {
    out.push({
      fingerprint: 'settings:apps', detector: 'apps_not_excluded', module: 'Plaatsingen', prio: 'hoog',
      title: 'Mobiele apps zijn niet uitgesloten op accountniveau',
      why_team: 'Er draaien campagnes met display of video bereik (PMax, Display, Demand Gen of Video), maar er staan geen app categorieën uitgesloten. Voor PMax kan dat alleen op accountniveau. Apps leveren vooral per ongeluk geklikte klikken op.',
      title_client: 'Geen advertenties meer in spelletjes en apps',
      why_client: 'Een deel van je budget kan nu naar advertenties in apps gaan, waar vooral per ongeluk wordt geklikt. We sluiten apps uit zodat dat budget naar betere plekken gaat.',
      change_text: 'Account > Inhoud > Uitsluitingen > App categorieën: alle categorieën uitsluiten\nUitzondering alleen bij een app installatie campagne',
      change: { type: 'exclude_app_categories' }, sop_ref: 'Content Exclusion Guidelines',
      impact_value: 0, impact_label: 'Minder verspilling', confidence: 'hoog'
    });
  }

  // 2. Placement uitsluitingslijst
  if (s.exclusions && cs.some((c) => UPPER.includes(c.channel)) && s.exclusions.placements === 0 && s.exclusions.placementLists === 0) {
    out.push({
      fingerprint: 'settings:placements', detector: 'no_placement_exclusions', module: 'Plaatsingen', prio: 'middel',
      title: 'Geen uitsluitingslijst voor plaatsingen',
      why_team: 'Er staan geen uitgesloten websites of kanalen op accountniveau en er is geen lijst met uitgesloten plaatsingen. Leg een lijst aan op accountniveau, die ook voor PMax geldt.',
      title_client: 'Je advertenties weghouden van slechte websites',
      why_client: 'We maken een lijst met websites waar je advertenties niet horen, zodat je budget alleen op goede plekken terechtkomt.',
      change_text: 'Gedeelde bibliotheek > Uitsluitingslijsten > Plaatsingen: lijst aanmaken en op accountniveau koppelen\nBeginnen met geparkeerde domeinen en sites die er alleen voor advertenties zijn',
      change: { type: 'placement_list' }, sop_ref: 'Placement Performance Reference',
      impact_value: 0, impact_label: 'Minder verspilling', confidence: 'middel'
    });
  }

  // 3. Merkuitsluiting in PMax
  const pmax = cs.filter((c) => c.channel === 'PERFORMANCE_MAX');
  if (s.pmaxBrandExcluded && pmax.length) {
    const missing = pmax.filter((c) => !s.pmaxBrandExcluded!.has(c.id));
    if (missing.length) out.push({
      fingerprint: 'settings:pmax_brand_excl', detector: 'pmax_brand_exclusion', module: 'Merk', prio: brandTerms.length ? 'hoog' : 'middel',
      title: `${missing.length} PMax ${missing.length === 1 ? 'campagne heeft' : 'campagnes hebben'} geen merkuitsluiting`,
      why_team: `Zonder merkuitsluiting bedient PMax ook zoekopdrachten op je eigen merk, die goedkoper via een merkcampagne gaan en de PMax resultaten mooier maken dan ze zijn. Merkuitsluitingen dekken alleen zoeken, Shopping en YouTube zoeken: vul aan met een lijst met merk uitsluitingswoorden.${brandTerms.length ? '' : ' Tip: vul de merktermen in bij de doelstelling voor de merkaandeel check.'}`,
      title_client: 'Niet meer betalen voor je eigen merknaam in Performance Max',
      why_client: 'Mensen die al naar jouw naam zoeken, vinden je toch wel. We zorgen dat Performance Max zich richt op nieuwe klanten.',
      change_text: `Instellingen > Merkuitsluitingen > Specifieke merken uitsluiten (eigen merk + varianten)\n${list(missing.map((c) => c.name))}`,
      change: { type: 'pmax_brand_exclusion', campaigns: missing.map((c) => c.id) }, sop_ref: 'Brand Separation Reference',
      impact_value: 0, impact_label: 'Budget naar nieuwe klanten', confidence: 'hoog'
    });
  }

  // 4. Merkaandeel PMax boven 30%
  if (s.pmaxBrandShare) {
    for (const c of pmax) {
      const v = s.pmaxBrandShare.get(c.id);
      if (!v || v.total < 500) continue;
      const share = v.brand / v.total;
      if (share <= 0.3) continue;
      const perf = perfOf(campaigns, c.id);
      const brandCost = perf ? perf.cost30 * share : 0;
      out.push({
        fingerprint: `settings:pmax_brand_share:${c.id}`, detector: 'pmax_brand_share', module: 'Merk', prio: 'hoog',
        campaign_id: c.id, campaign_name: c.name,
        title: `${pct(share)} van de vertoningen in ${c.name} is op je eigen merk`,
        why_team: `Op basis van de zoekterm categorieën (laatste 30 dagen) is ${pct(share)} van de vertoningen merkverkeer, boven de grens van 30%. De gerapporteerde ROAS van deze campagne is daardoor te rooskleurig. Dit is een benadering: categorieën zijn groepen zoektermen.`,
        title_client: 'Performance Max haalt veel verkopen uit je eigen merknaam',
        why_client: 'Een groot deel van deze campagne draait op mensen die al naar je zochten. We zetten je merk apart, zodat je ziet wat de campagne echt aan nieuwe klanten oplevert.',
        change_text: `Merkuitsluiting controleren en aanvullen met varianten en typfouten\nMerk uitsluitingswoorden toevoegen als lijst\nMerk via een eigen zoekcampagne met exacte zoekwoorden`,
        change: { type: 'pmax_brand_share', campaign_id: c.id, share },
        sop_ref: 'SOP Run PMax Ecommerce Optimization Cycle, zoektermen',
        impact_value: Math.round(brandCost * 0.5), impact_label: brandCost ? `± ${eur(brandCost)} merkkosten / mnd` : 'Zuiverdere cijfers', confidence: 'middel'
      });
    }
  }

  // 5. Merk in niet merk zoekcampagnes / merkcampagne
  if (brandTerms.length) {
    const hasBrandKw = [...i.keywords].some((k) => brandTerms.some((t) => k.includes(t)));
    const hasBrandNeg = [...i.negatives].some((k) => brandTerms.some((t) => k.includes(t)));
    const searchCount = cs.filter((c) => c.channel === 'SEARCH').length;
    if (searchCount > 0 && !hasBrandKw) out.push({
      fingerprint: 'settings:brand_campaign', detector: 'brand_campaign_missing', module: 'Merk', prio: 'middel',
      title: 'Geen actieve zoekwoorden op je merknaam gevonden',
      why_team: `Er draaien zoekcampagnes maar geen enkel actief zoekwoord bevat ${brandTerms.join(', ')}. Een aparte merkcampagne met exacte merkzoekwoorden houdt merkverkeer goedkoop en apart.`,
      title_client: 'Je merknaam goedkoop beschermen',
      why_client: 'We zetten een aparte campagne op je eigen naam, zodat je die klanten tegen de laagste prijs binnenhaalt.',
      change_text: `Merkcampagne met exacte zoekwoorden: ${brandTerms.map((t) => `[${t}]`).join(', ')}`,
      change: { type: 'brand_campaign' }, sop_ref: 'Brand Separation Reference',
      impact_value: 0, impact_label: 'Merk apart en goedkoop', confidence: 'middel'
    });
    if (searchCount > 1 && hasBrandKw && !hasBrandNeg) out.push({
      fingerprint: 'settings:brand_negatives', detector: 'brand_campaign_missing', module: 'Merk', prio: 'middel',
      title: 'Merknaam niet uitgesloten in de niet merk campagnes',
      why_team: 'Er is een merkcampagne, maar geen uitsluiting op de merknaam gevonden. Zonder een gedeelde lijst met merk uitsluitingen (breed) lopen merkzoekopdrachten ook via de duurdere niet merk campagnes.',
      title_client: 'Merkverkeer netjes gescheiden houden',
      why_client: 'We zorgen dat zoekopdrachten op je naam alleen via de goedkope merkcampagne lopen.',
      change_text: `Gedeelde lijst "Merk" met brede uitsluitingen: ${brandTerms.join(', ')}\nKoppelen aan alle niet merk zoekcampagnes`,
      change: { type: 'brand_negatives' }, sop_ref: 'Brand Separation Reference',
      impact_value: 0, impact_label: 'Zuiverdere cijfers', confidence: 'middel'
    });
  }

  // 6. Display Netwerk aan op zoekcampagnes
  const disp = cs.filter((c) => c.channel === 'SEARCH' && c.contentNetwork);
  if (disp.length) out.push({
    fingerprint: 'settings:display_on_search', detector: 'display_on_search', module: 'Instellingen', prio: 'hoog',
    title: `Display Netwerk staat aan op ${disp.length} ${disp.length === 1 ? 'zoekcampagne' : 'zoekcampagnes'}`,
    why_team: 'Hiermee draait er een verborgen display campagne mee op het zoekbudget. Volgens PPC OS de grootste verspilling in instellingen.',
    title_client: 'Je zoekbudget alleen voor Google zoeken gebruiken',
    why_client: 'Een deel van je zoekbudget gaat nu naar banners op andere websites. We zetten dat uit, zodat het budget naar mensen gaat die actief zoeken.',
    change_text: `Instellingen > Netwerken > Display Netwerk uit\n${list(disp.map((c) => c.name))}`,
    change: { type: 'display_off', campaigns: disp.map((c) => c.id) }, sop_ref: 'Search Campaign Settings Guidelines',
    impact_value: 0, impact_label: 'Minder verspilling', confidence: 'hoog'
  });

  // 7. Zoekpartners presteren onder de grens
  if (s.partnerPerf) {
    for (const c of cs.filter((x) => x.partnerNetwork)) {
      const p = s.partnerPerf.get(c.id);
      if (!p || p.cost < 50) continue;
      let bad = false; let detail = '';
      if (account.model === 'ecommerce' && be) {
        const r = p.cost ? p.value / p.cost : 0;
        bad = r < be; detail = `ROAS zoekpartners ${num(r)} bij break even ${num(be)}`;
      } else if (account.target_cpa) {
        const cpa = p.conv ? p.cost / p.conv : Infinity;
        bad = cpa > account.target_cpa * 1.3; detail = `CPA zoekpartners ${isFinite(cpa) ? eur(cpa) : 'geen conversies'} bij doel ${eur(account.target_cpa)}`;
      }
      if (!bad) continue;
      const loss = account.model === 'ecommerce' && account.marge ? Math.max(0, p.cost - p.value * account.marge) : p.cost * 0.5;
      out.push({
        fingerprint: `settings:partners:${c.id}`, detector: 'search_partners', module: 'Instellingen', prio: 'middel',
        campaign_id: c.id, campaign_name: c.name,
        title: `Zoekpartners uitzetten op ${c.name}`,
        why_team: `${detail} over 30 dagen, bij ${eur(p.cost)} kosten.`,
        title_client: 'Stoppen met partnersites die niets opleveren',
        why_client: 'Je advertenties verschijnen ook op zoekmachines van partners van Google. Daar verdien je nu niets aan, dus we zetten het uit.',
        change_text: `${c.name}   Instellingen > Netwerken > Google zoekpartners uit`,
        change: { type: 'partners_off', campaign_id: c.id }, sop_ref: 'Search Campaign Settings Guidelines',
        impact_value: Math.round(loss), impact_label: loss ? `+ ${eur(loss)} winst / mnd` : 'Minder verspilling', confidence: p.cost >= 200 ? 'hoog' : 'middel'
      });
    }
  }

  // 8. Locatie optie Shopping / PMax
  const geo = cs.filter((c) => (c.channel === 'SHOPPING' || c.channel === 'PERFORMANCE_MAX') && c.geoType === 'PRESENCE_OR_INTEREST');
  if (geo.length) out.push({
    fingerprint: 'settings:geo', detector: 'geo_presence', module: 'Instellingen', prio: 'middel',
    title: `${geo.length} Shopping of PMax ${geo.length === 1 ? 'campagne staat' : 'campagnes staan'} op "Aanwezigheid of interesse"`,
    why_team: 'Je kunt alleen leveren in je eigen land, maar toont nu ook aan mensen die alleen interesse hebben in dat gebied. Zet op Aanwezigheid.',
    title_client: 'Alleen adverteren waar je ook levert',
    why_client: 'Je advertenties worden nu ook getoond aan mensen buiten je leveringsgebied. We beperken dat tot mensen die er echt zijn.',
    change_text: `Instellingen > Locaties > Opties: Aanwezigheid\n${list(geo.map((c) => c.name))}`,
    change: { type: 'geo_presence', campaigns: geo.map((c) => c.id) }, sop_ref: 'SOP Launch Standard Shopping Campaign',
    impact_value: 0, impact_label: 'Minder verspilling', confidence: 'middel'
  });

  // 9. PMax asset automatisering
  const unwanted: Record<string, string> = {
    TEXT_ASSET_AUTOMATION: 'Tekst aanpassen', FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION: 'URL uitbreiding',
    GENERATE_IMAGE_ENHANCEMENT: 'Afbeeldingen verbeteren', GENERATE_IMAGE_EXTRACTION: 'Landingspagina afbeeldingen',
    GENERATE_ENHANCED_YOUTUBE_VIDEOS: 'Video verbeteren'
  };
  const auto = pmax.map((c) => ({ c, on: c.automation.filter((a) => a.status === 'OPTED_IN' && unwanted[a.type]).map((a) => unwanted[a.type]) })).filter((x) => x.on.length);
  if (auto.length) out.push({
    fingerprint: 'settings:pmax_automation', detector: 'pmax_asset_automation', module: 'PMax', prio: 'middel',
    title: `Automatische asset optimalisatie staat aan op ${auto.length} PMax ${auto.length === 1 ? 'campagne' : 'campagnes'}`,
    why_team: 'Google maakt dan zelf teksten, kiest landingspagina\'s of past beelden aan die je niet vooraf ziet. Standaard uit, tenzij het bewust gekozen is en er richtlijnen staan.',
    title_client: 'Zelf bepalen wat er in je advertenties staat',
    why_client: 'Google maakt nu zelf teksten en beelden voor je advertenties. We zetten dat uit, zodat alleen goedgekeurde teksten en beelden worden getoond.',
    change_text: auto.map((x) => `${x.c.name}: ${x.on.join(', ')}`).join('\n'),
    change: { type: 'pmax_automation', campaigns: auto.map((x) => x.c.id) }, sop_ref: 'PMax Configuration Guidelines',
    impact_value: 0, impact_label: 'Merk onder controle', confidence: 'hoog'
  });

  // 10. AI Max aan
  const aimax = cs.filter((c) => c.channel === 'SEARCH' && c.aiMax);
  if (aimax.length) out.push({
    fingerprint: 'settings:ai_max', detector: 'ai_max', module: 'Instellingen', prio: 'laag',
    title: `AI Max staat aan op ${aimax.length} ${aimax.length === 1 ? 'campagne' : 'campagnes'}: controleer merk en URL instellingen`,
    why_team: 'Check handmatig: merkzoekopdrachten op "unbranded only" of gecontroleerd, URL uitsluitingen ingesteld, tekstrichtlijnen aanwezig. De API geeft die instellingen niet volledig terug.',
    title_client: 'Controle van een automatische Google functie',
    why_client: 'We controleren of een automatische functie van Google netjes is afgesteld op jouw merk en website.',
    change_text: list(aimax.map((c) => c.name)),
    change: { type: 'ai_max_check', campaigns: aimax.map((c) => c.id) }, sop_ref: 'Search Campaign Launch Checklist',
    impact_value: 0, impact_label: 'Controle', confidence: 'middel'
  });

  // 11. Advertentierotatie
  if (s.rotateForever && s.rotateForever.size) {
    const names = [...s.rotateForever.values()];
    out.push({
      fingerprint: 'settings:rotation', detector: 'ad_rotation', module: 'Advertenties', prio: 'laag',
      title: `Advertentierotatie staat niet op Optimaliseren in ${names.length} ${names.length === 1 ? 'campagne' : 'campagnes'}`,
      why_team: 'Gelijkmatig roteren is alleen zinvol tijdens een bewust experiment.',
      title_client: 'De beste advertenties vaker laten zien',
      why_client: 'We laten Google de advertenties die het best werken vaker tonen.',
      change_text: `Advertentiegroep instellingen > Rotatie: Optimaliseren\n${list(names)}`,
      change: { type: 'rotation' }, sop_ref: 'Search Campaign Settings Guidelines',
      impact_value: 0, impact_label: 'Betere advertenties', confidence: 'hoog'
    });
  }

  // 12. Extensies
  if (s.assets) {
    const short = cs.filter((c) => c.channel === 'SEARCH').map((c) => {
      const v = s.assets!.perCampaign.get(c.id) ?? { sitelinks: 0, callouts: 0 };
      return { c, sl: v.sitelinks + s.assets!.account.sitelinks, co: v.callouts + s.assets!.account.callouts };
    }).filter((x) => x.sl < 4 || x.co < 4);
    if (short.length) out.push({
      fingerprint: 'settings:extensions', detector: 'extensions', module: 'Advertenties', prio: 'laag',
      title: `${short.length} ${short.length === 1 ? 'zoekcampagne heeft' : 'zoekcampagnes hebben'} te weinig sitelinks of callouts`,
      why_team: 'Minimaal 4 sitelinks en 4 callouts per campagne (account niveau telt mee).',
      title_client: 'Grotere en completere advertenties',
      why_client: 'Met extra links en voordelen onder je advertentie val je meer op en klikken mensen sneller door.',
      change_text: short.slice(0, 8).map((x) => `${x.c.name}: ${x.sl} sitelinks, ${x.co} callouts`).join('\n'),
      change: { type: 'extensions' }, sop_ref: 'Search Campaign Health Checklist',
      impact_value: 0, impact_label: 'Hogere CTR', confidence: 'hoog'
    });
  }

  // 13. Biedstrategie status
  const misconf = cs.filter((c) => c.systemStatus.startsWith('MISCONFIGURED'));
  if (misconf.length) out.push({
    fingerprint: 'settings:misconfigured', detector: 'bidding_status', module: 'Biedingen', prio: 'hoog',
    title: `Biedstrategie verkeerd ingesteld op ${misconf.length} ${misconf.length === 1 ? 'campagne' : 'campagnes'}`,
    why_team: misconf.map((c) => `${c.name}: ${c.systemStatus.toLowerCase().replace(/_/g, ' ')}`).join(' · '),
    title_client: 'Een instelling in je biedstrategie corrigeren',
    why_client: 'Een van je campagnes kan door een instelling niet goed bieden. We lossen dat op.',
    change_text: misconf.map((c) => `${c.name}   ${c.systemStatus}`).join('\n'),
    change: { type: 'bidding_misconfigured' }, sop_ref: 'Account Health Checklist',
    impact_value: 0, impact_label: 'Campagne kan weer bieden', confidence: 'hoog'
  });
  const longLearn = cs.filter((c) => (i.learningDays.get(c.id) ?? 0) >= 14);
  if (longLearn.length) out.push({
    fingerprint: 'settings:learning', detector: 'bidding_status', module: 'Biedingen', prio: 'middel',
    title: `${longLearn.length} ${longLearn.length === 1 ? 'campagne leert' : 'campagnes leren'} al 14 dagen of langer`,
    why_team: 'Leren hoort te verklaren zijn uit een recente wijziging. Blijft het hangen, check dan conversievolume en of er steeds kleine wijzigingen gedaan worden.',
    title_client: 'Een campagne die niet uit de leerfase komt',
    why_client: 'Een campagne komt niet goed op gang. We kijken waarom en geven hem de rust of data die nodig is.',
    change_text: longLearn.map((c) => `${c.name}: ${i.learningDays.get(c.id)} dagen in leren`).join('\n'),
    change: { type: 'learning' }, sop_ref: 'Account Health Checklist',
    impact_value: 0, impact_label: 'Stabielere prestaties', confidence: 'middel'
  });

  // 14. Automatisch toegepaste aanbevelingen
  if (s.autoApplied && s.autoApplied > 0) out.push({
    fingerprint: 'settings:auto_applied', detector: 'auto_applied', module: 'Instellingen', prio: 'middel',
    title: `Google heeft ${s.autoApplied} wijzigingen automatisch toegepast in de laatste 4 weken`,
    why_team: 'Automatisch toepassen van aanbevelingen staat dus aan. Zet alles uit behalve geoptimaliseerde advertentierotatie, en loop de wijzigingsgeschiedenis na.',
    title_client: 'Geen automatische wijzigingen meer door Google',
    why_client: 'Google heeft zelf wijzigingen in je account doorgevoerd. We zetten dat uit, zodat alleen bewuste keuzes worden gemaakt.',
    change_text: 'Aanbevelingen > Automatisch toepassen: alles uit behalve "Geoptimaliseerde advertentierotatie"\nWijzigingsgeschiedenis filteren op "Automatisch toegepaste aanbeveling"',
    change: { type: 'auto_apply_off' }, sop_ref: 'Google Recommendations Management Guidelines',
    impact_value: 0, impact_label: 'Controle terug', confidence: 'hoog'
  });

  // 15. Merchant Center afkeuringen
  if (s.merchant && s.merchant.notEligible.length) out.push(...merchantCards(s.merchant));

  return out;
}

// Merchant Center: niet geadverteerd (dekking) apart van echte afkeuringen (feed)
const NOT_ADVERTISED = /no campaigns|not.*in.*campaign|geen campagne/i;
const FIXES: { re: RegExp; label: string; fix: string }[] = [
  { re: /overlay|watermark|promotional/i, label: 'Tekst of sticker op de productfoto', fix: 'Gebruik een schone hoofdfoto zonder tekst, logo of actiesticker. In Channable kun je een andere afbeelding als image_link kiezen.' },
  { re: /title/i, label: 'Producttitel ontbreekt of klopt niet', fix: 'Bouw in Channable een titelregel op uit merk, producttype en kenmerken. Geen actietekst of hoofdletters.' },
  { re: /gtin|identifier|mpn|brand/i, label: 'GTIN, merk of MPN ontbreekt', fix: 'Vul de GTIN (EAN) en het merk aan vanuit de leverancier, of zet identifier_exists op no als het product echt geen EAN heeft.' },
  { re: /price|prijs/i, label: 'Prijs wijkt af van de website', fix: 'Laat de feed vaker verversen en zet automatische artikelupdates aan in Merchant Center.' },
  { re: /availab|stock|voorraad/i, label: 'Voorraad wijkt af van de website', fix: 'Laat de feed vaker verversen, of synchroniseer voorraad elk uur bij snel wisselend aanbod.' },
  { re: /image|afbeelding/i, label: 'Afbeelding ontbreekt of is te klein', fix: 'Minimaal 800x800 pixels, liefst 1500x1500, product goed in beeld op een witte achtergrond.' },
  { re: /landing|website|url|page/i, label: 'Probleem met de productpagina', fix: 'Check of de link werkt, niet doorverwijst en hetzelfde product met dezelfde prijs toont.' },
  { re: /polic|beleid|restrict/i, label: 'Valt onder een advertentiebeleid', fix: 'Bekijk in Merchant Center bij Diagnose welk beleid het is. Soms is een beoordeling aanvragen genoeg.' }
];

function merchantCards(m: { total: number; notEligible: { id: string; title: string; issue: string; issues: string[] }[] }) {
  const cards: any[] = [];
  const total = Math.max(m.total, m.notEligible.length);
  const notAdv = m.notEligible.filter((p) => p.issues.length > 0 && p.issues.every((i) => NOT_ADVERTISED.test(i)));
  const bad = m.notEligible.filter((p) => !notAdv.includes(p));

  if (notAdv.length) cards.push({
    fingerprint: 'settings:merchant_coverage', detector: 'merchant_not_advertised', module: 'Feed', prio: notAdv.length / total > 0.2 ? 'middel' : 'laag',
    title: `${notAdv.length} producten zitten in geen enkele campagne`,
    why_team: `Deze producten zijn goedgekeurd, maar geen actieve campagne adverteert ze (${Math.round((notAdv.length / total) * 100)}% van de ${total} producten). Dat is geen feedfout. Check of het bewust is: uitverkochte of marge-arme producten mogen eruit, bestsellers niet. Meestal staan ze uitgesloten in een productgroep, in een gepauzeerde campagne of buiten de PMax assetgroepen.`,
    change_text: `Voorbeelden:\n${notAdv.slice(0, 12).map((p) => `· ${p.title}${p.id ? ` (${p.id})` : ''}`).join('\n')}${notAdv.length > 12 ? `\n· en nog ${notAdv.length - 12}` : ''}`,
    change: { type: 'merchant_coverage', count: notAdv.length, sample: notAdv.slice(0, 50).map((p) => ({ id: p.id, title: p.title })) },
    sop_ref: 'Shopping Campaign Health Checklist', impact_value: 0, impact_label: 'Meer producten in beeld', confidence: 'middel'
  });

  if (bad.length) {
    const groups = new Map<string, { label: string; fix: string; items: typeof bad }>();
    for (const p of bad) {
      const raw = p.issues.find((i) => !NOT_ADVERTISED.test(i)) ?? p.issue;
      const f = FIXES.find((x) => x.re.test(raw));
      const key = f ? f.label : raw;
      const g = groups.get(key) ?? { label: f ? f.label : raw, fix: f ? f.fix : 'Bekijk het product in Merchant Center bij Producten, Diagnose.', items: [] };
      g.items.push(p); groups.set(key, g);
    }
    const share = bad.length / total;
    const sorted = [...groups.values()].sort((a, b) => b.items.length - a.items.length);
    cards.push({
      fingerprint: 'settings:merchant', detector: 'merchant_disapproved', module: 'Feed', prio: share > 0.05 ? 'hoog' : 'middel',
      title: `${bad.length} producten afgekeurd door Merchant Center (${(share * 100).toFixed(1).replace('.', ',')}% van de catalogus)`,
      why_team: `PPC OS houdt maximaal 5% afgekeurde producten aan. ${share > 0.05 ? 'Dat zit je nu boven.' : 'Dat zit je nu onder, maar elk afgekeurd product is gemiste omzet.'} Per oorzaak staat hieronder wat je moet doen, met voorbeelden.`,
      change_text: sorted.map((g) => `${g.items.length}x  ${g.label}\n     Oplossing: ${g.fix}\n     Bijvoorbeeld: ${g.items.slice(0, 3).map((p) => p.title || p.id).join(' · ')}`).join('\n\n'),
      change: { type: 'merchant', count: bad.length, groups: sorted.map((g) => ({ label: g.label, fix: g.fix, count: g.items.length, sample: g.items.slice(0, 10).map((p) => ({ id: p.id, title: p.title })) })) },
      sop_ref: 'Merchant Center Reference', impact_value: 0, impact_label: 'Producten weer zichtbaar', confidence: 'hoog'
    });
  }
  return cards;
}
