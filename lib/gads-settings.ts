// Instellingen en hygiëne data voor de standaard checks.
// Elke query staat los: faalt er één, dan slaan we alleen die check over.
import { enums } from 'google-ads-api';
import { customer, channelName } from './gads';

const name = (e: Record<string | number, string | number>, v: unknown) => (typeof v === 'number' ? String(e[v] ?? v) : String(v ?? ''));
const micros = (v: unknown) => (Number(v) || 0) / 1e6;

export type CampaignSetting = {
  id: string; name: string; channel: string;
  contentNetwork: boolean; partnerNetwork: boolean;
  geoType: string; systemStatus: string; aiMax: boolean; serving: string;
  automation: { type: string; status: string }[];
};

export type SettingsData = {
  campaigns: CampaignSetting[] | null;
  partnerPerf: Map<string, { cost: number; conv: number; value: number }> | null;
  exclusions: { appCategories: number; apps: number; placements: number; placementLists: number } | null;
  pmaxBrandExcluded: Set<string> | null;
  pmaxBrandShare: Map<string, { brand: number; total: number }> | null;
  rotateForever: Map<string, string> | null;
  assets: { perCampaign: Map<string, { sitelinks: number; callouts: number }>; account: { sitelinks: number; callouts: number } } | null;
  autoApplied: number | null;
  merchant: { total: number; notEligible: { id: string; title: string; issue: string; issues: string[] }[] } | null;
  errors: string[];
};

async function safe<T>(label: string, errors: string[], fn: () => Promise<T>): Promise<T | null> {
  try { return await fn(); } catch (e) {
    const anyE = e as { errors?: { message?: string }[]; message?: string };
    errors.push(`${label}: ${anyE?.errors?.[0]?.message || anyE?.message || String(e)}`);
    return null;
  }
}

function ymd(d: Date) { return d.toISOString().slice(0, 10); }

export async function getSettings(cid: string, brandTerms: string[]): Promise<SettingsData> {
  const c = await customer(cid);
  const errors: string[] = [];

  const campaigns = await safe('campagne instellingen', errors, async () => {
    const base = `campaign.id, campaign.name, campaign.advertising_channel_type,
      campaign.network_settings.target_content_network, campaign.network_settings.target_partner_search_network,
      campaign.geo_target_type_setting.positive_geo_target_type, campaign.bidding_strategy_system_status, campaign.serving_status`;
    let rows; let extended = true;
    try { rows = await c.query(`SELECT ${base}, campaign.asset_automation_settings, campaign.ai_max_setting.enable_ai_max FROM campaign WHERE campaign.status = 'ENABLED'`); }
    catch { extended = false; rows = await c.query(`SELECT ${base} FROM campaign WHERE campaign.status = 'ENABLED'`); }
    return rows.map((r) => {
      const cp = r.campaign as Record<string, any>;
      return {
        id: String(cp.id), name: String(cp.name ?? ''), channel: channelName(cp.advertising_channel_type),
        contentNetwork: Boolean(cp.network_settings?.target_content_network),
        partnerNetwork: Boolean(cp.network_settings?.target_partner_search_network),
        geoType: name(enums.PositiveGeoTargetType as never, cp.geo_target_type_setting?.positive_geo_target_type),
        systemStatus: name(enums.BiddingStrategySystemStatus as never, cp.bidding_strategy_system_status),
        serving: name(enums.CampaignServingStatus as never, cp.serving_status),
        aiMax: extended ? Boolean(cp.ai_max_setting?.enable_ai_max) : false,
        automation: extended ? (cp.asset_automation_settings ?? []).map((s: any) => ({
          type: name(enums.AssetAutomationType as never, s.asset_automation_type),
          status: name(enums.AssetAutomationStatus as never, s.asset_automation_status)
        })) : []
      } as CampaignSetting;
    }).filter((c) => c.serving !== 'ENDED' && c.serving !== 'SUSPENDED');
  });

  const partnerPerf = await safe('zoekpartners', errors, async () => {
    const rows = await c.query(`
      SELECT campaign.id, segments.ad_network_type, metrics.cost_micros, metrics.conversions, metrics.conversions_value
      FROM campaign
      WHERE segments.date DURING LAST_30_DAYS AND campaign.status = 'ENABLED' AND campaign.advertising_channel_type IN ('SEARCH', 'SHOPPING')`);
    const m = new Map<string, { cost: number; conv: number; value: number }>();
    for (const r of rows) {
      if (name(enums.AdNetworkType as never, r.segments?.ad_network_type) !== 'SEARCH_PARTNERS') continue;
      const id = String(r.campaign?.id);
      const cur = m.get(id) ?? { cost: 0, conv: 0, value: 0 };
      cur.cost += micros(r.metrics?.cost_micros); cur.conv += Number(r.metrics?.conversions) || 0; cur.value += Number(r.metrics?.conversions_value) || 0;
      m.set(id, cur);
    }
    return m;
  });

  const exclusions = await safe('uitsluitingen account', errors, async () => {
    const rows = await c.query(`SELECT customer_negative_criterion.type FROM customer_negative_criterion`);
    const count = (t: string) => rows.filter((r) => name(enums.CriterionType as never, r.customer_negative_criterion?.type) === t).length;
    let lists = 0;
    try {
      const sets = await c.query(`SELECT shared_set.id FROM shared_set WHERE shared_set.type = 'NEGATIVE_PLACEMENTS' AND shared_set.status = 'ENABLED'`);
      lists = sets.length;
    } catch { /* geen lijsten */ }
    return { appCategories: count('MOBILE_APP_CATEGORY'), apps: count('MOBILE_APPLICATION'), placements: count('PLACEMENT') + count('YOUTUBE_CHANNEL'), placementLists: lists };
  });

  const pmaxIds = (campaigns ?? []).filter((x) => x.channel === 'PERFORMANCE_MAX').map((x) => x.id);

  const pmaxBrandExcluded = pmaxIds.length ? await safe('merkuitsluiting PMax', errors, async () => {
    const rows = await c.query(`
      SELECT campaign.id, campaign.status, campaign.advertising_channel_type, campaign_criterion.negative
      FROM campaign_criterion
      WHERE campaign_criterion.type = 'BRAND_LIST' AND campaign.advertising_channel_type = 'PERFORMANCE_MAX' AND campaign.status = 'ENABLED'`);
    return new Set(rows.filter((r) => r.campaign_criterion?.negative).map((r) => String(r.campaign?.id)));
  }) : new Set<string>();

  const pmaxBrandShare = pmaxIds.length && brandTerms.length ? await safe('merkaandeel PMax', errors, async () => {
    const m = new Map<string, { brand: number; total: number }>();
    for (const id of pmaxIds.slice(0, 6)) {
      const rows = await c.query(`
        SELECT campaign_search_term_insight.category_label, metrics.impressions
        FROM campaign_search_term_insight
        WHERE segments.date DURING LAST_30_DAYS AND campaign_search_term_insight.campaign_id = '${id}'`);
      let brand = 0, total = 0;
      for (const r of rows) {
        const label = String(r.campaign_search_term_insight?.category_label ?? '').toLowerCase();
        const imp = Number(r.metrics?.impressions) || 0;
        total += imp;
        if (brandTerms.some((t) => label.includes(t))) brand += imp;
      }
      m.set(id, { brand, total });
    }
    return m;
  }) : null;

  const rotateForever = await safe('advertentierotatie', errors, async () => {
    const rows = await c.query(`
      SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, ad_group.status, ad_group.ad_rotation_mode
      FROM ad_group
      WHERE campaign.advertising_channel_type = 'SEARCH' AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'`);
    const m = new Map<string, string>();
    rows.forEach((r) => { if (name(enums.AdGroupAdRotationMode as never, r.ad_group?.ad_rotation_mode) === 'ROTATE_FOREVER') m.set(String(r.campaign?.id), String(r.campaign?.name ?? '')); });
    return m;
  });

  const assets = await safe('extensies', errors, async () => {
    const camp = await c.query(`
      SELECT campaign.id, campaign.status, campaign_asset.field_type
      FROM campaign_asset
      WHERE campaign_asset.status = 'ENABLED' AND campaign_asset.field_type IN ('SITELINK', 'CALLOUT') AND campaign.status = 'ENABLED'`);
    const acc = await c.query(`
      SELECT customer_asset.field_type FROM customer_asset
      WHERE customer_asset.status = 'ENABLED' AND customer_asset.field_type IN ('SITELINK', 'CALLOUT')`);
    const ft = (v: unknown) => name(enums.AssetFieldType as never, v);
    const perCampaign = new Map<string, { sitelinks: number; callouts: number }>();
    camp.forEach((r) => {
      const id = String(r.campaign?.id);
      const cur = perCampaign.get(id) ?? { sitelinks: 0, callouts: 0 };
      const t = ft(r.campaign_asset?.field_type);
      if (t === 'SITELINK') cur.sitelinks++; if (t === 'CALLOUT') cur.callouts++;
      perCampaign.set(id, cur);
    });
    const account = { sitelinks: acc.filter((r) => ft(r.customer_asset?.field_type) === 'SITELINK').length, callouts: acc.filter((r) => ft(r.customer_asset?.field_type) === 'CALLOUT').length };
    return { perCampaign, account };
  });

  const autoApplied = await safe('automatisch toegepast', errors, async () => {
    const to = new Date(); const from = new Date(Date.now() - 28 * 86400000);
    const rows = await c.query(`
      SELECT change_event.change_date_time, change_event.client_type
      FROM change_event
      WHERE change_event.change_date_time >= '${ymd(from)}' AND change_event.change_date_time <= '${ymd(to)}'
        AND change_event.client_type IN ('GOOGLE_ADS_RECOMMENDATIONS_SUBSCRIPTION')
      LIMIT 1000`);
    return rows.length;
  });

  const hasShopping = (campaigns ?? []).some((x) => x.channel === 'SHOPPING' || x.channel === 'PERFORMANCE_MAX');
  const merchant = hasShopping ? await safe('Merchant Center', errors, async () => {
    const all = await c.query(`SELECT shopping_product.status FROM shopping_product LIMIT 20000`);
    const rows = await c.query(`
      SELECT shopping_product.item_id, shopping_product.title, shopping_product.status, shopping_product.issues
      FROM shopping_product
      WHERE shopping_product.status = 'NOT_ELIGIBLE'
      LIMIT 5000`);
    return {
      total: all.length,
      notEligible: rows.map((r) => {
        const sp = r.shopping_product as Record<string, any>;
        const issues = (sp?.issues ?? []) as Record<string, any>[];
        return {
          id: String(sp?.item_id ?? ''), title: String(sp?.title || sp?.item_id || ''),
          issues: issues.map((iss) => String(iss.description || iss.detail || iss.error_code || iss.type || 'onbekend')),
          issue: String((issues[0] ?? {}).description || (issues[0] ?? {}).error_code || 'onbekend')
        };
      })
    };
  }) : null;

  return { campaigns, partnerPerf, exclusions, pmaxBrandExcluded, pmaxBrandShare, rotateForever, assets, autoApplied, merchant, errors };
}
