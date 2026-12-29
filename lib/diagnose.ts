// Waarom krijgt een campagne geen vertoningen? Controleert zelf wat het team anders handmatig naloopt.
import { enums } from 'google-ads-api';
import { customer } from './gads';

const nm = (e: Record<string | number, string | number>, v: unknown) => (typeof v === 'number' ? String(e[v] ?? v) : String(v ?? ''));
const micros = (v: unknown) => Number(v ?? 0) / 1e6;

const REASON: Record<string, string> = {
  CAMPAIGN_PAUSED: 'Campagne staat op pauze', CAMPAIGN_REMOVED: 'Campagne is verwijderd', CAMPAIGN_ENDED: 'Einddatum van de campagne is verstreken',
  CAMPAIGN_PENDING: 'Campagne is nog niet gestart', CAMPAIGN_GROUP_PAUSED: 'Campagnegroep staat op pauze',
  BIDDING_STRATEGY_MISCONFIGURED: 'Biedstrategie is verkeerd ingesteld', BIDDING_STRATEGY_LIMITED: 'Biedstrategie is beperkt (doel waarschijnlijk te streng)',
  BUDGET_CONSTRAINED: 'Budget is beperkend', HAS_ADS_DISAPPROVED: 'Er zijn advertenties afgekeurd', HAS_ADS_LIMITED_BY_POLICY: 'Advertenties beperkt door beleid',
  MOST_ADS_UNDER_REVIEW: 'De meeste advertenties worden nog beoordeeld', NO_ASSET_GROUPS: 'Geen assetgroepen', ASSET_GROUPS_PAUSED: 'Alle assetgroepen staan op pauze',
  HAS_ASSET_GROUPS_DISAPPROVED: 'Assetgroepen afgekeurd', MOST_ASSET_GROUPS_UNDER_REVIEW: 'Assetgroepen worden nog beoordeeld'
};
const IGNORE = new Set(['BIDDING_STRATEGY_LEARNING', 'UNSPECIFIED', 'UNKNOWN']);

export type Diagnosis = { ok: string[]; problems: string[]; skipped: string[] };

export async function diagnoseDelivery(cid: string, campaignId: string, channel: string): Promise<Diagnosis> {
  const c: any = await customer(cid);
  const d: Diagnosis = { ok: [], problems: [], skipped: [] };
  const id = Number(campaignId);
  const isSearch = /SEARCH/.test(channel);
  const isPmax = /PERFORMANCE_MAX/.test(channel);

  // Account
  try {
    const r = await c.query(`SELECT customer.status FROM customer LIMIT 1`);
    const st = nm(enums.CustomerStatus as never, r[0]?.customer?.status);
    if (st && st !== 'ENABLED') d.problems.push(`Google Ads account heeft status ${st.toLowerCase()}`); else d.ok.push('Account actief');
  } catch { d.skipped.push('account'); }

  // Campagne: status en de redenen die Google zelf geeft
  try {
    const r = await c.query(`SELECT campaign.status, campaign.serving_status, campaign.primary_status, campaign.primary_status_reasons, campaign.end_date, campaign_budget.amount_micros FROM campaign WHERE campaign.id = ${id}`);
    const cp = r[0]?.campaign;
    const serving = nm(enums.CampaignServingStatus as never, cp?.serving_status);
    const reasons = ((cp?.primary_status_reasons ?? []) as unknown[]).map((x) => nm(enums.CampaignPrimaryStatusReason as never, x)).filter((x) => !IGNORE.has(x));
    if (serving && serving !== 'SERVING') d.problems.push(serving === 'ENDED' ? 'Einddatum van de campagne is verstreken' : serving === 'SUSPENDED' ? 'Campagne is opgeschort' : serving === 'PENDING' ? 'Campagne is nog niet gestart' : `Campagne draait niet (${serving.toLowerCase()})`);
    for (const x of reasons) { const t = REASON[x] ?? x.toLowerCase().replace(/_/g, ' '); if (!d.problems.includes(t)) d.problems.push(t); }
    if (!d.problems.length) d.ok.push('Campagne draait volgens Google');
    const budget = micros(r[0]?.campaign_budget?.amount_micros);
    if (budget > 0 && budget < 1) d.problems.push(`Dagbudget is maar € ${budget.toFixed(2).replace('.', ',')}`); else if (budget > 0) d.ok.push('Dagbudget ingesteld');
  } catch { d.skipped.push('campagne'); }

  // Advertenties
  if (!isPmax) {
    try {
      const r = await c.query(`SELECT ad_group_ad.policy_summary.approval_status FROM ad_group_ad WHERE campaign.id = ${id} AND ad_group_ad.status = 'ENABLED' AND ad_group.status = 'ENABLED'`);
      const st = r.map((x: any) => nm(enums.PolicyApprovalStatus as never, x.ad_group_ad?.policy_summary?.approval_status));
      const bad = st.filter((x: string) => x === 'DISAPPROVED').length;
      const good = st.filter((x: string) => x === 'APPROVED' || x === 'APPROVED_LIMITED' || x === 'AREA_OF_INTEREST_ONLY').length;
      if (!st.length) d.problems.push('Geen actieve advertenties in actieve advertentiegroepen');
      else if (!good) d.problems.push(bad ? `Alle ${st.length} advertenties zijn afgekeurd` : `Geen goedgekeurde advertenties (${st.length} in beoordeling)`);
      else { d.ok.push(`${good} advertenties goedgekeurd`); if (bad) d.problems.push(`${bad} advertenties afgekeurd`); }
    } catch { d.skipped.push('advertenties'); }
  }

  // Zoekwoorden: laag zoekvolume verklaart vaak een dag zonder vertoningen
  if (isSearch) {
    try {
      const r = await c.query(`SELECT ad_group_criterion.system_serving_status FROM ad_group_criterion WHERE campaign.id = ${id} AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.status = 'ENABLED' AND ad_group_criterion.negative = FALSE AND ad_group.status = 'ENABLED'`);
      const st = r.map((x: any) => nm(enums.CriterionSystemServingStatus as never, x.ad_group_criterion?.system_serving_status));
      const rare = st.filter((x: string) => x === 'RARELY_SERVED').length;
      if (!st.length) d.problems.push('Geen actieve zoekwoorden');
      else if (rare === st.length) d.problems.push(`Alle ${st.length} zoekwoorden hebben weinig zoekvolume`);
      else d.ok.push(`${st.length - rare} zoekwoorden met voldoende zoekvolume`);
    } catch { d.skipped.push('zoekwoorden'); }
  }

  // Facturering: accountbudget bij facturering op rekening, anders de betaalinstelling
  try {
    const r = await c.query(`SELECT account_budget.status, account_budget.approved_spending_limit_micros, account_budget.amount_served_micros, account_budget.approved_end_date_time FROM account_budget`);
    const active = r.map((x: any) => x.account_budget).filter((b: any) => nm(enums.AccountBudgetStatus as never, b?.status) === 'APPROVED');
    const now = Date.now();
    const live = active.filter((b: any) => !b.approved_end_date_time || new Date(String(b.approved_end_date_time).replace(' ', 'T')).getTime() > now);
    if (active.length && !live.length) d.problems.push('Accountbudget is verlopen');
    else if (live.some((b: any) => b.approved_spending_limit_micros && micros(b.amount_served_micros) >= micros(b.approved_spending_limit_micros) * 0.99)) d.problems.push('Accountbudget is op');
    else if (live.length) d.ok.push('Accountbudget beschikbaar');
    else {
      const bs = await c.query(`SELECT billing_setup.status FROM billing_setup`);
      const sts = bs.map((x: any) => nm(enums.BillingSetupStatus as never, x.billing_setup?.status));
      if (sts.length && !sts.includes('APPROVED')) d.problems.push('Betaalinstelling is niet goedgekeurd');
      else d.ok.push('Facturering in orde');
    }
  } catch { d.skipped.push('facturering'); }

  if (/SHOPPING|PERFORMANCE_MAX/.test(channel)) d.skipped.push('Merchant Center');
  return d;
}
