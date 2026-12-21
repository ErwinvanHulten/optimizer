import { logEvent } from './events';
// Meting na 14 dagen: vergelijkt de 14 dagen na een doorgevoerde wijziging met de 14 dagen ervoor.
import { supabaseAdmin } from './supabase/admin';
import { getPeriodTotals } from './gads';
import { eur, num } from './format';

const day = (d: Date) => d.toISOString().slice(0, 10);

export async function measureDue(accountId: string) {
  const sb = supabaseAdmin();
  const today = day(new Date());
  const { data: rows } = await sb.from('changelog').select('id,card_id,applied_at,measure_at,baseline').eq('account_id', accountId).is('verdict', null).lte('measure_at', today);
  if (!rows?.length) return { measured: 0 };
  const { data: acc } = await sb.from('accounts').select('customer_id,model,marge').eq('id', accountId).single();
  if (!acc) return { measured: 0 };
  let measured = 0;
  for (const r of rows) {
    const b = (r.baseline ?? {}) as { cost14?: number; conv14?: number; value14?: number; campaign_id?: string | null };
    let campaignId = b.campaign_id ?? null;
    if (!campaignId && r.card_id) {
      const { data: card } = await sb.from('action_cards').select('campaign_id').eq('id', r.card_id).maybeSingle();
      campaignId = card?.campaign_id ?? null;
    }
    const start = new Date(r.applied_at); start.setDate(start.getDate() + 1);
    const end = new Date(r.applied_at); end.setDate(end.getDate() + 14);
    const after = await getPeriodTotals(acc.customer_id, day(start), day(end), campaignId);
    const before = { cost: Number(b.cost14) || 0, conv: Number(b.conv14) || 0, value: Number(b.value14) || 0 };
    let verdict = 'Geen baseline';
    if (before.cost > 0 || before.conv > 0) {
      if (acc.model === 'ecommerce' && acc.marge) {
        const m = Number(acc.marge);
        const pb = before.value * m - before.cost, pa = after.value * m - after.cost;
        const delta = pa - pb;
        const rel = Math.abs(pb) > 0 ? delta / Math.abs(pb) : (delta > 0 ? 1 : -1);
        verdict = rel > 0.05 ? `Werkt · + ${eur(delta)} winst in 14 dagen` : rel < -0.05 ? `Slechter · ${eur(delta)} winst, terugdraaien overwegen` : 'Geen duidelijk effect';
      } else {
        const cb = before.conv ? before.cost / before.conv : Infinity, ca = after.conv ? after.cost / after.conv : Infinity;
        verdict = ca < cb * 0.95 ? `Werkt · CPA ${isFinite(cb) ? eur(cb) : '–'} → ${eur(ca)}` : ca > cb * 1.05 ? `Slechter · CPA ${isFinite(cb) ? eur(cb) : '–'} → ${isFinite(ca) ? eur(ca) : 'geen conversies'}` : `Geen duidelijk effect · ${num(after.conv, 0)} conversies`;
      }
    }
    await sb.from('changelog').update({ result: { before, after, campaign_id: campaignId, note: 'Vergelijking 14 dagen voor en na, zonder correctie voor seizoen' }, verdict }).eq('id', r.id);
    const { data: cl } = await sb.from('changelog').select('description').eq('id', r.id).single();
    await logEvent(accountId, 'meting', `Gemeten na 14 dagen: ${verdict}`, { detail: cl?.description ?? undefined });
    measured++;
  }
  return { measured };
}
