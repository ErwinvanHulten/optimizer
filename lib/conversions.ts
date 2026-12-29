// Conversiedetails en funnel ophalen. Elke query apart beveiligd: een fout hier breekt de rest niet.
import { enums } from 'google-ads-api';
import { customer } from './gads';

const nm = (e: Record<string | number, string | number>, v: unknown) => (typeof v === 'number' ? String(e[v] ?? v) : String(v ?? ''));

export type ConvDetail = {
  resource: string; name: string; category: string; type: string; primary: boolean; counting: string; attribution: string;
  defaultValue: number; alwaysDefault: boolean; conv30: number; value30: number; conv7: number;
};
export type FunnelStage = { clicks: number; cart: number; checkout: number; purchase: number; cost: number };
export type Funnel = FunnelStage & {
  measured: { cart: boolean; checkout: boolean; purchase: boolean };
  perCampaign: (FunnelStage & { id: string; name: string })[];
  devices?: { device: string; clicks: number; cart: number; checkout: number; purchase: number }[];
  // De 90 dagen daarvoor (dag 31 t/m 120), om de checkout tegen het eigen gemiddelde te leggen
  history?: { checkout: number; purchase: number };
};

export const MICRO = ['ADD_TO_CART', 'BEGIN_CHECKOUT', 'PAGE_VIEW', 'ENGAGEMENT', 'DOWNLOAD', 'SIGNUP', 'OUTBOUND_CLICK', 'GET_DIRECTIONS', 'STORE_VISIT', 'DEFAULT'];
export const LEAD = ['SUBMIT_LEAD_FORM', 'PHONE_CALL_LEAD', 'IMPORTED_LEAD', 'QUALIFIED_LEAD', 'CONVERTED_LEAD', 'CONTACT', 'BOOK_APPOINTMENT', 'REQUEST_QUOTE'];

export async function getConversionDetails(cid: string): Promise<ConvDetail[]> {
  const c: any = await customer(cid);
  const actions = await c.query(`
    SELECT conversion_action.resource_name, conversion_action.name, conversion_action.category, conversion_action.type,
      conversion_action.primary_for_goal, conversion_action.counting_type, conversion_action.attribution_model_settings.attribution_model,
      conversion_action.value_settings.default_value, conversion_action.value_settings.always_use_default_value
    FROM conversion_action WHERE conversion_action.status = 'ENABLED'`);
  const per = async (range: string) => {
    const rows = await c.query(`
      SELECT segments.conversion_action, metrics.all_conversions, metrics.all_conversions_value
      FROM customer WHERE segments.date DURING ${range}`);
    const m = new Map<string, { conv: number; value: number }>();
    for (const r of rows) {
      const k = String(r.segments?.conversion_action);
      const cur = m.get(k) ?? { conv: 0, value: 0 };
      cur.conv += Number(r.metrics?.all_conversions ?? 0); cur.value += Number(r.metrics?.all_conversions_value ?? 0);
      m.set(k, cur);
    }
    return m;
  };
  const [m30, m7] = await Promise.all([per('LAST_30_DAYS'), per('LAST_7_DAYS')]);
  return actions.map((r: any) => {
    const a = r.conversion_action;
    const rn = String(a.resource_name);
    return {
      resource: rn, name: String(a.name ?? ''),
      category: nm(enums.ConversionActionCategory as never, a.category),
      type: nm(enums.ConversionActionType as never, a.type),
      primary: Boolean(a.primary_for_goal),
      counting: nm(enums.ConversionActionCountingType as never, a.counting_type),
      attribution: nm(enums.AttributionModel as never, a.attribution_model_settings?.attribution_model),
      defaultValue: Number(a.value_settings?.default_value ?? 0),
      alwaysDefault: Boolean(a.value_settings?.always_use_default_value),
      conv30: m30.get(rn)?.conv ?? 0, value30: m30.get(rn)?.value ?? 0, conv7: m7.get(rn)?.conv ?? 0
    };
  });
}

// Funnel per actieve campagne: klikken en kosten uit de campagnedata, stappen uit de conversiecategorieën
export async function getFunnel(cid: string, campaigns: { campaign_id: string; name: string; status: string; clicks30: number; cost30: number }[]): Promise<Funnel> {
  const c: any = await customer(cid);
  // Winkelwagen en checkout: secundair, dus uit alle conversies, per stap de grootste meting (geen dubbele tags optellen).
  // Aankoop: alleen primaire conversies, zodat de funnel klopt met de conversiecijfers in het overzicht.
  const rows = await c.query(`
    SELECT campaign.id, campaign.status, segments.conversion_action, segments.conversion_action_category, metrics.all_conversions, metrics.conversions
    FROM campaign
    WHERE segments.date DURING LAST_30_DAYS AND campaign.status = 'ENABLED'
      AND segments.conversion_action_category IN ('ADD_TO_CART', 'BEGIN_CHECKOUT', 'PURCHASE')`);
  const perAction = new Map<string, Map<string, { cat: string; all: number; prim: number }>>();
  for (const r of rows) {
    const id = String(r.campaign?.id);
    const act = String(r.segments?.conversion_action);
    const cat = nm(enums.ConversionActionCategory as never, r.segments?.conversion_action_category);
    if (!perAction.has(id)) perAction.set(id, new Map());
    const m = perAction.get(id)!;
    const cur = m.get(act) ?? { cat, all: 0, prim: 0 };
    cur.all += Number(r.metrics?.all_conversions ?? 0); cur.prim += Number(r.metrics?.conversions ?? 0);
    m.set(act, cur);
  }
  const by = new Map<string, { cart: number; checkout: number; purchase: number }>();
  const seen = { cart: false, checkout: false, purchase: false };
  for (const [id, m] of perAction) {
    const vals = [...m.values()];
    const maxAll = (cat: string) => Math.max(0, ...vals.filter((v) => v.cat === cat).map((v) => v.all));
    const cart = maxAll('ADD_TO_CART'), checkout = maxAll('BEGIN_CHECKOUT');
    const purchase = vals.filter((v) => v.cat === 'PURCHASE').reduce((t, v) => t + v.prim, 0);
    if (cart > 0) seen.cart = true; if (checkout > 0) seen.checkout = true; if (purchase > 0) seen.purchase = true;
    by.set(id, { cart, checkout, purchase });
  }
  const perCampaign = campaigns.filter((x) => x.status === 'ENABLED' && (x.clicks30 > 0 || by.has(x.campaign_id))).map((x) => ({
    id: x.campaign_id, name: x.name, clicks: x.clicks30, cost: x.cost30,
    cart: Math.round(by.get(x.campaign_id)?.cart ?? 0), checkout: Math.round(by.get(x.campaign_id)?.checkout ?? 0), purchase: Math.round(by.get(x.campaign_id)?.purchase ?? 0)
  })).sort((a, b) => b.cost - a.cost);
  const tot = perCampaign.reduce((t, x) => ({ clicks: t.clicks + x.clicks, cart: t.cart + x.cart, checkout: t.checkout + x.checkout, purchase: t.purchase + x.purchase, cost: t.cost + x.cost }), { clicks: 0, cart: 0, checkout: 0, purchase: 0, cost: 0 });
  // Verdeling per apparaat: haakt mobiel veel vaker af, dan zit het probleem meestal in de mobiele checkout
  let devices: Funnel['devices'];
  try {
    const dr = await c.query(`
      SELECT segments.device, segments.conversion_action, segments.conversion_action_category, metrics.all_conversions, metrics.conversions
      FROM campaign
      WHERE segments.date DURING LAST_30_DAYS AND campaign.status = 'ENABLED'
        AND segments.conversion_action_category IN ('ADD_TO_CART', 'BEGIN_CHECKOUT', 'PURCHASE')`);
    const cr = await c.query(`SELECT segments.device, metrics.clicks FROM campaign WHERE segments.date DURING LAST_30_DAYS AND campaign.status = 'ENABLED' AND metrics.clicks > 0`);
    const dev = new Map<string, { clicks: number; acts: Map<string, number>; co: Map<string, number>; purchase: number }>();
    const get = (d: string) => { if (!dev.has(d)) dev.set(d, { clicks: 0, acts: new Map(), co: new Map(), purchase: 0 }); return dev.get(d)!; };
    for (const r of dr) {
      const d = nm(enums.Device as never, r.segments?.device);
      const cat = nm(enums.ConversionActionCategory as never, r.segments?.conversion_action_category);
      const g = get(d);
      if (cat === 'ADD_TO_CART') { const a = String(r.segments?.conversion_action); g.acts.set(a, (g.acts.get(a) ?? 0) + Number(r.metrics?.all_conversions ?? 0)); }
      else if (cat === 'BEGIN_CHECKOUT') { const a = String(r.segments?.conversion_action); g.co.set(a, (g.co.get(a) ?? 0) + Number(r.metrics?.all_conversions ?? 0)); }
      else g.purchase += Number(r.metrics?.conversions ?? 0);
    }
    for (const r of cr) get(nm(enums.Device as never, r.segments?.device)).clicks += Number(r.metrics?.clicks ?? 0);
    devices = [...dev.entries()].filter(([d]) => ['MOBILE', 'DESKTOP', 'TABLET'].includes(d)).map(([device, g]) => ({
      device, clicks: g.clicks, cart: Math.round(Math.max(0, ...g.acts.values())), checkout: Math.round(Math.max(0, ...g.co.values())), purchase: Math.round(g.purchase)
    })).filter((x) => x.clicks > 0 || x.cart > 0);
  } catch { devices = undefined; }
  // Eigen gemiddelde: checkout en aankoop over de 90 dagen voor de laatste 30
  let history: Funnel['history'];
  try {
    const d = (n: number) => { const x = new Date(Date.now() - n * 86400000); return x.toISOString().slice(0, 10); };
    const hr = await c.query(`
      SELECT campaign.id, segments.conversion_action, segments.conversion_action_category, metrics.all_conversions, metrics.conversions
      FROM campaign
      WHERE segments.date BETWEEN '${d(120)}' AND '${d(31)}'
        AND segments.conversion_action_category IN ('BEGIN_CHECKOUT', 'PURCHASE')`);
    const co = new Map<string, Map<string, number>>();
    let purchase = 0;
    for (const r of hr) {
      const cat = nm(enums.ConversionActionCategory as never, r.segments?.conversion_action_category);
      if (cat === 'PURCHASE') { purchase += Number(r.metrics?.conversions ?? 0); continue; }
      const id = String(r.campaign?.id), a = String(r.segments?.conversion_action);
      if (!co.has(id)) co.set(id, new Map());
      co.get(id)!.set(a, (co.get(id)!.get(a) ?? 0) + Number(r.metrics?.all_conversions ?? 0));
    }
    const checkout = [...co.values()].reduce((t, m) => t + Math.max(0, ...m.values()), 0);
    history = { checkout: Math.round(checkout), purchase: Math.round(purchase) };
  } catch { history = undefined; }
  return { ...tot, measured: seen, perCampaign, devices, history };
}
