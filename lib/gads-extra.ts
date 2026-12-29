// Extra data voor de automatiseringen van fase 7. Elke query apart beveiligd.
import { enums } from 'google-ads-api';
import { customer } from './gads';

const nm = (e: Record<string | number, string | number>, v: unknown) => (typeof v === 'number' ? String(e[v] ?? v) : String(v ?? ''));
const micros = (v: unknown) => (Number(v) || 0) / 1e6;
const day = (offset: number) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);

export type KeywordRow = { rn: string; text: string; match: string; campaignId: string; campaignName: string; adGroupName: string; adGroupRn: string; qs: number | null; clicks: number; impressions: number; cost: number; conv: number; value: number };
export type ActiveKeyword = { campaignId: string; campaignName: string; adGroupRn: string; text: string; match: string };
export type ConvTerm = { term: string; campaignId: string; campaignName: string; adGroupRn: string; adGroupName: string; impressions: number; clicks: number; cost: number; conv: number; value: number; status: string };
export type ProductRow = { id: string; title: string; clicks: number; cost: number; conv: number; value: number; marginRaw?: string };
export type NegCampaign = { rn: string; campaignId: string; campaignRn: string; text: string; match: string };
export type NegShared = { rn: string; setRn: string; setName: string; text: string; match: string };
export type ListLink = { setRn: string; setName: string; campaignId: string };

export type ExtraData = {
  keywords60: KeywordRow[] | null;          // zoekwoorden met prestaties, 60 dagen
  activeKeywords: ActiveKeyword[] | null;   // alle actieve zoekwoorden, voor conflicten
  convTerms: ConvTerm[] | null;             // converterende zoektermen in zoekcampagnes, 60 dagen
  products: ProductRow[] | null;            // productprestaties, 30 dagen
  negCampaign: NegCampaign[] | null;
  negShared: NegShared[] | null;
  links: ListLink[] | null;
  sets: { rn: string; name: string }[] | null;
  errors: string[];
};

async function safe<T>(label: string, errors: string[], fn: () => Promise<T>): Promise<T | null> {
  try { return await fn(); } catch (e) {
    const anyE = e as { errors?: { message?: string }[]; message?: string };
    errors.push(`${label}: ${anyE?.errors?.[0]?.message || anyE?.message || String(e)}`);
    return null;
  }
}

export async function getExtra(cid: string, hasShopping: boolean, opts: { marginLabel?: number | null } = {}): Promise<ExtraData> {
  const ml = opts.marginLabel != null && opts.marginLabel >= 0 && opts.marginLabel <= 4 ? opts.marginLabel : null;
  const c: any = await customer(cid);
  const errors: string[] = [];
  const from60 = day(60), to = day(1);

  const [keywords60, activeKeywords, convTerms, products, negCampaign, negShared, links, sets] = await Promise.all([
    safe('zoekwoorden', errors, async () => {
      const rows = await c.query(`
        SELECT campaign.id, campaign.name, ad_group.name, ad_group.resource_name, ad_group_criterion.resource_name,
          ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.quality_info.quality_score,
          metrics.clicks, metrics.impressions, metrics.cost_micros, metrics.conversions, metrics.conversions_value
        FROM keyword_view
        WHERE segments.date BETWEEN '${from60}' AND '${to}'
          AND ad_group_criterion.status = 'ENABLED' AND ad_group.status = 'ENABLED' AND campaign.status = 'ENABLED'`);
      return rows.map((r: any) => ({
        rn: String(r.ad_group_criterion.resource_name), text: String(r.ad_group_criterion.keyword?.text ?? '').toLowerCase(),
        match: nm(enums.KeywordMatchType as never, r.ad_group_criterion.keyword?.match_type),
        campaignId: String(r.campaign.id), campaignName: String(r.campaign.name), adGroupName: String(r.ad_group.name), adGroupRn: String(r.ad_group.resource_name),
        qs: r.ad_group_criterion.quality_info?.quality_score ? Number(r.ad_group_criterion.quality_info.quality_score) : null,
        clicks: Number(r.metrics.clicks) || 0, impressions: Number(r.metrics.impressions) || 0, cost: micros(r.metrics.cost_micros),
        conv: Number(r.metrics.conversions) || 0, value: Number(r.metrics.conversions_value) || 0
      })) as KeywordRow[];
    }),
    safe('actieve zoekwoorden', errors, async () => {
      const rows = await c.query(`
        SELECT campaign.id, campaign.name, ad_group.resource_name, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type
        FROM ad_group_criterion
        WHERE ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = FALSE AND ad_group_criterion.status = 'ENABLED'
          AND ad_group.status = 'ENABLED' AND campaign.status = 'ENABLED'
        LIMIT 20000`);
      return rows.map((r: any) => ({
        campaignId: String(r.campaign.id), campaignName: String(r.campaign.name), adGroupRn: String(r.ad_group.resource_name),
        text: String(r.ad_group_criterion.keyword?.text ?? '').toLowerCase(), match: nm(enums.KeywordMatchType as never, r.ad_group_criterion.keyword?.match_type)
      })) as ActiveKeyword[];
    }),
    safe('converterende zoektermen', errors, async () => {
      const rows = await c.query(`
        SELECT campaign.id, campaign.name, ad_group.name, ad_group.resource_name, search_term_view.search_term, search_term_view.status,
          metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value
        FROM search_term_view
        WHERE segments.date BETWEEN '${from60}' AND '${to}' AND metrics.conversions > 0
          AND campaign.advertising_channel_type = 'SEARCH' AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'`);
      const map = new Map<string, ConvTerm>();
      for (const r of rows) {
        const term = String(r.search_term_view?.search_term ?? '').toLowerCase().trim();
        const key = `${r.ad_group.resource_name}|${term}`;
        const cur = map.get(key) ?? { term, campaignId: String(r.campaign.id), campaignName: String(r.campaign.name), adGroupRn: String(r.ad_group.resource_name), adGroupName: String(r.ad_group.name), impressions: 0, clicks: 0, cost: 0, conv: 0, value: 0, status: nm(enums.SearchTermTargetingStatus as never, r.search_term_view?.status) };
        cur.impressions += Number(r.metrics.impressions) || 0; cur.clicks += Number(r.metrics.clicks) || 0; cur.cost += micros(r.metrics.cost_micros);
        cur.conv += Number(r.metrics.conversions) || 0; cur.value += Number(r.metrics.conversions_value) || 0;
        map.set(key, cur);
      }
      return [...map.values()];
    }),
    hasShopping ? safe('producten', errors, async () => {
      const rows = await c.query(`
        SELECT segments.product_item_id, segments.product_title, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value${ml != null ? `, segments.product_custom_attribute${ml}` : ''}
        FROM shopping_performance_view
        WHERE segments.date DURING LAST_30_DAYS AND metrics.cost_micros > 0`);
      const map = new Map<string, ProductRow>();
      for (const r of rows) {
        const id = String(r.segments?.product_item_id ?? '');
        const cur = map.get(id) ?? { id, title: String(r.segments?.product_title || id), clicks: 0, cost: 0, conv: 0, value: 0, marginRaw: ml != null ? String((r.segments as any)?.[`product_custom_attribute${ml}`] ?? '') || undefined : undefined };
        cur.clicks += Number(r.metrics.clicks) || 0; cur.cost += micros(r.metrics.cost_micros); cur.conv += Number(r.metrics.conversions) || 0; cur.value += Number(r.metrics.conversions_value) || 0;
        map.set(id, cur);
      }
      return [...map.values()];
    }) : Promise.resolve(null),
    safe('campagne uitsluitingen', errors, async () => {
      const rows = await c.query(`
        SELECT campaign.id, campaign.resource_name, campaign.status, campaign_criterion.resource_name, campaign_criterion.keyword.text, campaign_criterion.keyword.match_type
        FROM campaign_criterion
        WHERE campaign_criterion.negative = TRUE AND campaign_criterion.type = 'KEYWORD' AND campaign.status = 'ENABLED'`);
      return rows.map((r: any) => ({
        rn: String(r.campaign_criterion.resource_name), campaignId: String(r.campaign.id), campaignRn: String(r.campaign.resource_name),
        text: String(r.campaign_criterion.keyword?.text ?? '').toLowerCase(), match: nm(enums.KeywordMatchType as never, r.campaign_criterion.keyword?.match_type)
      })) as NegCampaign[];
    }),
    safe('uitsluitingslijsten', errors, async () => {
      const rows = await c.query(`
        SELECT shared_set.resource_name, shared_set.name, shared_criterion.resource_name, shared_criterion.keyword.text, shared_criterion.keyword.match_type
        FROM shared_criterion
        WHERE shared_set.type = 'NEGATIVE_KEYWORDS' AND shared_set.status = 'ENABLED' AND shared_criterion.type = 'KEYWORD'
        LIMIT 20000`);
      return rows.map((r: any) => ({
        rn: String(r.shared_criterion.resource_name), setRn: String(r.shared_set.resource_name), setName: String(r.shared_set.name),
        text: String(r.shared_criterion.keyword?.text ?? '').toLowerCase(), match: nm(enums.KeywordMatchType as never, r.shared_criterion.keyword?.match_type)
      })) as NegShared[];
    }),
    safe('gekoppelde lijsten', errors, async () => {
      const rows = await c.query(`
        SELECT campaign.id, campaign.status, shared_set.resource_name, shared_set.name
        FROM campaign_shared_set
        WHERE campaign_shared_set.status = 'ENABLED' AND shared_set.type = 'NEGATIVE_KEYWORDS' AND campaign.status = 'ENABLED'`);
      return rows.map((r: any) => ({ setRn: String(r.shared_set.resource_name), setName: String(r.shared_set.name), campaignId: String(r.campaign.id) })) as ListLink[];
    }),
    safe('lijsten', errors, async () => {
      const rows = await c.query(`SELECT shared_set.resource_name, shared_set.name FROM shared_set WHERE shared_set.type = 'NEGATIVE_KEYWORDS' AND shared_set.status = 'ENABLED'`);
      return rows.map((r: any) => ({ rn: String(r.shared_set.resource_name), name: String(r.shared_set.name) }));
    })
  ]);
  return { keywords60, activeKeywords, convTerms, products, negCampaign, negShared, links, sets, errors };
}
