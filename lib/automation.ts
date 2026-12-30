import { automationBlockedFor } from './billing';
import { breakEvenRoas } from './profit';
// Automatisch doorvoeren en doorvoeren na akkoord, met veiligheidsregels en logboek.
import { supabaseAdmin } from './supabase/admin';
import { ACTION_INFO, actionKeyFor, orderCards, autoOn, type ActionKey } from './methodiek';
import { executeSafely, revert, type Undo } from './mutations';
import { errorText } from './gads';
import { logEvent } from './events';

export const MAX_AUTO_PER_DAY = 5;
export const MAX_AUTO_PER_NIGHT = MAX_AUTO_PER_DAY; // oude naam
// Alleen in de nachtanalyse: hebben volledige dagdata nodig en mogen niet overdag schuiven
export const NIGHT_ONLY: ActionKey[] = ['pacing', 'troas', 'tcpa', 'budget_shift'];

// Begin van vandaag in Nederlandse tijd, als ISO tijdstip
function startOfDayNl() {
  const now = new Date();
  const ymd = now.toLocaleDateString('en-CA', { timeZone: 'Europe/Amsterdam' });
  const off = (now.toLocaleString('en-US', { timeZone: 'Europe/Amsterdam', timeZoneName: 'shortOffset' }).match(/GMT([+-]\d+)/)?.[1]) ?? '+1';
  const h = Number(off);
  return new Date(`${ymd}T00:00:00${h >= 0 ? '+' : '-'}${String(Math.abs(h)).padStart(2, '0')}:00`).toISOString();
}
const BID_BUDGET: ActionKey[] = ['budget_shift', 'troas', 'tcpa', 'geo', 'pacing'];

const parseBrand = (s: string | null | undefined) => String(s ?? '').split(/[,\n;]/).map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2);

// Veiligheidscheck: geen bod, budget of locatiewijziging op een campagne die leert of recent is aangepast
export async function safetyBlock(accountId: string, key: ActionKey, card: { campaign_id: string | null; change: any }): Promise<string | null> {
  if (!BID_BUDGET.includes(key)) return null;
  const sb = supabaseAdmin();
  const ids = [card.campaign_id, card.change?.from, card.change?.to, ...(card.change?.campaigns ?? [])].filter(Boolean).map(String);
  if (!ids.length) return null;
  const { data: stats } = await sb.from('campaign_stats').select('campaign_id,name,bidding_status').eq('account_id', accountId).in('campaign_id', ids);
  const learning = (stats ?? []).filter((s) => String(s.bidding_status ?? '').includes('LEARNING'));
  if (learning.length) return `${learning.map((s) => s.name).join(', ')} staat in een leerfase`;
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const { data: recent } = await sb.from('changelog').select('baseline,details,action_type').eq('account_id', accountId).gte('applied_at', since).is('reverted_at', null);
  const touched = (recent ?? []).filter((r) => {
    const rIds: string[] = [...((r.details as any)?.ids ?? []), (r.baseline as any)?.campaign_id].filter(Boolean).map(String);
    return (BID_BUDGET.includes(r.action_type as ActionKey) || !r.action_type) && ids.some((id) => rIds.includes(id));
  });
  if (touched.length) return 'Er is de laatste 14 dagen al een bod, budget of locatiewijziging op deze campagne doorgevoerd';
  return null;
}

async function baselineFor(accountId: string, campaignId: string | null) {
  const sb = supabaseAdmin();
  if (campaignId) {
    const { data } = await sb.from('campaign_stats').select('cost14,conv14,value14').eq('account_id', accountId).eq('campaign_id', campaignId).maybeSingle();
    if (data) return { ...data, campaign_id: campaignId };
  }
  const { data } = await sb.from('campaign_stats').select('cost14,conv14,value14').eq('account_id', accountId);
  const sum = (k: 'cost14' | 'conv14' | 'value14') => (data ?? []).reduce((t, r) => t + Number(r[k] || 0), 0);
  return { cost14: sum('cost14'), conv14: sum('conv14'), value14: sum('value14'), campaign_id: null };
}

type CardLike = { id: string | null; account_id: string; detector: string; fingerprint: string; campaign_id: string | null; change: any };

// Kern: een wijziging doorvoeren, loggen in changelog en live feed
export async function applyChange(card: CardLike, key: ActionKey, source: 'auto' | 'app', userId: string | null, opts: { skipSafety?: boolean } = {}) {
  const sb = supabaseAdmin();
  const { data: acc } = await sb.from('accounts').select('id,customer_id,brand_terms').eq('id', card.account_id).single();
  if (!acc) throw new Error('Account niet gevonden');
  if (!opts.skipSafety) {
    const block = await safetyBlock(acc.id, key, card);
    if (block) throw new Error(`Niet doorgevoerd: ${block}`);
  }
  // Pacing: maandbudget meegeven en campagnes overslaan die leren of de laatste 14 dagen al zijn aangepast
  if (key === 'pacing') {
    const { data: a2 } = await sb.from('accounts').select('budget_maand,model,marge,value_incl_vat').eq('id', acc.id).single();
    const since = new Date(Date.now() - 14 * 86400000).toISOString();
    const { data: recent } = await sb.from('changelog').select('details,baseline').eq('account_id', acc.id).gte('applied_at', since).is('reverted_at', null).in('action_type', ['budget_shift', 'troas', 'tcpa', 'pacing', 'geo']);
    const { data: learn } = await sb.from('campaign_stats').select('campaign_id,bidding_status').eq('account_id', acc.id);
    const skip = new Set<string>();
    (recent ?? []).forEach((r: any) => [...(r.details?.ids ?? []), r.baseline?.campaign_id].filter(Boolean).forEach((id: string) => skip.add(String(id))));
    (learn ?? []).forEach((l) => { if (String(l.bidding_status ?? '').includes('LEARNING')) skip.add(String(l.campaign_id)); });
    card = { ...card, change: { ...(card.change ?? {}), budget: a2?.budget_maand, be: a2?.model === 'ecommerce' ? breakEvenRoas(a2) : null, skip: [...skip] } };
  }
  const baseline = await baselineFor(acc.id, card.campaign_id);
  const result = await executeSafely(key, acc.customer_id, { ...card, id: card.id ?? 'handmatig' }, parseBrand(acc.brand_terms));
  const now = new Date().toISOString();
  if (card.id) await sb.from('action_cards').update({ status: 'applied', decided_by: userId, decided_at: now }).eq('id', card.id);
  await sb.from('changelog').insert({
    account_id: acc.id, card_id: card.id, description: result.description, applied_by: userId, applied_at: now,
    measure_at: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    baseline, source, action_type: key, undo: result.undo, details: { ...(result.details ?? {}), ids: [card.campaign_id, card.change?.from, card.change?.to].filter(Boolean) }
  });
  const added = result.details?.added as string[] | undefined;
  // Geblokkeerde verspilling: de kosten van de laatste 30 dagen van wat nu is uitgesloten
  const isAdded = (w: string) => (added ? added.map((a) => String(a).toLowerCase()).includes(String(w).toLowerCase()) : true);
  let blocked = 0;
  if (key === 'ngram') blocked = (card.change?.ngrams ?? []).filter((g: any) => isAdded(g.ngram)).reduce((t: number, g: any) => t + Number(g.cost || 0), 0);
  else if (card.change?.costs && typeof card.change.costs === 'object') {
    // Zoektermen uit de dagelijkse beoordeling, met de hand of automatisch
    blocked = Object.entries(card.change.costs as Record<string, number>).filter(([w]) => isAdded(w)).reduce((t, [, c]) => t + Number(c || 0), 0);
  }
  blocked = Math.round(blocked * 100) / 100;
  await logEvent(acc.id, source === 'auto' ? 'auto' : 'doorgevoerd', result.description, {
    detail: blocked ? `Wat nu is uitgesloten kostte de afgelopen 30 dagen samen € ${blocked.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zonder conversie` : undefined,
    amount: blocked || undefined, meta: { action: key, card: card.id }
  });
  return result;
}

// Noodstop over alle klanten
export async function globalStop() {
  try {
    const { data } = await supabaseAdmin().from('app_settings').select('value').eq('key', 'automation_stop').maybeSingle();
    return data?.value === true;
  } catch { return false; }
}

// Eén kaart doorvoeren. source: 'auto' (nachtrun) of 'app' (knop Doorvoeren). change: optioneel een aangepaste selectie
export async function applyCard(cardId: string, source: 'auto' | 'app', userId: string | null, change?: any) {
  const sb = supabaseAdmin();
  const { data: card } = await sb.from('action_cards').select('*').eq('id', cardId).single();
  if (!card || card.status !== 'open') throw new Error('Deze actie is niet meer open. Ververs de pagina.');
  const key = actionKeyFor(card);
  if (!key) throw new Error('Deze kaart kan niet automatisch worden doorgevoerd');
  return applyChange({ ...card, change: change ?? card.change }, key, source, userId);
}

export async function revertChange(changelogId: string, userId: string) {
  const sb = supabaseAdmin();
  const { data: row } = await sb.from('changelog').select('id,account_id,undo,reverted_at,card_id').eq('id', changelogId).single();
  if (!row || !row.undo || row.reverted_at) throw new Error('Deze wijziging kan niet (meer) worden teruggedraaid');
  const { data: acc } = await sb.from('accounts').select('customer_id').eq('id', row.account_id).single();
  if (!acc) throw new Error('Account niet gevonden');
  await revert(acc.customer_id, row.undo as Undo);
  await sb.from('changelog').update({ reverted_at: new Date().toISOString(), reverted_by: userId, verdict: 'Teruggedraaid' }).eq('id', row.id);
  const { data: full } = await sb.from('changelog').select('description').eq('id', row.id).single();
  await logEvent(row.account_id, 'teruggedraaid', `Teruggedraaid: ${full?.description ?? 'wijziging'}`);
  if (row.card_id) await sb.from('action_cards').update({ status: 'rejected', reject_reason: 'Teruggedraaid', decided_by: userId, decided_at: new Date().toISOString() }).eq('id', row.card_id);
}

// Nachtrun: automatische acties voor dit account
// Uitsluiten wat de dagelijkse beoordeling met hoge zekerheid als niet relevant aanmerkte. Telt als één wijziging.
export const TERM_AUTO_MAX = 30;
async function excludeSureTerms(accountId: string) {
  const sb = supabaseAdmin();
  const { data: rows } = await sb.from('search_term_reviews').select('term,word,exact,cost').eq('account_id', accountId).eq('status', 'open').eq('zeker', 'hoog').order('cost', { ascending: false }).limit(TERM_AUTO_MAX);
  if (!rows?.length) return false;
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
  const has = (text: string, w: string) => ` ${norm(text)} `.includes(` ${norm(w)} `);
  const words = [...new Set(rows.filter((r) => !r.exact && r.word).map((r) => norm(String(r.word))))];
  const exact = [...new Set(rows.filter((r) => r.exact || !r.word).map((r) => norm(r.term)))];
  const costs: Record<string, number> = {};
  for (const w of words) costs[w] = Math.round(rows.filter((r) => has(r.term, w)).reduce((t, r) => t + Number(r.cost || 0), 0) * 100) / 100;
  for (const e of exact) costs[e] = Math.round(Number(rows.find((r) => norm(r.term) === e)?.cost ?? 0) * 100) / 100;
  await applyChange({ id: null, account_id: accountId, detector: 'term_review', fingerprint: 'terms:auto', campaign_id: null, change: { words, exact, costs } }, 'irrelevant', 'auto', null, { skipSafety: true });
  const { data: open } = await sb.from('search_term_reviews').select('term').eq('account_id', accountId).eq('status', 'open');
  const done = (open ?? []).map((o) => o.term).filter((t) => exact.includes(norm(t)) || words.some((w) => has(t, w)));
  if (done.length) await sb.from('search_term_reviews').update({ status: 'uitgesloten', decided_at: new Date().toISOString() }).eq('account_id', accountId).in('term', done);
  return true;
}

export async function runAutomations(accountId: string, opts: { nightly?: boolean; onlyKeys?: ActionKey[] } = {}) {
  const sb = supabaseAdmin();
  const { data: acc } = await sb.from('accounts').select('id,automation_enabled,model,marge').eq('id', accountId).single();
  if (!acc?.automation_enabled) return { applied: 0 };
  if (await globalStop()) return { applied: 0, errors: ['Noodstop staat aan'] };
  const blocked = await automationBlockedFor(accountId);
  if (blocked) return { applied: 0, errors: [blocked] };
  // Maximaal 5 automatische wijzigingen per dag, hoe vaak er ook geanalyseerd wordt
  const { count } = await sb.from('changelog').select('id', { count: 'exact', head: true }).eq('account_id', accountId).eq('source', 'auto').gte('applied_at', startOfDayNl());
  let room = MAX_AUTO_PER_DAY - (count ?? 0);
  if (room <= 0) return { applied: 0, errors: [`Dagmaximum van ${MAX_AUTO_PER_DAY} automatische wijzigingen bereikt`] };
  const { data: prefs } = await sb.from('account_automation').select('action_key,enabled').eq('account_id', accountId);
  const { data: cards } = await sb.from('action_cards').select('*').eq('account_id', accountId).eq('status', 'open');
  const { data: stats } = await sb.from('campaign_stats').select('campaign_id,conv30').eq('account_id', accountId);
  const conv30 = new Map((stats ?? []).map((s) => [String(s.campaign_id), Number(s.conv30) || 0]));
  const targetsAuto = autoOn('targets', prefs);
  let applied = 0; const errors: string[] = [];
  // Zoektermen die elke nacht als niet relevant zijn beoordeeld, met hoge zekerheid: in één keer uitsluiten
  if (autoOn('term_exclude', prefs) && room > 0 && (!opts.onlyKeys || opts.onlyKeys.includes('term_exclude' as ActionKey))) {
    try { if (await excludeSureTerms(accountId)) { applied++; room--; } }
    catch (e) { errors.push(`${ACTION_INFO.term_exclude.label}: ${errorText(e)}`); }
  }
  for (const card of orderCards(cards ?? [])) {
    if (room <= 0) break;
    const key = actionKeyFor(card);
    if (!key) continue;
    if (opts.onlyKeys && !opts.onlyKeys.includes(key)) continue;
    if (NIGHT_ONLY.includes(key) && !opts.nightly) continue;
    // Targets: alleen met opt-in, bij 30+ conversies in 30 dagen. Leerfase en wijzigingen binnen 14 dagen blokkeert safetyBlock.
    const isTarget = key === 'troas' || key === 'tcpa';
    if (isTarget && card.change?.set_new) continue; // een nieuw doel instellen gaat altijd via akkoord
    if (key === 'budget_shift') {
      // Budget naar winst: alleen e-commerce met marge, alleen herverdelen op basis van break-even, alleen met opt-in
      if (!autoOn('profit_budget', prefs) || card.detector !== 'budget_reallocation' || acc.model !== 'ecommerce' || !acc.marge) continue;
      try { await applyCard(card.id, 'auto', null); applied++; room--; }
      catch (e) { errors.push(`${ACTION_INFO[key].label}: ${errorText(e)}`); }
      continue;
    }
    if (isTarget) { if (!targetsAuto || (conv30.get(String(card.campaign_id)) ?? 0) < 30) continue; }
    else if (ACTION_INFO[key].tier !== 'auto' || !autoOn(key, prefs)) continue;
    try { await applyCard(card.id, 'auto', null); applied++; room--; }
    catch (e) {
      const msg = errorText(e);
      errors.push(`${ACTION_INFO[key].label}: ${msg}`);
      const w = Array.isArray(card.warnings) ? card.warnings : [];
      await sb.from('action_cards').update({ warnings: [...w.filter((x: string) => !x.startsWith('Automatisch doorvoeren mislukt')), `Automatisch doorvoeren mislukt: ${msg}`.slice(0, 300)] }).eq('id', card.id);
    }
  }
  return { applied, errors };
}
