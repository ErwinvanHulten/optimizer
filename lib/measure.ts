// Meting na 14 dagen: vergelijkt de 14 dagen na een doorgevoerde wijziging met de 14 dagen ervoor,
// op dezelfde campagnes. E-commerce met marge op winst, leadgen op CPA, e-commerce zonder marge op ROAS.
import { supabaseAdmin } from './supabase/admin';
import { getPeriodTotals } from './gads';
import { eur, num } from './format';
import { logEvent } from './events';
import { profitOf } from './profit';
import { ACTION_INFO, type ActionKey } from './methodiek';

const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d; };

// Welke schakelaar bij welke wijziging hoort, voor het automatisch pauzeren
export const prefKeyFor = (actionType: string) => (actionType === 'troas' || actionType === 'tcpa' ? 'targets' : actionType === 'budget_shift' ? 'profit_budget' : actionType);
export const PAUSE_AFTER = 3;

type Totals = { cost: number; conv: number; value: number };

export function judge(acc: { model: string; marge: number | string | null; value_incl_vat?: boolean | null }, before: Totals, after: Totals) {
  if (before.cost < 30 && after.cost < 30) return { verdict: 'Te weinig data · minder dan 30 euro besteed in beide periodes', diff: null as number | null, metric: 'geen' };
  if (acc.model === 'ecommerce' && acc.marge) {
    const pb = profitOf(before.value, before.cost, acc)!, pa = profitOf(after.value, after.cost, acc)!;
    const diff = pa - pb;
    const t = Math.max(10, 0.05 * Math.max(before.cost, after.cost));
    const verdict = diff > t ? `Werkt · + ${eur(diff)} winst in 14 dagen (${eur(pb)} → ${eur(pa)})`
      : diff < -t ? `Slechter · ${eur(diff)} winst in 14 dagen (${eur(pb)} → ${eur(pa)}), terugdraaien overwegen`
      : `Geen duidelijk effect · winst ${eur(pb)} → ${eur(pa)}`;
    return { verdict, diff, metric: 'winst' };
  }
  if (acc.model === 'ecommerce') {
    const rb = before.cost ? before.value / before.cost : 0, ra = after.cost ? after.value / after.cost : 0;
    const verdict = ra > rb * 1.05 ? `Werkt · ROAS ${num(rb)} → ${num(ra)}` : ra < rb * 0.95 ? `Slechter · ROAS ${num(rb)} → ${num(ra)}` : `Geen duidelijk effect · ROAS ${num(rb)} → ${num(ra)}`;
    return { verdict: `${verdict} (vul de marge in om op winst te meten)`, diff: null, metric: 'roas' };
  }
  if (before.conv < 3 && after.conv < 3) return { verdict: 'Te weinig data · minder dan 3 conversies in beide periodes', diff: null, metric: 'geen' };
  const cb = before.conv ? before.cost / before.conv : Infinity, ca = after.conv ? after.cost / after.conv : Infinity;
  const verdict = ca < cb * 0.9 && after.conv >= before.conv * 0.7 ? `Werkt · CPA ${isFinite(cb) ? eur(cb) : '–'} → ${eur(ca)}`
    : ca > cb * 1.1 ? `Slechter · CPA ${isFinite(cb) ? eur(cb) : '–'} → ${isFinite(ca) ? eur(ca) : 'geen conversies'}`
    : `Geen duidelijk effect · CPA ${isFinite(cb) ? eur(cb) : '–'} → ${isFinite(ca) ? eur(ca) : '–'}`;
  return { verdict, diff: null, metric: 'cpa' };
}

export async function measureDue(accountId: string) {
  const sb = supabaseAdmin();
  const today = day(new Date());
  // Pas meten als de 14 dagen erna helemaal voorbij zijn, en nooit wat is teruggedraaid
  const { data: rows } = await sb.from('changelog').select('id,card_id,applied_at,measure_at,baseline,details,source,action_type,description')
    .eq('account_id', accountId).is('verdict', null).is('reverted_at', null).lt('measure_at', today).limit(50);
  if (!rows?.length) return { measured: 0 };
  const { data: acc } = await sb.from('accounts').select('customer_id,model,marge,value_incl_vat').eq('id', accountId).single();
  if (!acc) return { measured: 0 };
  let measured = 0;
  for (const r of rows) {
    const b = (r.baseline ?? {}) as { cost14?: number; conv14?: number; value14?: number; campaign_id?: string | null };
    let ids = ((r.details as any)?.ids ?? []).map(String).filter((x: string) => /^\d+$/.test(x)) as string[];
    if (!ids.length && b.campaign_id) ids = [String(b.campaign_id)];
    if (!ids.length && r.card_id) {
      const { data: card } = await sb.from('action_cards').select('campaign_id').eq('id', r.card_id).maybeSingle();
      if (card?.campaign_id) ids = [String(card.campaign_id)];
    }
    const applied = String(r.applied_at);
    let before: Totals, after: Totals;
    try {
      after = await getPeriodTotals(acc.customer_id, day(addDays(applied, 1)), day(addDays(applied, 14)), ids.length ? ids : null);
      before = await getPeriodTotals(acc.customer_id, day(addDays(applied, -14)), day(addDays(applied, -1)), ids.length ? ids : null);
      if (!before.cost && !before.conv && (b.cost14 || b.conv14)) before = { cost: Number(b.cost14) || 0, conv: Number(b.conv14) || 0, value: Number(b.value14) || 0 };
    } catch (e) { console.error('meting', e); continue; }
    const j = judge(acc, before, after);
    await sb.from('changelog').update({
      verdict: j.verdict,
      result: { before, after, diff: j.diff, metric: j.metric, campaigns: ids, level: ids.length ? 'campagne' : 'account', note: 'Vergelijking 14 dagen voor en na op dezelfde campagnes, zonder correctie voor seizoen' }
    }).eq('id', r.id);
    await logEvent(accountId, 'meting', `Gemeten na 14 dagen: ${j.verdict}`, { detail: r.description ?? undefined, amount: undefined });
    measured++;

    // Leren: drie keer op rij slechter voor dezelfde automatische actie op dit account, dan die actie pauzeren
    if (j.verdict.startsWith('Slechter') && r.source === 'auto' && r.action_type) {
      const { data: last } = await sb.from('changelog').select('verdict').eq('account_id', accountId).eq('source', 'auto').eq('action_type', r.action_type)
        .not('verdict', 'is', null).order('applied_at', { ascending: false }).limit(PAUSE_AFTER);
      if ((last ?? []).length >= PAUSE_AFTER && last!.every((x) => String(x.verdict).startsWith('Slechter'))) {
        const key = prefKeyFor(r.action_type);
        await sb.from('account_automation').upsert({ account_id: accountId, action_key: key, enabled: false });
        const label = ACTION_INFO[r.action_type as ActionKey]?.label ?? r.action_type;
        await logEvent(accountId, 'alert', `Automatisering gepauzeerd: ${label}`, { detail: `De laatste ${PAUSE_AFTER} automatische wijzigingen van dit type leverden na 14 dagen minder op. Zet hem weer aan bij Instellingen als je dat wilt.` });
      }
    }
  }
  return { measured };
}
