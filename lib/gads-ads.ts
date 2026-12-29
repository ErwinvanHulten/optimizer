// Advertentiegroepen met hun RSA's en zoekwoorden, voor de tab Teksten en de check op zwakke advertenties.
import { enums } from 'google-ads-api';
import { customer } from './gads';

const nm = (e: Record<string | number, string | number>, v: unknown) => (typeof v === 'number' ? String(e[v] ?? v) : String(v ?? ''));

export type AdGroupInfo = {
  rn: string; id: string; name: string; campaignId: string; campaignName: string;
  ads: { rn: string; strength: string; headlines: number; descriptions: number; finalUrl: string; status: string }[];
  keywords: string[]; cost30: number; clicks30: number;
};

export async function getAdGroups(cid: string): Promise<AdGroupInfo[]> {
  const c: any = await customer(cid);
  const [groups, ads, kws] = await Promise.all([
    c.query(`
      SELECT ad_group.resource_name, ad_group.id, ad_group.name, campaign.id, campaign.name, metrics.cost_micros, metrics.clicks
      FROM ad_group
      WHERE campaign.advertising_channel_type = 'SEARCH' AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'
        AND segments.date DURING LAST_30_DAYS`).catch(() => [] as any[]),
    c.query(`
      SELECT ad_group.resource_name, ad_group_ad.resource_name, ad_group_ad.status, ad_group_ad.ad_strength,
        ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions
      FROM ad_group_ad
      WHERE ad_group_ad.ad.type = 'RESPONSIVE_SEARCH_AD' AND ad_group_ad.status = 'ENABLED'
        AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'`),
    c.query(`
      SELECT ad_group.resource_name, ad_group_criterion.keyword.text
      FROM ad_group_criterion
      WHERE ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = FALSE AND ad_group_criterion.status = 'ENABLED'
        AND campaign.advertising_channel_type = 'SEARCH' AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'
      LIMIT 10000`)
  ]);
  // Groepen zonder kosten komen niet uit de eerste query: aanvullen vanuit advertenties en zoekwoorden
  const map = new Map<string, AdGroupInfo>();
  const ensure = (rn: string, extra?: Partial<AdGroupInfo>) => {
    if (!map.has(rn)) map.set(rn, { rn, id: rn.split('/').pop() ?? rn, name: '', campaignId: '', campaignName: '', ads: [], keywords: [], cost30: 0, clicks30: 0 });
    const g = map.get(rn)!; Object.assign(g, Object.fromEntries(Object.entries(extra ?? {}).filter(([, v]) => v !== undefined && v !== '')));
    return g;
  };
  for (const r of groups) {
    const g = ensure(String(r.ad_group.resource_name), { id: String(r.ad_group.id), name: String(r.ad_group.name), campaignId: String(r.campaign.id), campaignName: String(r.campaign.name) });
    g.cost30 += (Number(r.metrics?.cost_micros) || 0) / 1e6; g.clicks30 += Number(r.metrics?.clicks) || 0;
  }
  for (const r of ads) {
    const g = ensure(String(r.ad_group.resource_name));
    g.ads.push({
      rn: String(r.ad_group_ad.resource_name), status: nm(enums.AdGroupAdStatus as never, r.ad_group_ad.status),
      strength: nm(enums.AdStrength as never, r.ad_group_ad.ad_strength),
      headlines: (r.ad_group_ad.ad?.responsive_search_ad?.headlines ?? []).length, descriptions: (r.ad_group_ad.ad?.responsive_search_ad?.descriptions ?? []).length,
      finalUrl: String((r.ad_group_ad.ad?.final_urls ?? [])[0] ?? '')
    });
  }
  for (const r of kws) ensure(String(r.ad_group.resource_name)).keywords.push(String(r.ad_group_criterion.keyword?.text ?? '').toLowerCase());
  // Namen aanvullen voor groepen zonder kosten
  const missing = [...map.values()].filter((g) => !g.name).map((g) => g.id);
  if (missing.length) {
    const rows = await c.query(`SELECT ad_group.resource_name, ad_group.name, campaign.id, campaign.name FROM ad_group WHERE ad_group.id IN (${missing.slice(0, 500).join(',')})`).catch(() => []);
    for (const r of rows) ensure(String(r.ad_group.resource_name), { name: String(r.ad_group.name), campaignId: String(r.campaign.id), campaignName: String(r.campaign.name) });
  }
  return [...map.values()].filter((g) => g.name).sort((a, b) => b.cost30 - a.cost30);
}

export const weak = (g: AdGroupInfo) => !g.ads.length || g.ads.every((a) => a.strength === 'POOR' || a.strength === 'AVERAGE');
