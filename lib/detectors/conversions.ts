// Conversie verificatie en funnel. Teksten in eigen woorden.
import type { CardDraft } from './index';
import { MICRO, LEAD, type ConvDetail, type Funnel } from '../conversions';

const eur = (n: number) => '€ ' + Math.round(n).toLocaleString('nl-NL');
const pct = (n: number) => Math.round(n * 100) + '%';
const line = (c: ConvDetail) => `"${c.name}" · ${c.category.toLowerCase().replace(/_/g, ' ')} · ${c.primary ? 'primair' : 'secundair'} · ${Math.round(c.conv30)} in 30 dagen`;
const isGa4 = (c: ConvDetail) => c.type.startsWith('GOOGLE_ANALYTICS_4');

export const FUNNEL_RULES = { cartAbandon: 0.75, cartHigh: 0.85, checkoutAbandon: 0.6, checkoutWorse: 0.1, minCheckout: 20, minCart: 30, deviceGap: 0.1 };

export function runConversionChecks(model: 'ecommerce' | 'leadgen', convs: ConvDetail[]): CardDraft[] {
  const out: CardDraft[] = [];
  const primary = convs.filter((c) => c.primary);
  const base = { detector: 'primary_conversions', module: 'Tracking' } as const;

  // Primaire actie die is gestopt met meten
  const stopped = primary.filter((c) => c.conv30 >= 5 && c.conv7 === 0);
  if (stopped.length) out.push({
    ...base, fingerprint: 'conv:stopped', prio: 'kritiek',
    title: `${stopped.length === 1 ? `"${stopped[0].name}" meet` : `${stopped.length} primaire acties meten`} al 7 dagen niets`,
    why_team: 'Deze primaire conversie had de afgelopen 30 dagen wel conversies, maar de laatste 7 dagen nul. Smart Bidding stuurt nu op een gat in de data. Check de tag, de trigger en recente wijzigingen aan de site of checkout.',
    change_text: stopped.map(line).join('\n'), change: { type: 'info' },
    impact_value: 0, impact_label: 'Sturing staat stil', confidence: 'hoog'
  });

  // Micro of vanity acties primair
  const micro = primary.filter((c) => MICRO.includes(c.category));
  if (micro.length) out.push({
    ...base, fingerprint: 'conv:micro_primary', prio: 'hoog',
    title: `${micro.length} tussenstap${micro.length === 1 ? '' : 'pen'} staat als primaire conversie`,
    why_team: `Acties als winkelwagen, checkout of paginaweergave horen secundair te staan. Primair verdunnen ze het signaal voor Smart Bidding, die dan stuurt op goedkope tussenstappen in plaats van ${model === 'ecommerce' ? 'aankopen' : 'leads'}.`,
    change_text: micro.map((c) => `→ secundair  ${line(c)}`).join('\n'),
    change: { type: 'conversions', primary: primary.map((c) => c.resource), suspects: micro.map((c) => c.resource) },
    impact_value: 0, impact_label: 'Zuiverdere sturing', confidence: 'hoog'
  });

  if (model === 'ecommerce') {
    const purchases = primary.filter((c) => c.category === 'PURCHASE');
    if (!purchases.length) out.push({
      ...base, fingerprint: 'conv:no_purchase', prio: 'kritiek',
      title: 'Er staat geen aankoop als primaire conversie',
      why_team: 'Een webshop hoort te sturen op één primaire aankoopconversie met de echte orderwaarde. Zonder die actie weet Smart Bidding niet wat een verkoop is.',
      change_text: convs.length ? convs.map(line).join('\n') : 'Geen actieve conversieacties gevonden', change: { type: 'info' },
      impact_value: 0, impact_label: 'Basis van alle sturing', confidence: 'hoog'
    });
    if (purchases.length > 1) {
      // Bij dubbel: GA4 import naar secundair, de native tag blijft. Anders de actie met minste volume.
      const keep = purchases.find((c) => !isGa4(c)) ?? [...purchases].sort((a, b) => b.conv30 - a.conv30)[0];
      const dup = purchases.filter((c) => c !== keep);
      out.push({
        ...base, fingerprint: 'conv:dup_purchase', prio: 'hoog',
        title: `${purchases.length} primaire aankoopconversies: aankopen worden dubbel geteld`,
        why_team: 'Meerdere primaire aankoopacties (vaak de Google Ads tag plus een GA4 import) tellen dezelfde order twee keer. Smart Bidding ziet dan meer omzet dan er is. Houd één primaire aankoop, bij voorkeur de Google Ads tag, en zet de rest op secundair.',
        change_text: [`blijft       ${line(keep)}`, ...dup.map((c) => `→ secundair  ${line(c)}`)].join('\n'),
        change: { type: 'conversions', primary: primary.map((c) => c.resource), suspects: dup.map((c) => c.resource) },
        impact_value: 0, impact_label: 'Eerlijke ROAS', confidence: 'hoog'
      });
    }
    for (const p of purchases) {
      const avg = p.conv30 ? p.value30 / p.conv30 : 0;
      const flat = p.conv30 >= 5 && (p.value30 === 0 || (p.defaultValue > 0 && Math.abs(avg - p.defaultValue) < 0.01));
      if (p.alwaysDefault || flat) out.push({
        ...base, fingerprint: `conv:no_value:${p.resource}`, prio: 'hoog',
        title: `"${p.name}" geeft geen echte orderwaarde door`,
        why_team: `De aankoop telt ${p.value30 === 0 ? 'geen waarde' : `steeds dezelfde vaste waarde (${eur(p.defaultValue)})`} in plaats van het orderbedrag. Daarmee kun je niet op ROAS sturen. De waarde hoort dynamisch mee te komen uit de dataLayer, samen met een unieke transactie ID.`,
        change_text: line(p), change: { type: 'info' }, impact_value: 0, impact_label: 'ROAS sturing mogelijk', confidence: 'hoog'
      });
      if (p.counting === 'ONE_PER_CLICK') out.push({
        ...base, fingerprint: `conv:counting:${p.resource}`, prio: 'middel',
        title: `"${p.name}" telt één aankoop per klik`,
        why_team: 'Voor aankopen hoort de telling op Elke te staan: elke order is een aparte conversie. Op Eén mis je herhaalaankopen.',
        change_text: line(p), change: { type: 'info' }, impact_value: 0, impact_label: 'Volledige omzet', confidence: 'hoog'
      });
    }
  } else {
    const macro = primary.filter((c) => LEAD.includes(c.category));
    if (!macro.length) out.push({
      ...base, fingerprint: 'conv:no_lead', prio: 'kritiek',
      title: 'Er staat geen lead als primaire conversie',
      why_team: 'Een leadgen account hoort te sturen op een primaire macroconversie: een formulier, een belactie of een afspraak. Liefst later een gekwalificeerde lead uit het CRM.',
      change_text: convs.length ? convs.map(line).join('\n') : 'Geen actieve conversieacties gevonden', change: { type: 'info' },
      impact_value: 0, impact_label: 'Basis van alle sturing', confidence: 'hoog'
    });
    // Eén primaire macro per doelcategorie
    const byCat = new Map<string, ConvDetail[]>();
    macro.forEach((c) => byCat.set(c.category, [...(byCat.get(c.category) ?? []), c]));
    const dups: ConvDetail[] = [];
    const keepers: ConvDetail[] = [];
    for (const list of byCat.values()) {
      if (list.length < 2) continue;
      const keep = list.find((c) => !isGa4(c)) ?? [...list].sort((a, b) => b.conv30 - a.conv30)[0];
      keepers.push(keep); dups.push(...list.filter((c) => c !== keep));
    }
    if (dups.length) out.push({
      ...base, fingerprint: 'conv:dup_lead', prio: 'hoog',
      title: `${dups.length + keepers.length} primaire acties in dezelfde categorie: leads worden dubbel geteld`,
      why_team: 'Per doelcategorie hoort één primaire macroconversie. Een formulier en een belactie mogen allebei primair, maar twee formulieracties (vaak tag plus GA4 import) tellen dezelfde lead dubbel.',
      change_text: [...keepers.map((c) => `blijft       ${line(c)}`), ...dups.map((c) => `→ secundair  ${line(c)}`)].join('\n'),
      change: { type: 'conversions', primary: primary.map((c) => c.resource), suspects: dups.map((c) => c.resource) },
      impact_value: 0, impact_label: 'Eerlijke CPA', confidence: 'hoog'
    });
    const many = macro.filter((c) => c.counting === 'MANY_PER_CLICK');
    if (many.length) out.push({
      ...base, fingerprint: 'conv:counting_lead', prio: 'middel',
      title: `${many.length} leadactie${many.length === 1 ? '' : 's'} telt elke conversie`,
      why_team: 'Voor leads hoort de telling op Eén te staan. Iemand die twee keer het formulier invult, is één lead, niet twee.',
      change_text: many.map(line).join('\n'), change: { type: 'info' }, impact_value: 0, impact_label: 'Eerlijke CPA', confidence: 'hoog'
    });
    const forms = macro.filter((c) => !['IMPORTED_LEAD', 'QUALIFIED_LEAD', 'CONVERTED_LEAD'].includes(c.category) && !c.type.startsWith('UPLOAD'));
    const hasOffline = convs.some((c) => c.type.startsWith('UPLOAD') || ['QUALIFIED_LEAD', 'CONVERTED_LEAD', 'IMPORTED_LEAD'].includes(c.category));
    const formVolume = forms.reduce((t, c) => t + c.conv30, 0);
    if (!hasOffline && formVolume >= 30) out.push({
      ...base, fingerprint: 'conv:offline_hint', prio: 'laag',
      title: 'Genoeg leadvolume voor offline conversies',
      why_team: `Met ${Math.round(formVolume)} leads per maand kan Google sturen op gekwalificeerde leads uit het CRM in plaats van op elk formulier. Dan zoekt Smart Bidding niet meer de goedkoopste, maar de beste leads.`,
      change_text: forms.map(line).join('\n'), change: { type: 'info' }, impact_value: 0, impact_label: 'Betere leads', confidence: 'middel'
    });
  }

  const nonDda = primary.filter((c) => c.attribution && !c.attribution.includes('DATA_DRIVEN') && c.attribution !== 'UNSPECIFIED' && c.attribution !== 'UNKNOWN' && !c.type.startsWith('UPLOAD'));
  if (nonDda.length) out.push({
    ...base, fingerprint: 'conv:attribution', prio: 'laag',
    title: `${nonDda.length} primaire actie${nonDda.length === 1 ? '' : 's'} niet op data driven attributie`,
    why_team: 'Laatste klik attributie geeft campagnes hoger in de funnel te weinig krediet. Data driven is de standaard.',
    change_text: nonDda.map((c) => `${line(c)} · ${c.attribution.toLowerCase().replace(/_/g, ' ')}`).join('\n'), change: { type: 'info' },
    impact_value: 0, impact_label: 'Eerlijker krediet', confidence: 'middel'
  });
  return out;
}

export type FunnelCtx = { aov: number; marge: number | null; vatIncl: boolean; pages?: { url: string; text: string }[]; countries?: string[] };

// Wat er op de gelezen pagina's van de site te vinden is (de checkout zelf lezen we niet)
export function siteChecks(pages: { text: string }[], countries: string[] = ['NL']) {
  const all = pages.map((p) => p.text).join(' \n ').toLowerCase();
  const items: [string, RegExp][] = [
    ['verzendkosten of gratis verzending vermeld', /verzendkosten|gratis (verzending|verzonden|bezorging|bezorgd)|bezorgkosten/],
    ['iDEAL', /\bideal\b/],
    ['achteraf betalen (Klarna, Riverty, in3)', /klarna|achteraf betalen|riverty|\bin3\b/],
    ['PayPal', /paypal/],
    ...(countries.includes('BE') ? [['Bancontact', /bancontact/] as [string, RegExp]] : []),
    ['bestellen als gast of zonder account', /als gast|zonder (een )?account|gastaccount|geen account nodig/],
    ['levertijd', /levertijd|morgen in huis|werkdag|bezorgd binnen|voor \d{1,2}[:.]?\d{0,2} ?(uur)? besteld/],
    ['retour of bedenktijd', /retour|ruilen|bedenktijd|terugsturen/],
    ['keurmerk of reviews', /thuiswinkel|trusted shops|kiyoh|trustpilot|webwinkelkeur|feedback ?company|klantbeoordeling|reviews/]
  ];
  return { found: items.filter(([, r]) => r.test(all)).map(([n]) => n), missing: items.filter(([, r]) => !r.test(all)).map(([n]) => n) };
}

const DEV: Record<string, string> = { MOBILE: 'Mobiel', DESKTOP: 'Desktop', TABLET: 'Tablet' };

export function runFunnelChecks(model: 'ecommerce' | 'leadgen', f: Funnel | null, ctx?: FunnelCtx): CardDraft[] {
  if (model !== 'ecommerce' || !f) return [];
  const out: CardDraft[] = [];
  const base = { detector: 'funnel_leak', module: 'Funnel' } as const;
  if (!f.measured.cart || !f.measured.checkout) {
    out.push({
      ...base, fingerprint: 'funnel:unmeasured', prio: 'middel',
      title: `De funnel is niet te meten: ${!f.measured.cart && !f.measured.checkout ? 'winkelwagen en checkout ontbreken' : !f.measured.cart ? 'winkelwagen ontbreekt' : 'checkout ontbreekt'}`,
      why_team: 'Zonder add_to_cart en begin_checkout als secundaire conversie zie je niet waar bezoekers afhaken: op de productpagina, in de winkelwagen of in de checkout. Voeg ze toe als secundaire acties, dan sturen ze niet mee maar meten ze wel.',
      change: { type: 'info' }, impact_value: 0, impact_label: 'Zicht op de funnel', confidence: 'hoog'
    });
    return out;
  }
  const cartAb = f.cart ? 1 - f.purchase / f.cart : 0;
  const coAb = f.checkout ? 1 - f.purchase / f.checkout : 0;
  const leaky = f.perCampaign.filter((c) => c.cart >= 10 && c.cart > 0 && 1 - c.purchase / c.cart >= 0.85).slice(0, 5);
  const campLines = leaky.map((c) => `${c.name}: ${c.cart} winkelwagens, ${c.purchase} aankopen (${pct(1 - c.purchase / c.cart)} verlaten), ${eur(c.cost)} kosten`);
  // Checkout: melden boven 60%, of als het 10 procentpunt slechter is dan het eigen gemiddelde van de 90 dagen ervoor
  const h = f.history;
  const histAb = h && h.checkout >= FUNNEL_RULES.minCheckout ? Math.max(0, 1 - h.purchase / h.checkout) : null;
  const worse = histAb != null && coAb - histAb >= FUNNEL_RULES.checkoutWorse;
  if (f.checkout >= FUNNEL_RULES.minCheckout && (coAb > FUNNEL_RULES.checkoutAbandon || worse)) out.push({
    ...base, fingerprint: 'funnel:checkout', prio: worse || coAb > 0.75 ? 'hoog' : 'middel',
    title: worse ? `De checkout loopt slechter: ${pct(coAb)} haakt af, normaal ${pct(histAb!)}` : `${pct(coAb)} van de gestarte checkouts wordt geen aankoop`,
    why_team: worse
      ? `Van ${f.checkout} gestarte checkouts werden er ${f.purchase} afgerond (30 dagen, advertentieverkeer). In de 90 dagen daarvoor haakte ${pct(histAb!)} af. Een plotselinge verslechtering wijst meestal op iets dat kapot is: een betaalmethode die niet werkt, gewijzigde verzendkosten, een update van de checkout of een aankoop die niet meer gemeten wordt. Loop de checkout zelf door, op mobiel en desktop, en vergelijk de gemeten aankopen met de orders in de webshop.`
      : `Van ${f.checkout} gestarte checkouts werden er ${f.purchase} afgerond (30 dagen, advertentieverkeer). Boven 60% wijst op frictie: een verplicht account, onverwachte verzendkosten, ontbrekende betaalmethodes of een fout bij betalen. Let op: sommige webshops tellen een checkout al zodra de pagina opent, dan ligt dit percentage van nature hoger. Dit verkeer is al betaald, dus elke verbetering hier is direct winst.`,
    change_text: [`Klikken ${f.clicks} → winkelwagen ${f.cart} → checkout ${f.checkout} → aankoop ${f.purchase}`, ...(histAb != null ? [`Eigen gemiddelde (90 dagen ervoor): ${pct(histAb)} afgehaakt`] : []), ...campLines].join('\n'),
    change: { type: 'info' }, impact_value: 0, impact_label: worse ? 'Checkout slechter dan normaal' : 'Lek in de checkout', confidence: 'hoog'
  });
  if (f.cart >= FUNNEL_RULES.minCart && cartAb > FUNNEL_RULES.cartAbandon) {
    const cartToCo = f.cart ? 1 - f.checkout / f.cart : 0;
    // Waar haken ze af: voor de checkout of in de checkout
    const where = f.checkout > 0 && cartToCo > coAb ? 'het grootste verlies zit tussen winkelwagen en checkout: denk aan verzendkosten die pas in de winkelwagen verschijnen, een levertijd die tegenvalt of twijfel over de prijs.' : 'het grootste verlies zit in de checkout zelf: denk aan een verplicht account, ontbrekende betaalmethodes of een fout bij het betalen.';
    // Mobiel tegenover desktop
    const devLines: string[] = [];
    let devNote = '';
    const ab = (d: { cart: number; purchase: number }) => (d.cart ? 1 - d.purchase / d.cart : 0);
    const dv = (f.devices ?? []).filter((d) => d.cart >= 5);
    for (const d of dv) devLines.push(`${DEV[d.device] ?? d.device} · ${d.cart} winkelwagens · ${d.purchase} aankopen · ${pct(ab(d))} afgehaakt`);
    const mob = dv.find((d) => d.device === 'MOBILE'), desk = dv.find((d) => d.device === 'DESKTOP');
    if (mob && desk && ab(mob) - ab(desk) >= FUNNEL_RULES.deviceGap) devNote = ` Op mobiel haakt ${pct(ab(mob))} af tegen ${pct(ab(desk))} op desktop: test de checkout op een telefoon, daar zit het probleem waarschijnlijk.`;
    // Wat het oplevert als 5 procentpunt minder afhaakt
    const extra = f.cart * 0.05;
    const omzet = extra * (ctx?.aov ?? 0);
    const winst = ctx?.marge ? (omzet / (ctx.vatIncl ? 1.21 : 1)) * ctx.marge : null;
    const money = ctx?.aov ? ` Haakt 5 procentpunt minder af, dan zijn dat ongeveer ${Math.round(extra)} extra aankopen per maand, goed voor ${eur(omzet)} omzet${winst != null ? ` en ${eur(winst)} brutowinst` : ''}, zonder extra advertentiekosten.` : '';
    const site = ctx?.pages?.length ? siteChecks(ctx.pages, ctx.countries) : null;
    out.push({
      ...base, fingerprint: 'funnel:cart', prio: cartAb > FUNNEL_RULES.cartHigh ? 'hoog' : 'middel',
      title: `${pct(cartAb)} van de winkelwagens wordt geen aankoop`,
      why_team: `Van ${f.cart} winkelwagens kwamen er ${f.purchase} aankopen (30 dagen, advertentieverkeer). Gemiddeld haakt zo'n 70% af, dus dit ligt erboven.${money} Controleer eerst de meting: wordt de winkelwagen per klik geteld in plaats van één keer per bezoek, of komen aankopen via iDEAL en PayPal niet terug op de bedankpagina? Vergelijk de gemeten aankopen met de orders in de webshop. Klopt de meting, dan: ${where}${devNote} Staat er nog geen mail voor een verlaten winkelwagen, dan is dat de snelste winst.`,
      change_text: [
        `Klikken ${f.clicks} → winkelwagen ${f.cart} → checkout ${f.checkout} → aankoop ${f.purchase}`,
        ...devLines,
        ...(site?.found.length ? [`Gevonden op de site: ${site.found.join(', ')}`] : []),
        ...(site?.missing.length ? [`Niet gevonden op de site: ${site.missing.join(', ')}`] : []),
        ...campLines
      ].join('\n'),
      change: { type: 'info' }, impact_value: winst != null ? Math.round(winst) : 0, impact_label: winst != null ? `${eur(winst)} winst / mnd bij 5% minder afhakers` : 'Lek na winkelwagen', confidence: f.cart >= 100 ? 'hoog' : 'middel'
    });
  }
  return out;
}
