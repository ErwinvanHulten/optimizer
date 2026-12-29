// Productlabels voor Shopping en PMax (alleen e-commerce met marge).
// Elk product krijgt een label op basis van 30 dagen data. Het label komt via een aanvullende feed in Merchant Center,
// zodat campagnes er automatisch op kunnen uitsluiten of splitsen.
import { supabaseAdmin } from './supabase/admin';
import { breakEvenRoas, parseMargin } from './profit';
import type { ProductRow } from './gads-extra';

export type ProductLabel = 'winnaar' | 'verlies' | 'zonder_verkoop' | 'neutraal';

export const LABEL_INFO: Record<ProductLabel, { naam: string; uitleg: string }> = {
  winnaar: { naam: 'Winnaar', uitleg: 'Verkoopt ruim boven break-even. Verdient meer budget, bijvoorbeeld een eigen campagne met een lager doel.' },
  verlies: { naam: 'Verlies', uitleg: 'Verkoopt wel, maar onder break-even. Hoger doel ROAS of uitsluiten.' },
  zonder_verkoop: { naam: 'Zonder verkoop', uitleg: 'Kost geld zonder één verkoop. Uitsluiten.' },
  neutraal: { naam: 'Neutraal', uitleg: 'Nog niet genoeg data of rond break-even. Blijft gewoon meedoen.' }
};

export const PRODUCT_RULES = {
  zombieMinClicks: 20,       // minimaal zoveel klikken zonder verkoop
  zombieAovMultiple: 2,      // en minstens 2x de gemiddelde orderwaarde uitgegeven
  lossMinCostAov: 1.5,       // verlies: minstens 1,5x de orderwaarde uitgegeven
  lossFactor: 0.8,           // en ROAS onder 80% van break-even
  winMinConv: 2,             // winnaar: minstens 2 verkopen
  winFactor: 1.2,            // en ROAS minstens 20% boven break-even
  restDays: 30,              // een uitgesloten product blijft zo lang uitgesloten, daarna krijgt het een nieuwe kans
  winnerHoldDays: 14         // een winnaar zakt niet meteen terug bij een rustige week
};

type Acc = { marge: number | null; value_incl_vat?: boolean | null };
export type Classified = { item_id: string; title: string; label: ProductLabel; clicks30: number; cost30: number; conv30: number; value30: number; margin: number | null };
type Prev = { item_id: string; label: ProductLabel; since: string };

export function classify(p: ProductRow, acc: Acc, aov: number): { label: ProductLabel; margin: number | null } {
  const margin = parseMargin(p.marginRaw) ?? (acc.marge ? Number(acc.marge) : null);
  const be = breakEvenRoas(acc, margin);
  if (!be || aov <= 0) return { label: 'neutraal', margin };
  const r = p.cost > 0 ? p.value / p.cost : 0;
  if (p.conv < 0.5 && p.clicks >= PRODUCT_RULES.zombieMinClicks && p.cost >= PRODUCT_RULES.zombieAovMultiple * aov) return { label: 'zonder_verkoop', margin };
  if (p.conv >= 0.5 && p.cost >= PRODUCT_RULES.lossMinCostAov * aov && r < be * PRODUCT_RULES.lossFactor) return { label: 'verlies', margin };
  if (p.conv >= PRODUCT_RULES.winMinConv && r >= be * PRODUCT_RULES.winFactor) return { label: 'winnaar', margin };
  return { label: 'neutraal', margin };
}

const daysSince = (d: string, now: Date) => Math.floor((now.getTime() - new Date(d).getTime()) / 86400000);

// Combineert de nieuwe indeling met het geheugen: uitgesloten producten krijgen pas na de rustperiode een nieuwe kans
export function mergeLabels(products: ProductRow[], prev: Prev[], acc: Acc, aov: number, now = new Date()) {
  const prevMap = new Map(prev.map((p) => [p.item_id, p]));
  const today = now.toISOString().slice(0, 10);
  const out: (Classified & { since: string })[] = [];
  const seen = new Set<string>();
  for (const p of products) {
    if (!p.id) continue;
    seen.add(p.id);
    const { label: fresh, margin } = classify(p, acc, aov);
    const old = prevMap.get(p.id);
    let label = fresh;
    let since = old && old.label === fresh ? old.since : today;
    if (old && fresh === 'neutraal') {
      const age = daysSince(old.since, now);
      if ((old.label === 'zonder_verkoop' || old.label === 'verlies') && age < PRODUCT_RULES.restDays) { label = old.label; since = old.since; }
      if (old.label === 'winnaar' && age < PRODUCT_RULES.winnerHoldDays) { label = 'winnaar'; since = old.since; }
    }
    out.push({ item_id: p.id, title: p.title, label, since, clicks30: p.clicks, cost30: Math.round(p.cost * 100) / 100, conv30: Math.round(p.conv * 10) / 10, value30: Math.round(p.value * 100) / 100, margin });
  }
  // Producten zonder kosten in 30 dagen: uitgesloten producten blijven tot het eind van de rustperiode uitgesloten
  for (const o of prev) {
    if (seen.has(o.item_id)) continue;
    if ((o.label === 'zonder_verkoop' || o.label === 'verlies') && daysSince(o.since, now) < PRODUCT_RULES.restDays) {
      out.push({ item_id: o.item_id, title: '', label: o.label, since: o.since, clicks30: 0, cost30: 0, conv30: 0, value30: 0, margin: null });
    }
  }
  return out;
}

export async function updateProductLabels(accountId: string, products: ProductRow[], acc: Acc, aov: number) {
  const sb = supabaseAdmin();
  const { data: prev } = await sb.from('product_labels').select('item_id,label,since,title').eq('account_id', accountId).limit(20000);
  const titles = new Map((prev ?? []).map((p) => [p.item_id, p.title]));
  const merged = mergeLabels(products, (prev ?? []) as Prev[], acc, aov).map((m) => ({ ...m, title: m.title || titles.get(m.item_id) || m.item_id }));
  const keep = new Set(merged.map((m) => m.item_id));
  const drop = (prev ?? []).map((p) => p.item_id).filter((id) => !keep.has(id));
  for (let i = 0; i < drop.length; i += 200) await sb.from('product_labels').delete().eq('account_id', accountId).in('item_id', drop.slice(i, i + 200));
  for (let i = 0; i < merged.length; i += 500) {
    await sb.from('product_labels').upsert(merged.slice(i, i + 500).map((m) => ({ account_id: accountId, ...m, updated_at: new Date().toISOString() })));
  }
  const count = (l: ProductLabel) => merged.filter((m) => m.label === l).length;
  return { total: merged.length, winnaar: count('winnaar'), verlies: count('verlies'), zonder_verkoop: count('zonder_verkoop') };
}
