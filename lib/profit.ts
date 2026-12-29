// Winst en break-even op één plek. Alleen zinvol voor e-commerce met een ingevulde marge.
export const VAT = 1.21;

type Acc = { model?: string | null; marge?: number | string | null; value_incl_vat?: boolean | null };

const m = (a: Acc) => (a.marge != null && Number(a.marge) > 0 ? Number(a.marge) : null);
const vat = (a: Acc) => (a.value_incl_vat ? VAT : 1);

// Break-even ROAS: bij deze ROAS speel je quitte na advertentiekosten
export function breakEvenRoas(a: Acc, margeOverride?: number | null): number | null {
  const mg = margeOverride ?? m(a);
  return mg ? vat(a) / mg : null;
}

// Brutowinst na advertentiekosten
export function profitOf(value: number, cost: number, a: Acc, margeOverride?: number | null): number | null {
  const mg = margeOverride ?? m(a);
  return mg ? (value / vat(a)) * mg - cost : null;
}

export type Rendement = { status: 'winst' | 'rond' | 'verlies' | 'onbekend'; label: string; roas: number; be: number | null; profit: number | null; ratio: number | null };

export function rendementOf(t: { cost: number; value: number }, a: Acc): Rendement {
  const be = breakEvenRoas(a);
  const roas = t.cost > 0 ? t.value / t.cost : 0;
  if (a.model !== 'ecommerce') return { status: 'onbekend', label: '', roas, be: null, profit: null, ratio: null };
  if (!be) return { status: 'onbekend', label: 'Marge ontbreekt', roas, be, profit: null, ratio: null };
  if (t.cost < 50) return { status: 'onbekend', label: 'Te weinig data', roas, be, profit: profitOf(t.value, t.cost, a), ratio: null };
  const ratio = roas / be;
  const profit = profitOf(t.value, t.cost, a);
  if (ratio >= 1.1) return { status: 'winst', label: 'Winstgevend', roas, be, profit, ratio };
  if (ratio >= 0.95) return { status: 'rond', label: 'Rond break-even', roas, be, profit, ratio };
  return { status: 'verlies', label: 'Verliesgevend', roas, be, profit, ratio };
}

// Marge uit een custom label in de feed, bijvoorbeeld "35", "35%" of "0,35"
export function parseMargin(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const n = Number(String(raw).replace('%', '').replace(',', '.').trim());
  if (!isFinite(n) || n <= 0) return null;
  const f = n > 1 ? n / 100 : n;
  return f > 0 && f < 1 ? f : null;
}
