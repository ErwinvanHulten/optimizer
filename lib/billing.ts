import Stripe from 'stripe';
import { supabaseAdmin } from './supabase/admin';

// Stripe en abonnementen. Alle prijzen zijn exclusief btw; Stripe Tax rekent de btw erbij.

export type Plan = {
  id: string; naam: string; ondertitel: string | null; budget_limit: number | null;
  price_month: number | null; price_year_month: number | null; features: string[];
  highlight: boolean; op_maat: boolean; active: boolean; sort: number;
  stripe_product_id: string | null; stripe_price_month_id: string | null; stripe_price_year_id: string | null;
};

export const GRACE_DAYS = 7;

let client: Stripe | null = null;
export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error('STRIPE_SECRET_KEY ontbreekt in Vercel');
  if (!client) client = new Stripe(key, { apiVersion: '2025-08-27.basil' });
  return client;
}
export const stripeReady = () => !!process.env.STRIPE_SECRET_KEY?.trim();

const cents = (eur: number) => Math.round(eur * 100);

// Pakket naar Stripe: product bijwerken en, als een bedrag is veranderd, een nieuwe prijs maken.
// Stripe prijzen zijn niet te wijzigen. Bestaande klanten houden hun oude prijs.
export async function syncPlanToStripe(input: Plan): Promise<Partial<Plan>> {
  const s = stripe();
  let plan = input;
  const out: Partial<Plan> = {};
  if (plan.op_maat) return out;
  let productId = plan.stripe_product_id;
  const productData = {
    name: `Optimizer ${plan.naam}`,
    description: plan.budget_limit ? `Advertentiebudget tot € ${plan.budget_limit.toLocaleString('nl-NL')} per maand` : 'Onbeperkt advertentiebudget',
    metadata: { plan_id: plan.id },
    tax_code: 'txcd_10103001' // Software as a service, zakelijk gebruik
  };
  const missing = (e: any) => e?.code === 'resource_missing' || e?.statusCode === 404;
  // Bestaat het product niet in deze Stripe omgeving (bijvoorbeeld na de overstap van test naar live)? Dan opnieuw aanmaken.
  if (productId) {
    try { await s.products.update(productId, { ...productData, active: plan.active }); }
    catch (e) { if (!missing(e)) throw e; productId = null; plan = { ...plan, stripe_price_month_id: null, stripe_price_year_id: null }; out.stripe_price_month_id = null; out.stripe_price_year_id = null; }
  }
  if (!productId) { const p = await s.products.create({ ...productData, active: plan.active }); productId = p.id; out.stripe_product_id = productId; }

  async function ensurePrice(currentId: string | null, amount: number | null, interval: 'month' | 'year'): Promise<string | null> {
    if (amount == null || amount <= 0) {
      if (currentId) await s.prices.update(currentId, { active: false });
      return null;
    }
    const want = interval === 'month' ? cents(amount) : cents(amount) * 12;
    if (currentId) {
      try {
        const cur = await s.prices.retrieve(currentId);
        if (cur.unit_amount === want && cur.active && cur.product === productId) return currentId;
        await s.prices.update(currentId, { active: false });
      } catch (e) { if (!missing(e)) throw e; }
    }
    const p = await s.prices.create({
      product: productId!, currency: 'eur', unit_amount: want, tax_behavior: 'exclusive',
      recurring: { interval }, metadata: { plan_id: plan.id, interval }
    });
    return p.id;
  }
  const m = await ensurePrice(plan.stripe_price_month_id, plan.price_month, 'month');
  const y = await ensurePrice(plan.stripe_price_year_id, plan.price_year_month, 'year');
  if (m !== input.stripe_price_month_id) out.stripe_price_month_id = m;
  if (y !== input.stripe_price_year_id) out.stripe_price_year_id = y;
  return out;
}

// Stripe status naar de status van de omgeving
export function statusFromSub(s: Stripe.Subscription['status']): string {
  if (s === 'active' || s === 'trialing') return 'actief';
  if (s === 'past_due' || s === 'unpaid') return 'achterstand';
  if (s === 'canceled' || s === 'incomplete_expired') return 'opgezegd';
  return 'nieuw';
}

// Abonnement uit Stripe vastleggen bij de omgeving
export async function applySubscription(sub: Stripe.Subscription, workspaceHint?: string | null) {
  const sb = supabaseAdmin();
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  let wsId = workspaceHint || (sub.metadata?.workspace_id ?? null);
  if (!wsId) {
    const { data } = await sb.from('workspaces').select('id').or(`stripe_subscription_id.eq.${sub.id},stripe_customer_id.eq.${customerId}`).limit(1).maybeSingle();
    wsId = data?.id ?? null;
  }
  if (!wsId) return null;
  const item = sub.items?.data?.[0];
  const priceId = item?.price?.id ?? null;
  const interval = (item?.price?.recurring?.interval as 'month' | 'year' | undefined) ?? null;
  let planId: string | null = null;
  if (priceId) {
    const { data: plan } = await sb.from('plans').select('id').or(`stripe_price_month_id.eq.${priceId},stripe_price_year_id.eq.${priceId}`).limit(1).maybeSingle();
    planId = plan?.id ?? (item?.price?.metadata?.plan_id || null);
  }
  // Sinds API versie 2025 staat de periode op het abonnementsitem
  const end = (item as any)?.current_period_end ?? (sub as any).current_period_end ?? null;
  const update: Record<string, unknown> = {
    status: statusFromSub(sub.status),
    stripe_customer_id: customerId,
    stripe_subscription_id: sub.status === 'canceled' ? null : sub.id,
    billing_interval: interval,
    current_period_end: end ? new Date(end * 1000).toISOString() : null,
    cancel_at_period_end: !!sub.cancel_at_period_end || !!sub.cancel_at
  };
  const { data: cur } = await sb.from('workspaces').select('plan_id').eq('id', wsId).maybeSingle();
  if (planId) update.plan_id = planId;
  // Ander pakket: de budgetklok begint opnieuw. Een verlenging verandert niets aan de klok.
  if (planId && cur?.plan_id !== planId) update.over_budget_since = null;
  await sb.from('workspaces').update(update).eq('id', wsId).neq('kind', 'brandness');
  return wsId;
}

// Besteding van een omgeving in de laatste 30 dagen, over al haar accounts
export async function spend30(workspaceId: string): Promise<number> {
  const sb = supabaseAdmin();
  const { data: accs } = await sb.from('accounts').select('id').eq('workspace_id', workspaceId);
  const ids = (accs ?? []).map((a) => a.id);
  if (!ids.length) return 0;
  const { data } = await sb.from('campaign_stats').select('cost30').in('account_id', ids);
  return Math.round((data ?? []).reduce((t, r) => t + Number(r.cost30 || 0), 0));
}

export type BudgetState = { limit: number | null; spend: number; over: boolean; daysLeft: number | null; blocked: boolean };

export function budgetState(ws: { over_budget_since: string | null; spend30: number | null }, limit: number | null): BudgetState {
  const spend = Number(ws.spend30 || 0);
  const over = limit != null && spend > limit;
  if (!over || !ws.over_budget_since) return { limit, spend, over, daysLeft: over ? GRACE_DAYS : null, blocked: false };
  const passed = (Date.now() - new Date(ws.over_budget_since).getTime()) / 86400000;
  const daysLeft = Math.max(0, Math.ceil(GRACE_DAYS - passed));
  return { limit, spend, over, daysLeft, blocked: daysLeft <= 0 };
}

// Dagelijks: besteding meten en de klok starten of stoppen. Brandness valt erbuiten.
export async function checkBudgets() {
  const sb = supabaseAdmin();
  const { data: wss } = await sb.from('workspaces').select('id,kind,status,plan_id,over_budget_since').eq('kind', 'klant').in('status', ['actief', 'achterstand']);
  const { data: plans } = await sb.from('plans').select('id,budget_limit');
  const limits = new Map((plans ?? []).map((p) => [p.id, p.budget_limit == null ? null : Number(p.budget_limit)]));
  let checked = 0;
  for (const w of wss ?? []) {
    const spend = await spend30(w.id);
    const limit = w.plan_id ? limits.get(w.plan_id) ?? null : null;
    const over = limit != null && spend > limit;
    await sb.from('workspaces').update({
      spend30: spend, spend_checked_at: new Date().toISOString(),
      over_budget_since: over ? (w.over_budget_since ?? new Date().toISOString()) : null
    }).eq('id', w.id);
    checked++;
  }
  return checked;
}

// Mogen de automatiseringen voor dit account draaien? Nee als de omgeving 7 dagen boven haar budget zit.
export async function automationBlockedFor(accountId: string): Promise<string | null> {
  const sb = supabaseAdmin();
  const { data: acc } = await sb.from('accounts').select('workspace_id').eq('id', accountId).maybeSingle();
  if (!acc) return null;
  const { data: ws } = await sb.from('workspaces').select('kind,status,plan_id,over_budget_since,spend30').eq('id', acc.workspace_id).maybeSingle();
  if (!ws || ws.kind === 'brandness') return null;
  if (!['actief', 'achterstand'].includes(ws.status)) return 'Geen actief abonnement';
  if (!ws.plan_id) return null;
  const { data: plan } = await sb.from('plans').select('budget_limit').eq('id', ws.plan_id).maybeSingle();
  const st = budgetState(ws, plan?.budget_limit == null ? null : Number(plan.budget_limit));
  return st.blocked ? 'Advertentiebudget hoger dan het pakket toestaat, automatiseringen staan stil tot er is geüpgraded' : null;
}
