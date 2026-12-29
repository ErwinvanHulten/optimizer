// Fase 7 checks. Drempels volgens PPC OS:
// - Zoekwoord pauzeren: 100+ klikken, 0 conversies en minimaal 2x target CPA (of 2x orderwaarde) besteed (Keyword Performance Analysis, Q4)
// - Zoekterm promoten: 2+ conversies, 50+ vertoningen, nog geen zoekwoord, geen merkterm, als exact (SOP Manage PMax Search Term Routing)
// - Lijsten: Irrelevant en N-gram aan alle campagnes, Merk aan niet merk zoekcampagnes (SOP Build Search Campaign Structure)
import type { CardDraft } from './index';
import type { ExtraData } from '../gads-extra';

const eur = (n: number) => '€ ' + Math.round(n).toLocaleString('nl-NL');
const norm = (t: string) => t.toLowerCase().replace(/[+"\[\]]/g, '').replace(/\s+/g, ' ').trim();
const words = (t: string) => norm(t).split(' ').filter(Boolean);

export const EXTRA_RULES = { pauseMinClicks: 100, pauseRefMultiple: 2, promoteMinConv: 2, promoteMinImpr: 50, productRefMultiple: 2, productMinClicks: 20 };
const LISTS = { irrelevant: 'Irrelevant', ngram: 'Niet converterend (N-gram)', brand: 'Merk uitsluitingen' };

type Camp = { campaign_id: string; name: string; channel: string; status: string; conv30: number; cost30: number; value30: number };
type Ctx = { model: 'ecommerce' | 'leadgen'; campaigns: Camp[]; brandTerms: string[]; aov: number; targetCpa: number | null; breakEven: number | null };

function ref(ctx: Ctx) {
  if (ctx.model === 'leadgen' && ctx.targetCpa) return ctx.targetCpa;
  return ctx.aov > 0 ? ctx.aov : 0;
}

// Negatief zoekwoord blokkeert zoekwoord?
export function blocks(neg: string, match: string, kw: string) {
  const n = words(neg), k = words(kw);
  if (!n.length || !k.length) return false;
  if (match === 'EXACT') return n.join(' ') === k.join(' ');
  if (match === 'PHRASE') return (' ' + k.join(' ') + ' ').includes(' ' + n.join(' ') + ' ');
  return n.every((w) => k.includes(w)); // breed: alle woorden, in willekeurige volgorde
}

export function runExtraChecks(x: ExtraData, ctx: Ctx): CardDraft[] {
  const out: CardDraft[] = [];
  const enabled = ctx.campaigns.filter((c) => c.status === 'ENABLED');
  const isBrand = (t: string) => ctx.brandTerms.some((b) => b && norm(t).includes(b));
  const brandCampaigns = new Set((x.activeKeywords ?? []).filter((k) => isBrand(k.text)).map((k) => k.campaignId));
  const r = ref(ctx);

  // 1. Lijsten aan nieuwe campagnes koppelen
  if (x.sets && x.links) {
    const linked = new Map<string, Set<string>>();
    x.links.forEach((l) => { if (!linked.has(l.setName)) linked.set(l.setName, new Set()); linked.get(l.setName)!.add(l.campaignId); });
    const todo: { list: string; setRn: string; campaigns: { id: string; name: string }[] }[] = [];
    for (const [key, name] of Object.entries(LISTS)) {
      const set = x.sets.find((s) => s.name === name);
      if (!set) continue;
      const targets = enabled.filter((c) => key === 'brand'
        ? c.channel === 'SEARCH' && !brandCampaigns.has(c.campaign_id)
        : ['SEARCH', 'SHOPPING', 'PERFORMANCE_MAX'].includes(c.channel));
      const missing = targets.filter((c) => !linked.get(name)?.has(c.campaign_id));
      if (missing.length) todo.push({ list: name, setRn: set.rn, campaigns: missing.map((c) => ({ id: c.campaign_id, name: c.name })) });
    }
    if (todo.length) out.push({
      fingerprint: 'lists:unlinked', detector: 'lists_unlinked', module: 'Zoektermen', prio: 'middel',
      title: `${todo.reduce((t, l) => t + l.campaigns.length, 0)} koppelingen met uitsluitingslijsten ontbreken`,
      why_team: 'Nieuwe of eerder overgeslagen campagnes hangen niet aan de gedeelde uitsluitingslijsten. Daardoor lopen ze buiten alles wat al is uitgesloten. De lijsten Irrelevant en N-gram horen aan alle zoek, Shopping en PMax campagnes, de merklijst aan alle niet merk zoekcampagnes.',
      change_text: todo.map((l) => `"${l.list}" → ${l.campaigns.map((c) => c.name).join(', ')}`).join('\n'),
      change: { type: 'link_lists', links: todo.map((l) => ({ list: l.list, setRn: l.setRn, campaignIds: l.campaigns.map((c) => c.id) })) },
      sop_ref: 'SOP Build Search Campaign Structure', impact_value: 0, impact_label: 'Geen gaten in uitsluitingen', confidence: 'hoog'
    });
  }

  // 2. Zoekwoorden pauzeren
  if (x.keywords60 && r > 0) {
    const cand = x.keywords60.filter((k) => k.conv === 0 && k.clicks >= EXTRA_RULES.pauseMinClicks && k.cost >= EXTRA_RULES.pauseRefMultiple * r && !isBrand(k.text))
      .sort((a, b) => b.cost - a.cost).slice(0, 25);
    if (cand.length) {
      const total = cand.reduce((t, k) => t + k.cost, 0);
      out.push({
        fingerprint: 'keywords:pause', detector: 'keyword_pause', module: 'Zoekwoorden', prio: total >= 5 * r ? 'hoog' : 'middel',
        title: `${cand.length} zoekwoord${cand.length === 1 ? '' : 'en'} kostte${cand.length === 1 ? '' : 'n'} samen ${eur(total)} zonder conversie`,
        why_team: `Elk zoekwoord heeft minimaal ${EXTRA_RULES.pauseMinClicks} klikken en meer dan ${eur(EXTRA_RULES.pauseRefMultiple * r)} (2x ${ctx.model === 'leadgen' ? 'de target CPA' : 'de gemiddelde orderwaarde'}) besteed in 60 dagen, zonder één conversie. Daarmee is het geen kwestie meer van te weinig data. Bij een lage kwaliteitsscore kun je eerst de advertentie of landingspagina verbeteren, anders pauzeren.`,
        change_text: cand.map((k) => `${k.text} [${k.match.toLowerCase()}] · ${k.campaignName} › ${k.adGroupName} · ${k.clicks} klikken · ${eur(k.cost)}${k.qs ? ` · KS ${k.qs}` : ''}`).join('\n'),
        change: { type: 'pause_keywords', keywords: cand.map((k) => ({ rn: k.rn, text: k.text, match: k.match, campaign: k.campaignName, adGroup: k.adGroupName, cost: Math.round(k.cost), clicks: k.clicks, qs: k.qs })) },
        sop_ref: 'Keyword Performance Analysis Mental Model', impact_value: Math.round(total / 2), impact_label: `${eur(total / 2)} per maand vrij`, confidence: 'middel'
      });
    }
  }

  // 3. Converterende zoektermen als exact zoekwoord
  if (x.convTerms && x.activeKeywords) {
    const kwByAg = new Map<string, Set<string>>();
    x.activeKeywords.forEach((k) => { if (!kwByAg.has(k.adGroupRn)) kwByAg.set(k.adGroupRn, new Set()); kwByAg.get(k.adGroupRn)!.add(norm(k.text)); });
    const allKw = new Set(x.activeKeywords.filter((k) => k.match === 'EXACT').map((k) => norm(k.text)));
    const good = (t: { cost: number; conv: number; value: number }) => ctx.model === 'ecommerce'
      ? (ctx.breakEven ? (t.cost ? t.value / t.cost : 99) >= ctx.breakEven : true)
      : (ctx.targetCpa ? t.cost / t.conv <= ctx.targetCpa * 1.3 : true);
    const cand = x.convTerms.filter((t) => t.conv >= EXTRA_RULES.promoteMinConv && t.impressions >= EXTRA_RULES.promoteMinImpr
      && !['ADDED', 'ADDED_EXCLUDED', 'EXCLUDED'].includes(t.status) && !allKw.has(t.term) && !kwByAg.get(t.adGroupRn)?.has(t.term)
      && !isBrand(t.term) && t.term.split(' ').length <= 10 && good(t))
      .sort((a, b) => b.conv - a.conv).slice(0, 25);
    if (cand.length) out.push({
      fingerprint: 'terms:promote', detector: 'term_promote', module: 'Zoekwoorden', prio: 'middel',
      title: `${cand.length} converterende zoekterm${cand.length === 1 ? '' : 'en'} nog geen zoekwoord`,
      why_team: 'Deze zoektermen hebben minimaal 2 conversies en 50 vertoningen in 60 dagen, en presteren binnen het doel. Als exact zoekwoord in dezelfde advertentiegroep krijgen ze voorrang in de veiling en houd je er grip op.',
      change_text: cand.map((t) => `[${t.term}] → ${t.campaignName} › ${t.adGroupName} · ${Math.round(t.conv * 10) / 10} conv · ${eur(t.cost)}`).join('\n'),
      change: { type: 'add_keywords', terms: cand.map((t) => ({ term: t.term, adGroupRn: t.adGroupRn, adGroup: t.adGroupName, campaign: t.campaignName, conv: Math.round(t.conv * 10) / 10, cost: Math.round(t.cost) })) },
      sop_ref: 'SOP Analyze Search Term Reports', impact_value: 0, impact_label: 'Meer grip op wat converteert', confidence: 'hoog'
    });
  }

  // 4. Conflicten: eigen uitsluiting blokkeert een actief zoekwoord
  if (x.activeKeywords && (x.negCampaign || x.negShared)) {
    const linksBySet = new Map<string, Set<string>>();
    (x.links ?? []).forEach((l) => { if (!linksBySet.has(l.setRn)) linksBySet.set(l.setRn, new Set()); linksBySet.get(l.setRn)!.add(l.campaignId); });
    const found: any[] = []; const seen = new Set<string>();
    for (const k of x.activeKeywords) {
      for (const n of x.negCampaign ?? []) {
        if (n.campaignId === k.campaignId && blocks(n.text, n.match, k.text) && !seen.has(n.rn + k.text)) {
          seen.add(n.rn + k.text);
          found.push({ kind: 'campaign', rn: n.rn, campaignRn: n.campaignRn, neg: n.text, match: n.match, keyword: k.text, campaign: k.campaignName, source: 'campagne' });
        }
      }
      for (const n of x.negShared ?? []) {
        if (linksBySet.get(n.setRn)?.has(k.campaignId) && blocks(n.text, n.match, k.text) && !seen.has(n.rn + k.text)) {
          seen.add(n.rn + k.text);
          found.push({ kind: 'shared', rn: n.rn, setRn: n.setRn, neg: n.text, match: n.match, keyword: k.text, campaign: k.campaignName, source: `lijst "${n.setName}"` });
        }
      }
      if (found.length >= 40) break;
    }
    if (found.length) {
      const uniqNeg = [...new Map(found.map((f) => [f.rn, f])).values()];
      const kws = [...new Map(found.map((f) => [`${f.keyword}|${f.campaign}`, f])).values()];
      const inList = uniqNeg.some((f) => f.kind === 'shared');
      out.push({
        fingerprint: 'negatives:conflict', detector: 'negative_conflict', module: 'Zoekwoorden', prio: 'hoog',
        title: kws.length === 1 ? `Zoekwoord "${kws[0].keyword}" wordt nooit getoond` : `${kws.length} zoekwoorden worden nooit getoond`,
        why_team: `Je adverteert op ${kws.length === 1 ? 'dit zoekwoord' : 'deze zoekwoorden'}, maar ${kws.length === 1 ? 'hetzelfde woord staat' : 'dezelfde woorden staan'} ook als uitsluiting in het account. Een uitsluiting wint altijd, dus de advertentie verschijnt nooit. Doorvoeren haalt de uitsluiting weg${inList ? '. Let op: een uitsluiting in een lijst geldt voor alle campagnes aan die lijst, dus haal hem alleen weg als hij nergens anders nodig is' : ''}. Was de uitsluiting bewust, pauzeer dan het zoekwoord en wijs deze kaart af.`,
        change_text: kws.slice(0, 20).map((f) => `${f.keyword} · zoekwoord in ${f.campaign} · ${f.neg === f.keyword ? 'zelfde woord' : `door "${f.neg}"`} uitgesloten in ${f.kind === 'shared' ? f.source : 'de campagne zelf'}`).join('\n'),
        change: { type: 'remove_conflicts', items: uniqNeg.map((f) => ({ kind: f.kind, rn: f.rn, campaignRn: f.campaignRn, setRn: f.setRn, text: f.neg, match: f.match, source: f.source })) },
        sop_ref: 'Negative Keyword Reference', impact_value: 0, impact_label: kws.length === 1 ? 'Zoekwoord weer zichtbaar' : 'Zoekwoorden weer zichtbaar', confidence: 'hoog'
      });
    }
  }

  // 5. Productverspilling (signaal, uitsluiten gaat via custom labels in de feed)
  if (ctx.model === 'ecommerce' && x.products && ctx.aov > 0) {
    const zombies = x.products.filter((p) => p.conv === 0 && p.clicks >= EXTRA_RULES.productMinClicks && p.cost >= EXTRA_RULES.productRefMultiple * ctx.aov).sort((a, b) => b.cost - a.cost);
    const be = ctx.breakEven;
    const villains = be ? x.products.filter((p) => p.conv >= 1 && p.cost >= 3 * ctx.aov && p.value / p.cost < be * 0.5).sort((a, b) => b.cost - a.cost) : [];
    if (zombies.length || villains.length) {
      const total = zombies.reduce((t, p) => t + p.cost, 0) + villains.reduce((t, p) => t + (p.cost - p.value / (ctx.breakEven || 1)), 0);
      out.push({
        fingerprint: 'products:waste', detector: 'product_waste', module: 'Feed', prio: total >= 5 * ctx.aov ? 'hoog' : 'middel',
        title: `${zombies.length + villains.length} producten kosten geld zonder rendement (${eur(total)} in 30 dagen)`,
        why_team: `${zombies.length ? `${zombies.length} producten kostten elk meer dan 2x de orderwaarde (${eur(2 * ctx.aov)}) zonder verkoop. ` : ''}${villains.length ? `${villains.length} producten verkopen wel, maar ver onder de helft van break even. ` : ''}Geef ze in de feed een custom label (bijvoorbeeld via een Channable regel) en sluit dat label uit of zet ze in een aparte campagne met een hoger target.`,
        change_text: [...zombies.slice(0, 12).map((p) => `${p.title} (${p.id}) · ${p.clicks} klikken · ${eur(p.cost)} · geen verkoop`), ...villains.slice(0, 8).map((p) => `${p.title} (${p.id}) · ${eur(p.cost)} kosten · ROAS ${(p.value / p.cost).toFixed(1).replace('.', ',')}`)].join('\n'),
        change: { type: 'info', products: [...zombies, ...villains].slice(0, 100).map((p) => ({ id: p.id, title: p.title, cost: Math.round(p.cost), conv: p.conv })) },
        sop_ref: 'Shopping Campaign Health Checklist', impact_value: Math.round(total), impact_label: `${eur(total)} per maand`, confidence: 'middel'
      });
    }
  }
  return out;
}
