// Dagelijkse beoordeling van zoektermen op relevantie.
// 1. Woordenbibliotheek van Brandness, 2. Claude tegen het bedrijfsprofiel, 3. controle in code op botsingen met eigen zoekwoorden.
import { supabaseAdmin } from './supabase/admin';
import { classifyTerms } from './claude';
import { anglesText } from './angles';
import type { SearchTermRow } from './gads';

export const REVIEW_RULES = { maxPerRun: 150, minClicks: 1 };

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
const hasWords = (text: string, words: string) => ` ${norm(text)} `.includes(` ${norm(words)} `);

// Wordt de zoekterm al geblokkeerd door een bestaande uitsluiting? (alle woorden van de uitsluiting staan in de term)
function blocked(term: string, negatives: Set<string>) {
  const t = new Set(norm(term).split(' '));
  for (const n of negatives) { const w = norm(n).split(' ').filter(Boolean); if (w.length && w.every((x) => t.has(x))) return true; }
  return false;
}

// Botst een uitsluitwoord met een eigen zoekwoord of een converterende zoekterm?
export function conflicts(word: string, keywords: string[], converting: string[]) {
  return [...keywords, ...converting].filter((k) => hasWords(k, word)).slice(0, 3);
}

export async function reviewSearchTerms(acc: { id: string; naam: string; model: string; brand_terms?: string | null }, terms: SearchTermRow[], negatives: Set<string>, keywords: Set<string>, library: { word: string; category: string; model: string }[]) {
  const sb = supabaseAdmin();
  const brand = String(acc.brand_terms ?? '').split(/[,\n;]/).map((t) => norm(t)).filter((t) => t.length >= 2);
  const kw = [...keywords].map(norm);
  const converting = terms.filter((t) => t.conv >= 0.5).map((t) => norm(t.term));
  const { data: seen } = await sb.from('search_term_reviews').select('term').eq('account_id', acc.id).limit(50000);
  const known = new Set((seen ?? []).map((r) => r.term));
  const { data: kept } = await sb.from('ngram_decisions').select('ngram').eq('account_id', acc.id).eq('decision', 'keep');
  const keep = (kept ?? []).map((k) => norm(String(k.ngram)));

  // Per zoekterm samenvoegen over campagnes
  const agg = new Map<string, { term: string; cost: number; clicks: number; conv: number; campaign: string }>();
  for (const t of terms) {
    const k = norm(t.term);
    if (!k) continue;
    const cur = agg.get(k) ?? { term: k, cost: 0, clicks: 0, conv: 0, campaign: t.campaign_name };
    cur.cost += t.cost; cur.clicks += t.clicks; cur.conv += t.conv;
    agg.set(k, cur);
  }
  const cands = [...agg.values()]
    .filter((t) => t.conv < 0.5 && t.clicks >= REVIEW_RULES.minClicks && !known.has(t.term) && !brand.some((b) => t.term.includes(b)) && !blocked(t.term, negatives))
    .sort((a, b) => b.cost - a.cost).slice(0, REVIEW_RULES.maxPerRun);
  if (!cands.length) return { reviewed: 0, irrelevant: 0 };

  const rows: any[] = [];
  const lib = library.filter((w) => w.model === 'all' || w.model === acc.model);
  const rest: typeof cands = [];
  for (const c of cands) {
    const hit = lib.find((w) => hasWords(c.term, w.word) && !keep.includes(norm(w.word)) && !conflicts(w.word, kw, converting).length);
    if (hit) rows.push({ term: c.term, verdict: 'irrelevant', status: 'open', word: norm(hit.word), exact: false, reason: hit.category, zeker: 'hoog', source: 'bibliotheek', campaign_name: c.campaign, clicks: c.clicks, cost: Math.round(c.cost * 100) / 100 });
    else rest.push(c);
  }

  if (rest.length && process.env.ANTHROPIC_API_KEY) {
    const { data: prof } = await sb.from('account_profile').select('description,audience,angles').eq('account_id', acc.id).maybeSingle();
    const profile = prof ? `Aanbod: ${prof.description ?? ''}\nDoelgroep: ${prof.audience ?? ''}\n${anglesText(prof.angles as any)}` : '';
    let verdicts: Awaited<ReturnType<typeof classifyTerms>> | null = null;
    try { verdicts = await classifyTerms({ naam: acc.naam, profile, keywords: kw, converting }, rest.map((c) => c.term)); }
    catch (e) { console.error('zoektermen beoordelen', e); }
    const byTerm = new Map((verdicts ?? []).map((v) => [norm(v.term), v]));
    for (const c of rest) {
      if (!verdicts) break; // geen oordeel gelukt: volgende nacht opnieuw
      const v = byTerm.get(c.term) ?? { term: c.term, relevant: true, word: '', reason: '', zeker: 'hoog' as const };
      const base = { term: c.term, campaign_name: c.campaign, clicks: c.clicks, cost: Math.round(c.cost * 100) / 100, source: 'claude', reason: v.reason, zeker: v.zeker };
      if (v.relevant || v.zeker === 'laag') { rows.push({ ...base, verdict: 'relevant', status: 'relevant', word: null, exact: false }); continue; }
      // Het woord moet echt in de zoekterm staan en mag geen eigen zoekwoord of converterende term raken
      let word = v.word && hasWords(c.term, v.word) ? norm(v.word) : c.term;
      let exact = word === c.term;
      if (!exact && (conflicts(word, kw, converting).length || keep.includes(word))) { word = c.term; exact = true; }
      rows.push({ ...base, verdict: 'irrelevant', status: 'open', word, exact });
    }
  }
  const now = new Date().toISOString();
  for (let i = 0; i < rows.length; i += 500) await sb.from('search_term_reviews').upsert(rows.slice(i, i + 500).map((r) => ({ account_id: acc.id, ...r, updated_at: now })));
  return { reviewed: rows.length, irrelevant: rows.filter((r) => r.status === 'open').length };
}
