// Detectoren: vaste regels in code, gebaseerd op de PPC OS SOP's en checklists.
// Geen AI in deze laag: elke kaart is na te rekenen uit de data.

import type { CampaignRow, DailyRow, SearchTermRow, ConversionActionRow } from '../gads';
import { eur, num, pct } from '../format';
import { breakEvenRoas, profitOf, VAT } from '../profit';
import { planPacing } from '../pacing';

export type Account = {
  id: string; naam: string; model: 'ecommerce' | 'leadgen';
  marge: number | null; budget_maand: number | null; target_roas: number | null; target_cpa: number | null;
  value_incl_vat?: boolean | null;
};

export type Campaign = CampaignRow & { cost14: number; conv14: number; value14: number };

export type CardDraft = {
  fingerprint: string; detector: string; module: string;
  prio: 'kritiek' | 'hoog' | 'middel' | 'laag';
  campaign_id?: string; campaign_name?: string;
  title: string; why_team: string; title_client?: string; why_client?: string;
  change_text?: string; change?: unknown; sop_ref: string;
  impact_value: number; impact_label: string; confidence: 'hoog' | 'middel' | 'laag';
  sop_url?: string;
};

export type DetectorInput = {
  account: Account; campaigns: Campaign[]; daily: DailyRow[];
  searchTerms: SearchTermRow[]; negatives: Set<string>; keywords: Set<string>;
  conversions: ConversionActionRow[]; mtdCost: number; today: Date;
  dates: string[]; // laatste 30 kalenderdagen t/m gisteren, oplopend
  brandTerms?: string[];
  keepNgrams?: string[];   // combinaties die het team bewust houdt
};

// Drempels op één plek, zodat ze later in een Methodiek scherm kunnen
export const RULES = {
  budgetLostIsMin: 0.10,          // ontvanger verliest minstens 10% vertoningen door budget
  receiverMinConv: 15,            // ontvanger heeft genoeg data
  donorMinCost: 300,              // donor heeft in 30 dagen minstens zoveel uitgegeven
  donorShare: 0.25,               // max 25% van donorbudget weghalen (SOP: 20 tot 30%)
  receiverStepCap: 0.30,          // ontvanger max x1,3 per stap
  marginalRoasFactor: 0.6,        // extra budget renteert lager dan het gemiddelde
  termCostFactor: 2,              // zoekterm kost 2x referentie CPA zonder conversie
  termMinCost: 10,
  targetMinConv: 30,              // tROAS beoordelen vanaf 30 conversies per maand
  targetGap: 0.20,                // werkelijk mag 20% van target afwijken
  targetStep: 0.10,               // stappen van 10%
  maxPrimaryConversions: 2,       // twee primaire acties is bewust beleid
  pacingTolerance: 0.10
};

const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);
const roas = (v: number, c: number) => (c > 0 ? v / c : 0);
const cpa = (c: number, conv: number) => (conv > 0 ? c / conv : Infinity);
const enabled = (c: Campaign) => c.status === 'ENABLED';

function breakEven(a: Account) {
  return breakEvenRoas(a);
}
const exVat = (a: Account) => (a.value_incl_vat ? VAT : 1);

// 1. Budget herverdelen van verliesgevende naar budgetbeperkte winnaars --------
function budgetReallocation({ account, campaigns }: DetectorInput): CardDraft[] {
  const R = RULES;
  if (account.model === 'ecommerce') {
    const be = breakEven(account);
    if (!be) return [];
    const minRecv = Math.max(be * 1.3, account.target_roas ?? 0);
    const receivers = campaigns.filter((c) => enabled(c) && (c.budget_lost_is ?? 0) >= R.budgetLostIsMin && c.conv30 >= R.receiverMinConv && roas(c.value30, c.cost30) >= minRecv)
      .sort((a, b) => roas(b.value30, b.cost30) - roas(a.value30, a.cost30));
    const donors = campaigns.filter((c) => enabled(c) && c.cost30 >= R.donorMinCost && roas(c.value30, c.cost30) < be && c.budget_daily > 0 && !receivers.includes(c))
      .sort((a, b) => roas(a.value30, a.cost30) - roas(b.value30, b.cost30));
    if (receivers.length && !donors.length) {
      // Geen campagne om budget van te halen: winstgevende campagne verdient extra budget
      const r = receivers[0];
      const extra = round5(r.budget_daily * 0.2);
      const rR = roas(r.value30, r.cost30);
      const profit = extra * 30.4 * ((rR * R.marginalRoasFactor) / exVat(account) * (account.marge ?? 0) - 1);
      if (profit <= 0) return [];
      return [{
        fingerprint: `budget_raise:${r.campaign_id}`, detector: 'budget_raise', module: 'Budget', prio: 'middel',
        campaign_id: r.campaign_id, campaign_name: r.name,
        title: `${r.name} maakt winst maar loopt tegen zijn budget aan`,
        why_team: `ROAS ${num(rR)} bij een break-even van ${num(be)}, en ${pct(r.budget_lost_is)} van de vertoningen gaat verloren door budget. Er is geen campagne onder break-even om budget van te halen. Bespreek met de klant ${eur(extra)} per dag extra (20%). Extra budget levert meestal minder op dan het gemiddelde: gerekend met 60% van de huidige ROAS blijft er naar schatting ${eur(profit)} winst per maand over.`,
        title_client: 'Meer budget voor een campagne die winst maakt',
        why_client: `Deze campagne levert meer op dan hij kost, maar mist verkopen omdat het budget op is. Met ${eur(extra)} per dag extra verwachten we ${eur(profit)} extra winst per maand.`,
        change_text: `${r.name}   budget ${eur(r.budget_daily)} → ${eur(r.budget_daily + extra)} per dag · ${pct(r.budget_lost_is)} verloren door budget`,
        change: { type: 'info' }, sop_ref: 'SOP Handle Budget Limited Campaigns, stap 3',
        impact_value: Math.round(profit), impact_label: `+ ${eur(profit)} winst / mnd`, confidence: r.conv30 >= 30 ? 'middel' : 'laag'
      }];
    }
    if (!receivers.length || !donors.length) return [];
    const r = receivers[0], d = donors[0];
    const shift = round5(Math.min(d.budget_daily * R.donorShare, r.budget_daily * R.receiverStepCap));
    const rR = roas(r.value30, r.cost30), dR = roas(d.value30, d.cost30);
    const deltaRevenue = shift * 30.4 * (rR * R.marginalRoasFactor - dR);
    const profit = (deltaRevenue / exVat(account)) * (account.marge ?? 0);
    if (profit <= 0) return [];
    return [{
      fingerprint: `budget:${d.campaign_id}>${r.campaign_id}`, detector: 'budget_reallocation', module: 'Budget', prio: 'hoog',
      campaign_id: r.campaign_id, campaign_name: r.name,
      title: `Verschuif ${eur(shift)} per dag van ${d.name} naar ${r.name}`,
      why_team: `${d.name} zit over 30 dagen onder break even (ROAS ${num(dR)} bij break even ${num(be)}). ${r.name} haalt ROAS ${num(rR)} en verliest ${pct(r.budget_lost_is)} van de vertoningen door budget. Stap blijft binnen x1,3 voor de ontvanger.`,
      title_client: `Meer budget voor wat goed verkoopt`,
      why_client: `Een campagne levert minder op dan je winstgrens, terwijl een andere campagne goed verkoopt maar te weinig budget heeft. We verschuiven ${eur(shift)} per dag naar de campagne die wel winst maakt.`,
      change_text: `${d.name}   budget ${eur(d.budget_daily)} → ${eur(d.budget_daily - shift)} per dag\n${r.name}   budget ${eur(r.budget_daily)} → ${eur(r.budget_daily + shift)} per dag (x${num((r.budget_daily + shift) / r.budget_daily)})`,
      change: { type: 'budget_shift', from: d.campaign_id, to: r.campaign_id, amount: shift },
      sop_ref: 'SOP Handle Budget Limited Campaigns, stap 3',
      impact_value: Math.round(profit), impact_label: `+ ${eur(profit)} winst / mnd`,
      confidence: r.conv30 >= 30 ? 'hoog' : 'middel'
    }];
  }
  // leadgen: sturen op CPA
  const target = account.target_cpa;
  if (!target) return [];
  const receivers = campaigns.filter((c) => enabled(c) && (c.budget_lost_is ?? 0) >= R.budgetLostIsMin && c.conv30 >= R.receiverMinConv && cpa(c.cost30, c.conv30) <= target)
    .sort((a, b) => cpa(a.cost30, a.conv30) - cpa(b.cost30, b.conv30));
  const donors = campaigns.filter((c) => enabled(c) && c.cost30 >= R.donorMinCost && cpa(c.cost30, c.conv30) > target * 1.3 && c.budget_daily > 0 && !receivers.includes(c))
    .sort((a, b) => cpa(b.cost30, b.conv30) - cpa(a.cost30, a.conv30));
  if (!receivers.length || !donors.length) return [];
  const r = receivers[0], d = donors[0];
  const shift = round5(Math.min(d.budget_daily * R.donorShare, r.budget_daily * R.receiverStepCap));
  const rC = cpa(r.cost30, r.conv30), dC = cpa(d.cost30, d.conv30);
  const leads = shift * 30.4 * (R.marginalRoasFactor / rC - (isFinite(dC) ? 1 / dC : 0));
  if (leads <= 0) return [];
  return [{
    fingerprint: `budget:${d.campaign_id}>${r.campaign_id}`, detector: 'budget_reallocation', module: 'Budget', prio: 'hoog',
    campaign_id: r.campaign_id, campaign_name: r.name,
    title: `Verschuif ${eur(shift)} per dag van ${d.name} naar ${r.name}`,
    why_team: `${d.name} heeft een CPA van ${isFinite(dC) ? eur(dC) : 'geen conversies'} bij een doel van ${eur(target)}. ${r.name} haalt ${eur(rC)} per lead en verliest ${pct(r.budget_lost_is)} van de vertoningen door budget.`,
    title_client: 'Meer budget voor de campagne die de goedkoopste aanvragen oplevert',
    why_client: `We verschuiven ${eur(shift)} per dag naar de campagne die aanvragen onder je doelprijs oplevert.`,
    change_text: `${d.name}   budget ${eur(d.budget_daily)} → ${eur(d.budget_daily - shift)} per dag\n${r.name}   budget ${eur(r.budget_daily)} → ${eur(r.budget_daily + shift)} per dag`,
    change: { type: 'budget_shift', from: d.campaign_id, to: r.campaign_id, amount: shift },
    sop_ref: 'SOP Handle Budget Limited Campaigns, stap 3',
    impact_value: Math.round(leads * target), impact_label: `+ ${num(leads, 0)} leads / mnd`,
    confidence: r.conv30 >= 30 ? 'hoog' : 'middel'
  }];
}

// 2. N-gram analyse: woordcombinaties die geld kosten zonder conversie -------
// Volgens PPC OS: uitsluiten op prestaties via N-grams als woordgroep, nooit op een losse zoekterm.
const STOP = new Set(['de', 'het', 'een', 'en', 'of', 'voor', 'van', 'in', 'met', 'op', 'te', 'aan', 'bij', 'naar', 'om', 'tot', 'uit', 'je', 'jouw', 'mijn', 'die', 'dat', 'is', 'the', 'for', 'and', 'to', 'a', 'of', 'in', 'der', 'die', 'das', 'und', 'mit', 'für']);
function ngrams(term: string) {
  const w = term.split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= w.length; i++) {
    const g = w.slice(i, i + n);
    if (g.every((x) => STOP.has(x) || x.length < 2)) continue;
    out.add(g.join(' '));
  }
  return out;
}

function ngramWaste({ account, campaigns, searchTerms, negatives, keywords, brandTerms = [], keepNgrams = [] }: DetectorInput): CardDraft[] {
  // Drempel volgens PPC OS: CPA accounts 2x target CPA, ROAS accounts 2x gemiddelde orderwaarde, zonder conversies
  const totConv = campaigns.reduce((s, c) => s + c.conv30, 0);
  const totValue = campaigns.reduce((s, c) => s + c.value30, 0);
  const totCost = campaigns.reduce((s, c) => s + c.cost30, 0);
  let ref: number | null = null; let refLabel = '';
  if (account.model === 'leadgen') {
    ref = account.target_cpa ?? (totConv > 0 ? totCost / totConv : null); refLabel = 'target CPA';
  } else {
    ref = totConv > 0 ? totValue / totConv : null; refLabel = 'gemiddelde orderwaarde';
  }
  if (!ref || !searchTerms.length) return [];
  const refCpa = ref;
  const threshold = Math.max(15, ref * 2);
  // merktermen eerst uit de data
  searchTerms = searchTerms.filter((t) => !brandTerms.some((b) => t.term.includes(b)));

  // zoektermen over campagnes heen samenvoegen
  const terms = new Map<string, { cost: number; conv: number; clicks: number }>();
  for (const t of searchTerms) {
    const cur = terms.get(t.term) ?? { cost: 0, conv: 0, clicks: 0 };
    cur.cost += t.cost; cur.conv += t.conv; cur.clicks += t.clicks;
    terms.set(t.term, cur);
  }
  const grams = new Map<string, { cost: number; conv: number; terms: string[] }>();
  const converting = new Set<string>();
  for (const [term, m] of terms) {
    for (const g of ngrams(term)) {
      const cur = grams.get(g) ?? { cost: 0, conv: 0, terms: [] };
      cur.cost += m.cost; cur.conv += m.conv; cur.terms.push(term);
      grams.set(g, cur);
      if (m.conv > 0) converting.add(g);
    }
  }
  const kw = [...keywords];
  const keep = new Set(keepNgrams.map((k) => k.toLowerCase()));
  const blocked = (g: string) => keep.has(g) || negatives.has(g) || kw.some((k) => (' ' + k + ' ').includes(' ' + g + ' ')) || brandTerms.some((b) => g.includes(b) || b.includes(g));
  let cands = [...grams.entries()]
    .filter(([g, v]) => v.conv === 0 && !converting.has(g) && v.cost >= threshold && v.terms.length >= 3 && !blocked(g))
    .sort((a, b) => b[1].cost - a[1].cost);
  // langere combinaties weglaten als een kortere ze al dekt
  const chosen: [string, { cost: number; conv: number; terms: string[] }][] = [];
  for (const c of cands) {
    if (chosen.some(([g]) => (' ' + c[0] + ' ').includes(' ' + g + ' '))) continue;
    chosen.push(c);
    if (chosen.length >= 15) break;
  }
  if (!chosen.length) return [];
  const covered = new Set(chosen.flatMap(([, v]) => v.terms));
  const total = [...covered].reduce((s, t) => s + (terms.get(t)?.cost ?? 0), 0);
  const saving = total * 0.8;
  return [{
    fingerprint: 'searchterms:ngram', detector: 'ngram_waste', module: 'Zoektermen', prio: total >= refCpa * 3 ? 'hoog' : 'middel',
    title: `Sluit ${chosen.length} woordcombinaties uit die samen ${eur(total)} kostten zonder conversie`,
    why_team: `N-gram analyse over ${terms.size} zoektermen (30 dagen). Drempel: ${eur(threshold)} zonder conversie per combinatie (2x ${refLabel} ${eur(refCpa)}), minimaal 3 verschillende zoektermen. Merktermen, combinaties uit converterende termen en actieve zoekwoorden zijn weggelaten.`,
    title_client: 'Stoppen met zoekopdrachten die niets opleveren',
    why_client: `Zoekopdrachten met bepaalde woorden kostten de afgelopen maand samen ${eur(total)} zonder verkoop of aanvraag. We sluiten die woorden uit, zodat het budget naar betere zoekopdrachten gaat.`,
    change_text: `Gedeelde lijst "Niet converterend (N-gram)", matchtype woordgroep, koppelen aan alle zoek, Shopping en PMax campagnes\n${chosen.map(([g, v]) => `"${g}"   ${eur(v.cost)} · ${v.terms.length} zoektermen`).join('\n')}`,
    change: { type: 'ngram_negatives', match: 'PHRASE', list: 'Niet converterend (N-gram)', ngrams: chosen.map(([g, v]) => ({ ngram: g, cost: Math.round(v.cost * 100) / 100, clicks: v.terms.reduce((t, x) => t + (terms.get(x)?.clicks ?? 0), 0), terms: v.terms.map((x) => ({ term: x, cost: Math.round((terms.get(x)?.cost ?? 0) * 100) / 100, clicks: terms.get(x)?.clicks ?? 0 })).sort((a, b) => b.cost - a.cost).slice(0, 25), termCount: v.terms.length })) },
    sop_ref: 'SOP Run N-gram Analysis',
    impact_value: Math.round(saving), impact_label: `+ ${eur(saving)} winst / mnd`,
    confidence: 'hoog'
  }];
}

// 3. Target ROAS / CPA ver van de werkelijkheid ---------------------------------
function targetGaps({ account, campaigns }: DetectorInput): CardDraft[] {
  const out: CardDraft[] = [];
  const be = breakEven(account);
  for (const c of campaigns.filter(enabled)) {
    if (c.target_roas && be && c.target_roas < be * 0.95 && c.conv30 >= 10) {
      // Het doel zelf ligt onder break-even: Google mag dan verkopen met verlies inkopen
      const next = Math.round(Math.min(be, c.target_roas * 1.2) * 100) / 100;
      out.push({
        fingerprint: `troas_be:${c.campaign_id}`, detector: 'target_gap', module: 'Biedingen', prio: 'hoog',
        campaign_id: c.campaign_id, campaign_name: c.name,
        title: `Doel ROAS van ${c.name} ligt onder break-even: verhoog van ${pct(c.target_roas)} naar ${pct(next)}`,
        why_team: `Met een doel van ${pct(c.target_roas)} mag Google verkopen inkopen die geld kosten: break-even ligt op ${pct(be)}. ${next < be ? 'Een te grote sprong zet de campagne opnieuw in de leerfase, daarom gaat het in stappen van maximaal 20%. De volgende stap volgt na 14 dagen.' : 'Na deze stap staat het doel op break-even.'}`,
        title_client: 'Niet meer bieden op verkopen die geld kosten', why_client: 'Het doel van deze campagne stond lager dan je winstgrens. We zetten het stap voor stap op een niveau waarop elke verkoop iets oplevert.',
        change_text: `${c.name}   doel ROAS ${pct(c.target_roas)} → ${pct(next)} · break-even ${pct(be)}`,
        change: { type: 'troas', campaign_id: c.campaign_id, from: c.target_roas, to: next, exact: true },
        sop_ref: 'SOP Handle Budget Limited Campaigns, stap 4',
        impact_value: Math.max(0, Math.round(-(profitOf(c.value30, c.cost30, account) ?? 0) * 0.3)), impact_label: 'Geen verkopen meer onder de winstgrens', confidence: 'hoog'
      });
    } else if (!c.target_roas && be && /MAXIMIZE_CONVERSION_VALUE/.test(String(c.bidding)) && c.conv30 >= 15 && roas(c.value30, c.cost30) < be) {
      // Maximale conversiewaarde zonder doel en onder break-even: Google koopt alles wat waarde oplevert, ook met verlies
      const actual30 = roas(c.value30, c.cost30);
      const next = Math.round(Math.min(be, actual30 * 1.2) * 100) / 100;
      out.push({
        fingerprint: `troas_set:${c.campaign_id}`, detector: 'target_gap', module: 'Biedingen', prio: 'hoog',
        campaign_id: c.campaign_id, campaign_name: c.name,
        title: `${c.name} draait zonder doel onder break-even: zet een doel ROAS van ${pct(next)}`,
        why_team: `Werkelijke ROAS over 30 dagen is ${num(actual30)} bij een break-even van ${num(be)}, zonder doel ROAS. Het doel start dicht bij wat de campagne nu haalt, zodat het volume niet in één keer wegvalt. Daarna gaat het in stappen richting break-even.`,
        title_client: 'Een winstgrens instellen voor deze campagne', why_client: 'Deze campagne had geen ondergrens voor rendement. We stellen er een in, zodat Google gerichter kiest welke verkopen het waard zijn.',
        change_text: `${c.name}   zonder doel → doel ROAS ${pct(next)} · break-even ${pct(be)}`,
        change: { type: 'troas', campaign_id: c.campaign_id, from: null, to: next, set_new: true },
        sop_ref: 'SOP Handle Budget Limited Campaigns, stap 4',
        impact_value: Math.max(0, Math.round(-(profitOf(c.value30, c.cost30, account) ?? 0) * 0.3)), impact_label: 'Minder verlies, minder volume', confidence: 'middel'
      });
    } else if (be && account.model === 'ecommerce' && /^(MAXIMIZE_CONVERSIONS|TARGET_CPA)$/.test(String(c.bidding)) && c.conv30 >= 15 && c.value30 > 0) {
      out.push({
        fingerprint: `bid_value:${c.campaign_id}`, detector: 'bidding_value', module: 'Biedingen', prio: 'middel',
        campaign_id: c.campaign_id, campaign_name: c.name,
        title: `${c.name} biedt op aantal verkopen, niet op omzet`,
        why_team: `Deze campagne gebruikt ${String(c.bidding).toLowerCase().replace(/_/g, ' ')}. Google ziet een verkoop van 10 euro dan als even waardevol als een van 500 euro. Met conversiewaarde in de meting (${eur(c.value30)} in 30 dagen) kan de campagne op winst sturen: zet hem op Maximale conversiewaarde, eerst zonder doel en na 2 tot 4 weken met een doel ROAS rond break-even (${pct(be)}).`,
        change_text: `${c.name}   ${String(c.bidding).toLowerCase().replace(/_/g, ' ')} → maximale conversiewaarde`,
        change: { type: 'info' }, sop_ref: 'Bidding Strategy Reference',
        impact_value: 0, impact_label: 'Sturen op omzet en winst', confidence: 'middel'
      });
    }
    if (c.conv30 < RULES.targetMinConv) continue;
    if (c.target_roas && be && c.target_roas >= be * 0.95) {
      const actual14 = roas(c.value14, c.cost14);
      const actual30 = roas(c.value30, c.cost30);
      if (c.cost14 > 0 && actual14 < be) {
        const next = c.target_roas * (1 + RULES.targetStep);
        out.push({
          fingerprint: `troas_up:${c.campaign_id}`, detector: 'target_gap', module: 'Biedingen', prio: 'middel',
          campaign_id: c.campaign_id, campaign_name: c.name,
          title: `Verhoog tROAS van ${pct(c.target_roas)} naar ${pct(next)} op ${c.name}`,
          why_team: `Werkelijke ROAS over 14 dagen is ${num(actual14)}, onder break even ${num(be)}. Een stap van 10% maakt het algoritme selectiever zonder lange leerfase. Check vooraf of de campagne niet in leren staat.`,
          title_client: 'Strenger sturen op winst', why_client: 'Deze campagne verkoopt nu onder je winstgrens. We laten Google strenger kiezen op welke zoekopdrachten we bieden.',
          change_text: `${c.name}   tROAS ${pct(c.target_roas)} → ${pct(next)} (+10%)`,
          change: { type: 'troas', campaign_id: c.campaign_id, from: c.target_roas, to: next },
          sop_ref: 'SOP Handle Budget Limited Campaigns, stap 4',
          impact_value: Math.round(c.cost30 * 0.1 * (account.marge ?? 0)), impact_label: 'Minder verlies, minder volume', confidence: 'middel'
        });
      } else if (actual30 > c.target_roas * (1 + RULES.targetGap) && (c.budget_lost_is ?? 0) < RULES.budgetLostIsMin && actual30 > be * 1.3) {
        const next = c.target_roas * (1 - RULES.targetStep);
        const gain = (profitOf(c.value30, c.cost30, account) ?? 0) * 0.1;
        if (gain > 0) out.push({
          fingerprint: `troas_down:${c.campaign_id}`, detector: 'target_gap', module: 'Biedingen', prio: 'middel',
          campaign_id: c.campaign_id, campaign_name: c.name,
          title: `Verlaag tROAS van ${pct(c.target_roas)} naar ${pct(next)} op ${c.name} voor meer volume`,
          why_team: `Werkelijke ROAS ${num(actual30)} ligt ruim boven het target en boven break even, zonder budgetbeperking. Het target remt nu groei af.`,
          title_client: 'Meer verkopen uit een campagne die ruim winstgevend is', why_client: 'Deze campagne doet het beter dan nodig. We geven Google iets meer ruimte om extra verkopen te halen, nog steeds boven je winstgrens.',
          change_text: `${c.name}   tROAS ${pct(c.target_roas)} → ${pct(next)} (−10%)`,
          change: { type: 'troas', campaign_id: c.campaign_id, from: c.target_roas, to: next },
          sop_ref: 'SOP Handle Budget Limited Campaigns, stap 4',
          impact_value: Math.round(gain), impact_label: `+ ${eur(gain)} winst / mnd`, confidence: 'middel'
        });
      }
    }
    if (c.target_cpa && account.target_cpa) {
      const actual = cpa(c.cost14, c.conv14);
      if (isFinite(actual) && actual > account.target_cpa * (1 + RULES.targetGap)) {
        const next = c.target_cpa * (1 - RULES.targetStep);
        out.push({
          fingerprint: `tcpa_down:${c.campaign_id}`, detector: 'target_gap', module: 'Biedingen', prio: 'middel',
          campaign_id: c.campaign_id, campaign_name: c.name,
          title: `Verlaag tCPA van ${eur(c.target_cpa)} naar ${eur(next)} op ${c.name}`,
          why_team: `CPA over 14 dagen is ${eur(actual)}, meer dan 20% boven het klantdoel van ${eur(account.target_cpa)}.`,
          title_client: 'Aanvragen goedkoper maken', why_client: 'Aanvragen uit deze campagne zijn duurder dan je doel. We sturen Google bij naar een lagere prijs per aanvraag.',
          change_text: `${c.name}   tCPA ${eur(c.target_cpa)} → ${eur(next)} (−10%)`,
          change: { type: 'tcpa', campaign_id: c.campaign_id, from: c.target_cpa, to: next },
          sop_ref: 'SOP Handle Budget Limited Campaigns, stap 4',
          impact_value: Math.round((actual - account.target_cpa) * c.conv30 * 0.3), impact_label: 'Lagere prijs per lead', confidence: 'middel'
        });
      }
    }
  }
  return out;
}

// 4. Te veel primaire conversieacties -------------------------------------------
function primaryConversions({ conversions }: DetectorInput): CardDraft[] {
  const primary = conversions.filter((c) => c.primary_for_goal);
  if (primary.length <= RULES.maxPrimaryConversions) return [];
  const core = ['PURCHASE', 'PHONE_CALL_LEAD', 'SUBMIT_LEAD_FORM', 'IMPORTED_LEAD', 'QUALIFIED_LEAD', 'CONVERTED_LEAD', 'CONTACT', 'BOOK_APPOINTMENT'];
  const suspects = primary.filter((c) => !core.includes(c.category));
  return [{
    fingerprint: 'conversions:primary', detector: 'primary_conversions', module: 'Tracking', prio: 'middel',
    title: `${primary.length} primaire conversieacties: check welke naar secundair kan`,
    why_team: `Twee primaire acties (bijvoorbeeld aankoop plus belletjes) is normaal beleid. Vanaf drie stuurt Smart Bidding ook op acties die geen omzet of lead zijn. ${suspects.length ? 'Kandidaten op basis van categorie staan hieronder.' : 'Geen duidelijke kandidaat op categorie, beoordeel handmatig.'}`,
    title_client: 'Google laten sturen op wat echt telt',
    why_client: 'Google telt nu ook dingen als conversie die geen verkoop of aanvraag zijn. We zorgen dat Google alleen stuurt op wat jou echt iets oplevert.',
    change_text: primary.map((c) => `${suspects.includes(c) ? '→ secundair?  ' : 'blijft        '}"${c.name}" (${c.category.toLowerCase()})`).join('\n'),
    change: { type: 'conversions', primary: primary.map((c) => c.resource), suspects: suspects.map((c) => c.resource) },
    sop_ref: 'Tracking Specialist, module Doelen',
    impact_value: 0, impact_label: 'Zuiverdere sturing', confidence: suspects.length ? 'hoog' : 'middel'
  }];
}

// helpers voor daggegevens
function dayTotals(daily: DailyRow[], dates: string[]) {
  const m = new Map<string, { cost: number; conv: number; impr: number }>();
  for (const dt of dates) m.set(dt, { cost: 0, conv: 0, impr: 0 });
  for (const d of daily) {
    const cur = m.get(d.date) ?? { cost: 0, conv: 0, impr: 0 };
    cur.cost += d.cost; cur.conv += d.conv; cur.impr += d.impr;
    m.set(d.date, cur);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

// 5. Conversiemeting valt weg ---------------------------------------------------
function trackingDrop({ daily, dates }: DetectorInput): CardDraft[] {
  const days = dayTotals(daily, dates);
  if (days.length < 16) return [];
  const last2 = days.slice(-2);
  const base = days.slice(-16, -2);
  const avg = base.reduce((s, [, v]) => s + v.conv, 0) / base.length;
  const conv2 = last2.reduce((s, [, v]) => s + v.conv, 0);
  const cost2 = last2.reduce((s, [, v]) => s + v.cost, 0);
  if (avg < 1 || conv2 > 0 || cost2 <= 0) return [];
  return [{
    fingerprint: 'tracking:drop', detector: 'tracking_drop', module: 'Tracking', prio: 'kritiek',
    title: 'Geen conversies meer gemeten sinds twee dagen',
    why_team: `Gemiddeld ${num(avg, 1)} conversies per dag in de twee weken ervoor, nu 0 bij ${eur(cost2)} kosten. Check tag, consent mode en de site checkout voordat Smart Bidding gaat bijsturen.`,
    title_client: 'We controleren je conversiemeting',
    why_client: 'Er komen sinds twee dagen geen verkopen of aanvragen binnen in Google Ads. We kijken direct of de meting nog goed werkt.',
    change_text: 'Controleren: Google tag / GTM, consent mode, bedankpagina, conversieacties status',
    change: { type: 'check', what: 'tracking' }, sop_ref: 'Tracking Specialist',
    impact_value: 0, impact_label: 'Direct oppakken', confidence: 'hoog'
  }];
}

// 6. Campagne krijgt geen vertoningen meer --------------------------------------
export const NOIMPR_RULES = { minAvgImpr: 10, maxZeroDays: 2, minWeekCost: 10 };

function noImpressions({ campaigns, daily, dates }: DetectorInput): CardDraft[] {
  if (dates.length < 15) return [];
  const yesterday = dates[dates.length - 1];
  const prev14 = dates.slice(-15, -1);
  const prev7 = new Set(dates.slice(-8, -1));
  const out: CardDraft[] = [];
  for (const c of campaigns.filter(enabled)) {
    const rows = daily.filter((d) => d.campaign_id === c.campaign_id);
    const y = rows.find((d) => d.date === yesterday);
    if (y && y.impr > 0) continue;
    const byDate = new Map(rows.map((d) => [d.date, d]));
    const impr14 = prev14.map((d) => byDate.get(d)?.impr ?? 0);
    const avgImpr = impr14.reduce((t, n) => t + n, 0) / prev14.length;
    const zeroDays = impr14.filter((n) => n === 0).length;
    const weekCost = rows.filter((d) => prev7.has(d.date)).reduce((t, d) => t + d.cost, 0);
    // Kleine campagnes, zoals merkcampagnes van kleinere bedrijven, hebben vaker een dag zonder vertoningen: dat is normaal
    if (avgImpr < NOIMPR_RULES.minAvgImpr || zeroDays > NOIMPR_RULES.maxZeroDays || weekCost < NOIMPR_RULES.minWeekCost) continue;
    out.push({
      fingerprint: `noimpr:${c.campaign_id}`, detector: 'no_impressions', module: 'Bereik', prio: weekCost >= 50 || avgImpr >= 100 ? 'kritiek' : 'hoog',
      campaign_id: c.campaign_id, campaign_name: c.name,
      title: `${c.name} kreeg gisteren geen vertoningen`,
      why_team: `Normaal ${Math.round(avgImpr)} vertoningen per dag en ${eur(weekCost)} per week, gisteren niets.`,
      title_client: 'We controleren een campagne die stil valt',
      why_client: 'Een van je campagnes werd gisteren niet getoond. We zoeken uit waarom en lossen het op.',
      change_text: '',
      change: { type: 'check', what: 'delivery', channel: String(c.channel), avgImpr: Math.round(avgImpr), weekCost: Math.round(weekCost) }, sop_ref: 'Account Auditor',
      impact_value: 0, impact_label: 'Direct oppakken', confidence: 'hoog'
    });
  }
  return out;
}

// 7. Maandbudget loopt uit de pas -----------------------------------------------
function pacing({ account, campaigns, mtdCost, today }: DetectorInput): CardDraft[] {
  if (!account.budget_maand) return [];
  const day = today.getDate();
  if (day < 5) return [];
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const projected = (mtdCost / day) * daysInMonth;
  const ratio = projected / account.budget_maand;
  if (Math.abs(ratio - 1) <= RULES.pacingTolerance) return [];
  const over = ratio > 1;
  const daysLeft = daysInMonth - day + 1;
  const needed = Math.max(0, (account.budget_maand - mtdCost) / daysLeft);
  const be = account.model === 'ecommerce' ? breakEven(account) : null;
  const plan = planPacing(campaigns.filter(enabled).map((c) => ({ id: c.campaign_id, name: c.name, budget: c.budget_daily, cost30: c.cost30, value30: c.value30, conv30: c.conv30, lostIs: Number(c.budget_lost_is ?? 0) })), needed, be);
  const week = `${today.getFullYear()}-${today.getMonth() + 1}-w${Math.ceil(day / 7)}`;
  const head = `Uitgegeven deze maand: ${eur(mtdCost)}. Verwachting aan het eind van de maand: ${eur(projected)} tegen een budget van ${eur(account.budget_maand)}. Nodig voor de rest van de maand: ${eur(needed)} per dag, ingesteld is ${eur(plan.current)}.`;
  if (plan.direction === 'goed') return [];
  if (!plan.changes.length) {
    // Onderbesteding zonder zinvolle plek voor extra budget: eerlijk melden in plaats van toch verdelen
    return [{
      fingerprint: `pacing:${week}:under-none`, detector: 'pacing_info', module: 'Budget', prio: 'middel',
      title: `Maandbudget wordt naar verwachting ${pct(1 - ratio)} onderbesteed, maar meer dagbudget helpt nu niet`,
      why_team: `${head} ${plan.note} Wil de klant het budget toch benutten, kijk dan naar een minder streng doel ROAS bij campagnes boven break-even, meer producten of zoekwoorden, of een nieuwe campagne.`,
      title_client: 'Er blijft budget liggen, en dat is bewust',
      why_client: 'Je advertenties geven deze maand minder uit dan afgesproken. Meer budget zou nu naar advertenties gaan die geen winst opleveren. We bespreken graag hoe we het wel zinvol kunnen inzetten.',
      change_text: campaigns.filter(enabled).slice(0, 8).map((c) => `${c.name} · ${eur(c.cost30 / 30)} per dag besteed van ${eur(c.budget_daily)}${be && c.cost30 > 0 ? ` · ROAS ${num(c.value30 / c.cost30)}` : ''}`).join('\n'),
      change: { type: 'info' }, sop_ref: 'Budget Auditor, module Pacing',
      impact_value: 0, impact_label: 'Budget bewust niet ingezet', confidence: 'middel'
    }];
  }
  return [{
    fingerprint: `pacing:${week}:${over ? 'over' : 'under'}`, detector: 'pacing', module: 'Budget', prio: over ? 'hoog' : 'middel',
    title: over ? `Maandbudget dreigt ${pct(ratio - 1)} te worden overschreden` : `Maandbudget wordt naar verwachting ${pct(1 - ratio)} onderbesteed`,
    why_team: `${head} ${over
      ? (be ? 'Afremmen gebeurt eerst bij campagnes onder break-even (tot 30%), daarna rond break-even, en winstgevende campagnes als laatste.' : 'De dagbudgetten gaan naar rato omlaag.')
      : (be ? 'Extra budget gaat alleen naar campagnes die winst maken en tegen hun budget aanlopen.' : 'Extra budget gaat alleen naar campagnes die hun budget opmaken.')} ${over && be ? 'Verder maximaal 15% per campagne per keer.' : 'Maximaal 15% per campagne per keer.'}${plan.note ? ` ${plan.note}.` : ''}`,
    title_client: over ? 'Je budget netjes binnen de afspraak houden' : 'Je budget volledig benutten',
    why_client: over ? 'Je advertenties geven deze maand sneller uit dan afgesproken. We remmen eerst af waar het het minst oplevert.' : 'Er blijft deze maand budget liggen. We zetten het in bij de campagnes die het meeste opleveren.',
    change_text: plan.changes.map((c) => `${c.name}   ${eur(c.from)} → ${eur(c.to)} per dag · ${c.reason}`).join('\n'),
    change: { type: 'pacing', projected, budget: account.budget_maand, be },
    sop_ref: 'Budget Auditor, module Pacing',
    impact_value: 0, impact_label: over ? 'Binnen budget blijven' : 'Budget benutten waar het rendeert', confidence: 'hoog'
  }];
}

// primaryConversions is vervangen door de uitgebreide conversiechecks in detectors/conversions.ts
export const DETECTORS = [trackingDrop, noImpressions, budgetReallocation, ngramWaste, targetGaps, pacing];

export function runDetectors(input: DetectorInput): CardDraft[] {
  const out: CardDraft[] = [];
  for (const d of DETECTORS) {
    try { out.push(...d(input)); } catch (e) { console.error('detector', d.name, e); }
  }
  return out;
}

export function scoreFrom(cards: { prio: string }[]) {
  const w: Record<string, number> = { kritiek: 15, hoog: 8, middel: 4, laag: 1 };
  return Math.max(0, 100 - cards.reduce((s, c) => s + (w[c.prio] ?? 0), 0));
}
