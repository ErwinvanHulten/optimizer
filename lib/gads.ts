import { GoogleAdsApi, enums } from 'google-ads-api';
import { getRefreshToken, recordAuthError } from './google-connection';

// Waarden opschonen: spaties, enters of aanhalingstekens rond een geplakte waarde breken de inlogstap bij Google
const env = (k: string) => (process.env[k] ?? '').trim().replace(/^["']|["']$/g, '');

const api = () => {
  const missing = ['GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET'].filter((k) => !env(k));
  if (missing.length) throw new Error(`${missing.join(' en ')} ontbreekt in Vercel project ${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL ?? 'onbekend'} (${process.env.VERCEL_ENV ?? 'onbekend'}). Check Settings > Environment Variables van dat project.`);
  return new GoogleAdsApi({
    client_id: env('GOOGLE_ADS_CLIENT_ID'),
    client_secret: env('GOOGLE_ADS_CLIENT_SECRET'),
    developer_token: env('GOOGLE_ADS_DEVELOPER_TOKEN') || 'niet-meer-nodig'
  });
};

const mcc = () => env('GOOGLE_ADS_MCC_ID').replace(/\D/g, '');

export async function customer(cid: string) {
  return api().Customer({
    customer_id: cid,
    login_customer_id: mcc(),
    refresh_token: await getRefreshToken()
  });
}

function manager() {
  return customer(mcc());
}

// Enum nummers naar namen (google-ads-api geeft numerieke enums terug)
const enumName = (e: Record<string | number, string | number>, v: unknown) =>
  typeof v === 'number' ? String(e[v] ?? v) : String(v ?? '');

export const channelName = (v: unknown) => enumName(enums.AdvertisingChannelType as never, v);
export const biddingName = (v: unknown) => enumName(enums.BiddingStrategyType as never, v);
export const statusName = (v: unknown) => enumName(enums.CampaignStatus as never, v);
export const matchName = (v: unknown) => enumName(enums.KeywordMatchType as never, v);
export const convCategoryName = (v: unknown) => enumName(enums.ConversionActionCategory as never, v);
const linkStatusName = (v: unknown) => enumName(enums.ManagerLinkStatus as never, v);

const micros = (v: unknown) => (Number(v) || 0) / 1e6;

// ---------------------------------------------------------------------------
// MCC: accounts onder het MCC en uitnodigingen voor externe accounts
// ---------------------------------------------------------------------------
export async function listMccAccounts() {
  const rows = await (await manager()).query(`
    SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.status
    FROM customer_client
    WHERE customer_client.level = 1 AND customer_client.status = 'ENABLED' AND customer_client.manager = FALSE`);
  return rows.map((r) => ({
    id: String(r.customer_client?.id ?? ''),
    naam: String(r.customer_client?.descriptive_name ?? '')
  })).sort((a, b) => a.naam.localeCompare(b.naam));
}

export async function sendLinkInvite(cid: string): Promise<string> {
  const res = await (await manager()).customerClientLinks.create({
    client_customer: `customers/${cid}`,
    status: enums.ManagerLinkStatus.PENDING
  });
  return String(res.result?.resource_name ?? '');
}

export async function getLinkStatus(cid: string): Promise<string | null> {
  const rows = await (await manager()).query(`
    SELECT customer_client_link.client_customer, customer_client_link.status
    FROM customer_client_link
    WHERE customer_client_link.client_customer = 'customers/${cid}'`);
  if (!rows.length) return null;
  return linkStatusName(rows[0].customer_client_link?.status);
}

export async function getAccountInfo(cid: string) {
  const rows = await (await customer(cid)).query(`SELECT customer.descriptive_name, customer.currency_code FROM customer LIMIT 1`);
  return { naam: String(rows[0]?.customer?.descriptive_name ?? ''), currency: String(rows[0]?.customer?.currency_code ?? 'EUR') };
}

// ---------------------------------------------------------------------------
// Data voor de detectoren
// ---------------------------------------------------------------------------
export type CampaignRow = {
  campaign_id: string; name: string; channel: string; status: string; bidding: string;
  target_roas: number | null; target_cpa: number | null; budget_daily: number;
  cost30: number; conv30: number; value30: number; clicks30: number; impr30: number;
  budget_lost_is: number | null; search_is: number | null;
};

const CAMPAIGN_BASE = `
  campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.bidding_strategy_type,
  campaign.maximize_conversion_value.target_roas, campaign.target_roas.target_roas,
  campaign.maximize_conversions.target_cpa_micros, campaign.target_cpa.target_cpa_micros,
  campaign_budget.amount_micros,
  metrics.cost_micros, metrics.conversions, metrics.conversions_value, metrics.clicks, metrics.impressions`;

export async function getCampaigns(cid: string): Promise<CampaignRow[]> {
  const c = await customer(cid);
  const where = `WHERE segments.date DURING LAST_30_DAYS AND campaign.status != 'REMOVED'`;
  let rows;
  let withIs = true;
  try {
    rows = await c.query(`SELECT ${CAMPAIGN_BASE}, metrics.search_budget_lost_impression_share, metrics.search_impression_share FROM campaign ${where}`);
  } catch {
    withIs = false;
    rows = await c.query(`SELECT ${CAMPAIGN_BASE} FROM campaign ${where}`);
  }
  return rows.map((r) => {
    const cp = r.campaign!;
    const tr = cp.maximize_conversion_value?.target_roas ?? cp.target_roas?.target_roas ?? null;
    const tc = cp.maximize_conversions?.target_cpa_micros ?? cp.target_cpa?.target_cpa_micros ?? null;
    const m = r.metrics!;
    return {
      campaign_id: String(cp.id),
      name: String(cp.name ?? ''),
      channel: channelName(cp.advertising_channel_type),
      status: statusName(cp.status),
      bidding: biddingName(cp.bidding_strategy_type),
      target_roas: tr ? Number(tr) : null,
      target_cpa: tc ? micros(tc) : null,
      budget_daily: micros(r.campaign_budget?.amount_micros),
      cost30: micros(m.cost_micros),
      conv30: Number(m.conversions) || 0,
      value30: Number(m.conversions_value) || 0,
      clicks30: Number(m.clicks) || 0,
      impr30: Number(m.impressions) || 0,
      budget_lost_is: withIs && m.search_budget_lost_impression_share != null ? Number(m.search_budget_lost_impression_share) : null,
      search_is: withIs && m.search_impression_share != null ? Number(m.search_impression_share) : null
    };
  });
}

export type DailyRow = { campaign_id: string; date: string; cost: number; conv: number; value: number; impr: number };

export async function getDaily(cid: string): Promise<DailyRow[]> {
  const rows = await (await customer(cid)).query(`
    SELECT campaign.id, segments.date, metrics.cost_micros, metrics.conversions, metrics.conversions_value, metrics.impressions
    FROM campaign
    WHERE segments.date DURING LAST_30_DAYS AND campaign.status != 'REMOVED'`);
  return rows.map((r) => ({
    campaign_id: String(r.campaign?.id),
    date: String(r.segments?.date),
    cost: micros(r.metrics?.cost_micros),
    conv: Number(r.metrics?.conversions) || 0,
    value: Number(r.metrics?.conversions_value) || 0,
    impr: Number(r.metrics?.impressions) || 0
  }));
}

export async function getMonthToDateCost(cid: string): Promise<number> {
  const rows = await (await customer(cid)).query(`SELECT metrics.cost_micros FROM customer WHERE segments.date DURING THIS_MONTH`);
  return rows.reduce((s, r) => s + micros(r.metrics?.cost_micros), 0);
}

export type SearchTermRow = { campaign_id: string; campaign_name: string; term: string; cost: number; clicks: number; conv: number; value: number };

// Zoektermen van alle campagnetypes, ook Performance Max. Het campaign search term rapport bevat PMax met kosten,
// zolang er geen zoekwoordsegmenten in de query zitten. Valt terug op het oude rapport als het nieuwe niet lukt.
export async function getSearchTerms(cid: string): Promise<SearchTermRow[]> {
  const c = await customer(cid);
  let rows: any[] = [];
  let field: 'campaign_search_term_view' | 'search_term_view' = 'campaign_search_term_view';
  try {
    rows = await c.query(`
      SELECT campaign.id, campaign.name, campaign_search_term_view.search_term,
        metrics.cost_micros, metrics.clicks, metrics.conversions, metrics.conversions_value
      FROM campaign_search_term_view
      WHERE segments.date DURING LAST_30_DAYS AND metrics.clicks > 0`);
  } catch {
    field = 'search_term_view';
    rows = await c.query(`
      SELECT campaign.id, campaign.name, search_term_view.search_term,
        metrics.cost_micros, metrics.clicks, metrics.conversions, metrics.conversions_value
      FROM search_term_view
      WHERE segments.date DURING LAST_30_DAYS AND metrics.cost_micros > 0`);
  }
  const map = new Map<string, SearchTermRow>();
  for (const r of rows) {
    const term = String(r[field]?.search_term ?? '').toLowerCase().trim();
    if (!term) continue;
    const key = `${r.campaign?.id}|${term}`;
    const cur = map.get(key) ?? { campaign_id: String(r.campaign?.id), campaign_name: String(r.campaign?.name ?? ''), term, cost: 0, clicks: 0, conv: 0, value: 0 };
    cur.cost += micros(r.metrics?.cost_micros);
    cur.clicks += Number(r.metrics?.clicks) || 0;
    cur.conv += Number(r.metrics?.conversions) || 0;
    cur.value += Number(r.metrics?.conversions_value) || 0;
    map.set(key, cur);
  }
  return [...map.values()];
}

// Bestaande uitsluitingen (lijsten + campagne niveau) en actieve zoekwoorden, voor de dubbelcheck
export async function getNegativesAndKeywords(cid: string) {
  const c = await customer(cid);
  const negatives = new Set<string>();
  const keywords = new Set<string>();
  const add = (set: Set<string>, t: unknown) => { const s = String(t ?? '').toLowerCase().trim(); if (s) set.add(s); };

  const shared = await c.query(`
    SELECT shared_criterion.keyword.text, shared_set.type, shared_set.status
    FROM shared_criterion
    WHERE shared_set.type = 'NEGATIVE_KEYWORDS' AND shared_set.status = 'ENABLED'`);
  shared.forEach((r) => add(negatives, r.shared_criterion?.keyword?.text));

  const camp = await c.query(`
    SELECT campaign_criterion.keyword.text
    FROM campaign_criterion
    WHERE campaign_criterion.negative = TRUE AND campaign_criterion.type = 'KEYWORD' AND campaign.status != 'REMOVED'`);
  camp.forEach((r) => add(negatives, r.campaign_criterion?.keyword?.text));

  const adg = await c.query(`
    SELECT ad_group_criterion.keyword.text, ad_group_criterion.negative
    FROM ad_group_criterion
    WHERE ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.status = 'ENABLED' AND campaign.status = 'ENABLED'`);
  adg.forEach((r) => add(r.ad_group_criterion?.negative ? negatives : keywords, r.ad_group_criterion?.keyword?.text));

  return { negatives, keywords };
}

export type ConversionActionRow = { resource: string; name: string; category: string; primary_for_goal: boolean };

export async function getConversionActions(cid: string): Promise<ConversionActionRow[]> {
  const rows = await (await customer(cid)).query(`
    SELECT conversion_action.resource_name, conversion_action.name, conversion_action.category, conversion_action.primary_for_goal
    FROM conversion_action
    WHERE conversion_action.status = 'ENABLED'`);
  return rows.map((r) => ({
    resource: String(r.conversion_action?.resource_name),
    name: String(r.conversion_action?.name ?? ''),
    category: convCategoryName(r.conversion_action?.category),
    primary_for_goal: Boolean(r.conversion_action?.primary_for_goal)
  }));
}

export function errorText(e: unknown): string {
  const anyE = e as { errors?: { message?: string }[]; message?: string; response?: { status?: number; data?: { error?: string; error_description?: string } }; code?: string | number };
  let msg = anyE?.errors?.[0]?.message || anyE?.message || String(e);
  // OAuth fouten (inlogstap bij Google) geven de echte reden in error_description
  const d = anyE?.response?.data;
  if (d?.error_description && !msg.includes(d.error_description)) msg = `${d.error || msg}: ${d.error_description}`;
  else if (d?.error && msg.length < 30 && !msg.includes(d.error)) msg = `${msg} (${d.error})`;
  if (anyE?.response?.status && msg.length < 60) msg = `${msg} [HTTP ${anyE.response.status}]`;
  recordAuthError(msg).catch(() => {});
  return msg;
}

// Totalen over een periode, voor de meting na een wijziging
export async function getPeriodTotals(cid: string, from: string, to: string, campaignId?: string | string[] | null) {
  const ids = (Array.isArray(campaignId) ? campaignId : campaignId ? [campaignId] : []).map(Number).filter((n) => n > 0);
  const where = ids.length === 1 ? ` AND campaign.id = ${ids[0]}` : ids.length > 1 ? ` AND campaign.id IN (${ids.join(',')})` : '';
  const rows = await (await customer(cid)).query(`
    SELECT metrics.cost_micros, metrics.conversions, metrics.conversions_value
    FROM campaign
    WHERE segments.date BETWEEN '${from}' AND '${to}'${where}`);
  return rows.reduce((t, r) => ({
    cost: t.cost + micros(r.metrics?.cost_micros),
    conv: t.conv + (Number(r.metrics?.conversions) || 0),
    value: t.value + (Number(r.metrics?.conversions_value) || 0)
  }), { cost: 0, conv: 0, value: 0 });
}
