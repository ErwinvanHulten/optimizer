import { shownLen } from './adtext';
// Schrijflaag: voert een kaart door in Google Ads. Altijd eerst een proefrun (validate_only),
// daarna pas echt. Elke actie geeft een "undo" terug waarmee de wijziging teruggedraaid kan worden.
import { enums } from 'google-ads-api';
import { planPacing, type PaceCampaign } from './pacing';
import { customer } from './gads';
import type { ActionKey } from './methodiek';

type Card = { id: string; detector: string; fingerprint: string; campaign_id: string | null; change: any };
export type ExecResult = { description: string; undo: Undo | null; details?: Record<string, unknown> };
export type Undo =
  | { kind: 'campaign_update'; items: Record<string, unknown>[] }
  | { kind: 'adgroup_update'; items: Record<string, unknown>[] }
  | { kind: 'budget_update'; items: Record<string, unknown>[] }
  | { kind: 'conversion_update'; items: Record<string, unknown>[] }
  | { kind: 'remove'; customerNegatives?: string[]; sharedCriteria?: string[]; campaignSharedSets?: string[]; adGroupCriteria?: string[]; customerAssets?: string[] }
  | { kind: 'criterion_update'; items: Record<string, unknown>[] }
  | { kind: 'rsa_replace'; remove: string[]; enable: string[] }
  | { kind: 'campaign_remove'; campaigns: string[]; budgets: string[] }
  | { kind: 'recreate'; campaignNegatives: { campaign: string; text: string; match: string }[]; sharedCriteria: { set: string; text: string; match: string }[] };

const name = (e: Record<string | number, string | number>, v: unknown) => (typeof v === 'number' ? String(e[v] ?? v) : String(v ?? ''));
const rnCampaign = (cid: string, id: string) => `customers/${cid}/campaigns/${id}`;
const opts = (dry: boolean) => ({ validate_only: dry });
const okNames = (res: any) => ((res?.results ?? []) as { resource_name?: string }[]).map((r) => r.resource_name).filter(Boolean) as string[];

async function enabledCampaigns(c: any, channels: string[]) {
  const rows = await c.query(`
    SELECT campaign.id, campaign.name, campaign.advertising_channel_type, campaign.bidding_strategy_system_status
    FROM campaign WHERE campaign.status = 'ENABLED'`);
  return rows.map((r: any) => ({
    id: String(r.campaign.id), name: String(r.campaign.name),
    channel: name(enums.AdvertisingChannelType as never, r.campaign.advertising_channel_type),
    status: name(enums.BiddingStrategySystemStatus as never, r.campaign.bidding_strategy_system_status)
  })).filter((x: any) => channels.includes(x.channel));
}

// Gedeelde uitsluitingslijst vinden of aanmaken, woorden toevoegen en koppelen aan campagnes
async function negativeList(c: any, cid: string, dry: boolean, listName: string, terms: string[], match: 'PHRASE' | 'BROAD' | 'EXACT', campaignIds: string[]) {
  const sets = await c.query(`SELECT shared_set.resource_name, shared_set.name FROM shared_set WHERE shared_set.type = 'NEGATIVE_KEYWORDS' AND shared_set.status = 'ENABLED'`);
  let setRn: string | null = sets.find((s: any) => s.shared_set.name === listName)?.shared_set.resource_name ?? null;
  if (!setRn) {
    if (dry) {
      await c.sharedSets.create([{ name: listName, type: enums.SharedSetType.NEGATIVE_KEYWORDS }], opts(true));
      return { added: terms, attached: campaignIds, created: true, criteria: [] as string[], links: [] as string[], critMap: {} as Record<string, string>, setRn: '', listName };
    }
    const res = await c.sharedSets.create([{ name: listName, type: enums.SharedSetType.NEGATIVE_KEYWORDS }]);
    setRn = okNames(res)[0];
  }
  const existing = await c.query(`SELECT shared_criterion.keyword.text FROM shared_criterion WHERE shared_set.resource_name = '${setRn}'`);
  const have = new Set(existing.map((r: any) => String(r.shared_criterion?.keyword?.text ?? '').toLowerCase()));
  const toAdd = [...new Set(terms.map((t) => t.toLowerCase()))].filter((t) => !have.has(t));
  let criteria: string[] = [];
  const critMap: Record<string, string> = {};
  if (toAdd.length) {
    const res = await c.sharedCriteria.create(toAdd.map((t) => ({ shared_set: setRn, keyword: { text: t, match_type: enums.KeywordMatchType[match] } })), opts(dry));
    criteria = okNames(res);
    toAdd.forEach((t, i) => { if (criteria[i]) critMap[t] = criteria[i]; });
  }
  const linked = await c.query(`SELECT campaign.id FROM campaign_shared_set WHERE shared_set.resource_name = '${setRn}' AND campaign_shared_set.status = 'ENABLED'`);
  const linkedIds = new Set(linked.map((r: any) => String(r.campaign.id)));
  const toLink = campaignIds.filter((id) => !linkedIds.has(id));
  let links: string[] = [];
  if (toLink.length) {
    const res = await c.campaignSharedSets.create(toLink.map((id) => ({ campaign: rnCampaign(cid, id), shared_set: setRn })), { validate_only: dry, partial_failure: true });
    links = okNames(res);
  }
  return { added: toAdd, attached: toLink, created: false, criteria, links, critMap, setRn, listName };
}

export async function execute(key: ActionKey, cid: string, card: Card, dry: boolean, brandTerms: string[] = []): Promise<ExecResult> {
  const c: any = await customer(cid);

  switch (key) {
    case 'apps': {
      const all = await c.query(`SELECT mobile_app_category_constant.resource_name FROM mobile_app_category_constant`);
      const ex = await c.query(`SELECT customer_negative_criterion.mobile_app_category.mobile_app_category_constant FROM customer_negative_criterion WHERE customer_negative_criterion.type = 'MOBILE_APP_CATEGORY'`);
      const have = new Set(ex.map((r: any) => String(r.customer_negative_criterion?.mobile_app_category?.mobile_app_category_constant)));
      const todo = all.map((r: any) => String(r.mobile_app_category_constant.resource_name)).filter((rn: string) => !have.has(rn));
      if (!todo.length) return { description: 'Alle app categorieën waren al uitgesloten', undo: null };
      const res = await c.customerNegativeCriteria.create(todo.map((rn: string) => ({ mobile_app_category: { mobile_app_category_constant: rn } })), opts(dry));
      return { description: `${todo.length} app categorieën uitgesloten op accountniveau`, undo: { kind: 'remove', customerNegatives: okNames(res) } };
    }

    case 'display_off':
    case 'partners_off': {
      const field = key === 'display_off' ? 'target_content_network' : 'target_partner_search_network';
      const ids: string[] = key === 'display_off' ? (card.change?.campaigns ?? []) : [card.change?.campaign_id ?? card.campaign_id].filter(Boolean);
      if (!ids.length) throw new Error('Geen campagnes in de kaart');
      await c.campaigns.update(ids.map((id) => ({ resource_name: rnCampaign(cid, id), network_settings: { [field]: false } })), opts(dry));
      return {
        description: `${key === 'display_off' ? 'Display Netwerk' : 'Zoekpartners'} uit op ${ids.length} ${ids.length === 1 ? 'campagne' : 'campagnes'}`,
        undo: { kind: 'campaign_update', items: ids.map((id) => ({ resource_name: rnCampaign(cid, id), network_settings: { [field]: true } })) }
      };
    }

    case 'geo': {
      const ids: string[] = card.change?.campaigns ?? [];
      await c.campaigns.update(ids.map((id) => ({ resource_name: rnCampaign(cid, id), geo_target_type_setting: { positive_geo_target_type: enums.PositiveGeoTargetType.PRESENCE } })), opts(dry));
      return {
        description: `Locatieoptie op Aanwezigheid gezet voor ${ids.length} ${ids.length === 1 ? 'campagne' : 'campagnes'}`,
        undo: { kind: 'campaign_update', items: ids.map((id) => ({ resource_name: rnCampaign(cid, id), geo_target_type_setting: { positive_geo_target_type: enums.PositiveGeoTargetType.PRESENCE_OR_INTEREST } })) }
      };
    }

    case 'pmax_automation': {
      const ids: string[] = card.change?.campaigns ?? [];
      const unwanted = ['TEXT_ASSET_AUTOMATION', 'FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION', 'GENERATE_IMAGE_ENHANCEMENT', 'GENERATE_IMAGE_EXTRACTION', 'GENERATE_ENHANCED_YOUTUBE_VIDEOS'];
      const rows = await c.query(`SELECT campaign.id, campaign.asset_automation_settings FROM campaign WHERE campaign.id IN (${ids.map(Number).join(',')})`);
      const updates: Record<string, unknown>[] = []; const undos: Record<string, unknown>[] = [];
      for (const r of rows) {
        const current = (r.campaign.asset_automation_settings ?? []) as { asset_automation_type: number; asset_automation_status: number }[];
        const next = current.map((s) => unwanted.includes(name(enums.AssetAutomationType as never, s.asset_automation_type))
          ? { asset_automation_type: s.asset_automation_type, asset_automation_status: enums.AssetAutomationStatus.OPTED_OUT } : s);
        updates.push({ resource_name: rnCampaign(cid, String(r.campaign.id)), asset_automation_settings: next });
        undos.push({ resource_name: rnCampaign(cid, String(r.campaign.id)), asset_automation_settings: current });
      }
      await c.campaigns.update(updates, opts(dry));
      return { description: `Asset automatisering uitgezet op ${updates.length} PMax ${updates.length === 1 ? 'campagne' : 'campagnes'}`, undo: { kind: 'campaign_update', items: undos } };
    }

    case 'rotation': {
      const rows = await c.query(`
        SELECT ad_group.resource_name, ad_group.ad_rotation_mode FROM ad_group
        WHERE campaign.advertising_channel_type = 'SEARCH' AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'`);
      const rns = rows.filter((r: any) => name(enums.AdGroupAdRotationMode as never, r.ad_group.ad_rotation_mode) === 'ROTATE_FOREVER').map((r: any) => String(r.ad_group.resource_name));
      if (!rns.length) return { description: 'Rotatie stond al overal op Optimaliseren', undo: null };
      await c.adGroups.update(rns.map((rn: string) => ({ resource_name: rn, ad_rotation_mode: enums.AdGroupAdRotationMode.OPTIMIZE })), opts(dry));
      return { description: `Advertentierotatie op Optimaliseren in ${rns.length} advertentiegroepen`, undo: { kind: 'adgroup_update', items: rns.map((rn: string) => ({ resource_name: rn, ad_rotation_mode: enums.AdGroupAdRotationMode.ROTATE_FOREVER })) } };
    }

    case 'ngram': {
      const grams: string[] = (card.change?.ngrams ?? []).map((g: any) => String(g.ngram));
      if (!grams.length) throw new Error('Geen woordcombinaties in de kaart');
      const camps = await enabledCampaigns(c, ['SEARCH', 'SHOPPING', 'PERFORMANCE_MAX']);
      const r = await negativeList(c, cid, dry, 'Niet converterend (N-gram)', grams, 'PHRASE', camps.map((x: any) => x.id));
      return {
        description: `${r.added.length} woordcombinaties toegevoegd aan "Niet converterend (N-gram)"${r.attached.length ? `, lijst gekoppeld aan ${r.links.length || r.attached.length} campagnes` : ''}`,
        undo: { kind: 'remove', sharedCriteria: r.criteria, campaignSharedSets: r.links },
        details: { added: r.added, list: r.listName, criteria: r.critMap, costs: Object.fromEntries((card.change?.ngrams ?? []).map((g: any) => [String(g.ngram).toLowerCase(), Number(g.cost) || 0])) }
      };
    }

    case 'brand_negatives': {
      if (!brandTerms.length) throw new Error('Geen merktermen ingesteld bij de doelstelling');
      const kw = await c.query(`
        SELECT campaign.id, ad_group_criterion.keyword.text FROM ad_group_criterion
        WHERE ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = FALSE AND ad_group_criterion.status = 'ENABLED'
          AND campaign.status = 'ENABLED' AND campaign.advertising_channel_type = 'SEARCH'`);
      const brandCampaigns = new Set(kw.filter((r: any) => brandTerms.some((t) => String(r.ad_group_criterion.keyword.text).toLowerCase().includes(t))).map((r: any) => String(r.campaign.id)));
      const camps = (await enabledCampaigns(c, ['SEARCH'])).filter((x: any) => !brandCampaigns.has(x.id));
      if (!camps.length) return { description: 'Geen niet merk zoekcampagnes gevonden', undo: null };
      const r = await negativeList(c, cid, dry, 'Merk uitsluitingen', brandTerms, 'BROAD', camps.map((x: any) => x.id));
      return { description: `Merk uitsluitingen (${brandTerms.join(', ')}) gekoppeld aan ${r.links.length || r.attached.length} niet merk campagnes`, undo: { kind: 'remove', sharedCriteria: r.criteria, campaignSharedSets: r.links }, details: { added: r.added, list: r.listName, criteria: r.critMap } };
    }

    case 'term_exclude':
    case 'irrelevant': {
      const words: string[] = (card.change?.words ?? []).map((w: string) => w.toLowerCase().trim()).filter(Boolean);
      const exactTerms: string[] = (card.change?.exact ?? []).map((w: string) => w.toLowerCase().trim()).filter(Boolean);
      if (!words.length && !exactTerms.length) throw new Error('Geen woorden gekozen');
      const camps = await enabledCampaigns(c, ['SEARCH', 'SHOPPING', 'PERFORMANCE_MAX']);
      const ids = camps.map((x: any) => x.id);
      const single = words.filter((w) => !w.includes(' ')), multi = words.filter((w) => w.includes(' '));
      const r1 = single.length ? await negativeList(c, cid, dry, 'Irrelevant', single, 'BROAD', ids) : null;
      const r2 = multi.length ? await negativeList(c, cid, dry, 'Irrelevant', multi, 'PHRASE', ids) : null;
      const r3 = exactTerms.length ? await negativeList(c, cid, dry, 'Irrelevant', exactTerms, 'EXACT', ids) : null;
      const added = [...(r1?.added ?? []), ...(r2?.added ?? []), ...(r3?.added ?? [])];
      const links = [...(r1?.links ?? []), ...(r2?.links ?? []), ...(r3?.links ?? [])];
      return {
        description: `${added.length} irrelevante woorden toegevoegd aan de lijst "Irrelevant"${links.length ? `, lijst gekoppeld aan ${links.length} campagnes` : ''}`,
        undo: { kind: 'remove', sharedCriteria: [...(r1?.criteria ?? []), ...(r2?.criteria ?? []), ...(r3?.criteria ?? [])], campaignSharedSets: links },
        details: { added, list: 'Irrelevant', criteria: { ...(r1?.critMap ?? {}), ...(r2?.critMap ?? {}), ...(r3?.critMap ?? {}) }, costs: card.change?.costs ?? {} }
      };
    }

    case 'link_lists': {
      const links: { setRn: string; list: string; campaignIds: string[] }[] = card.change?.links ?? [];
      const ops = links.flatMap((l) => l.campaignIds.map((id) => ({ campaign: rnCampaign(cid, id), shared_set: l.setRn })));
      if (!ops.length) return { description: 'Alle lijsten waren al gekoppeld', undo: null };
      const res = await c.campaignSharedSets.create(ops, { validate_only: dry, partial_failure: true });
      const made = okNames(res);
      return { description: `${made.length || ops.length} lijstkoppelingen toegevoegd (${links.map((l) => `"${l.list}" aan ${l.campaignIds.length}`).join(', ')})`, undo: { kind: 'remove', campaignSharedSets: made } };
    }

    case 'pacing': {
      // Dagbudgetten richting het maandbudget, met verstand van winst (zie lib/pacing.ts). Dode zone 10%, maximaal 15% per campagne per keer.
      const budget = Number(card.change?.budget) || 0;
      if (!budget) throw new Error('Geen maandbudget ingesteld bij de doelstelling');
      const be = Number(card.change?.be) > 0 ? Number(card.change.be) : null;
      const skip = new Set<string>((card.change?.skip ?? []).map(String));
      const today = new Date();
      const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
      const daysLeft = daysInMonth - today.getDate() + 1;
      const mtdRows = await c.query(`SELECT metrics.cost_micros FROM customer WHERE segments.date DURING THIS_MONTH`);
      const mtd = mtdRows.reduce((t: number, r: any) => t + (Number(r.metrics?.cost_micros) || 0) / 1e6, 0);
      const needed = Math.max(0, (budget - mtd) / daysLeft);
      const rows = await c.query(`
        SELECT campaign.id, campaign.name, campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared
        FROM campaign WHERE campaign.status = 'ENABLED'`);
      const met = await c.query(`
        SELECT campaign.id, metrics.cost_micros, metrics.conversions_value, metrics.conversions, metrics.search_budget_lost_impression_share
        FROM campaign WHERE campaign.status = 'ENABLED' AND segments.date DURING LAST_30_DAYS`);
      const m = new Map<string, any>(met.map((r: any) => [String(r.campaign.id), r.metrics]));
      const seen = new Set<string>();
      const list: (PaceCampaign & { rn: string })[] = [];
      for (const r of rows) {
        const rn = String(r.campaign_budget.resource_name);
        if (seen.has(rn)) continue; seen.add(rn);
        const x = m.get(String(r.campaign.id)) ?? {};
        list.push({
          id: String(r.campaign.id), name: String(r.campaign.name), rn, budget: Number(r.campaign_budget.amount_micros) / 1e6,
          cost30: Number(x.cost_micros ?? 0) / 1e6, value30: Number(x.conversions_value ?? 0), conv30: Number(x.conversions ?? 0),
          lostIs: Number(x.search_budget_lost_impression_share ?? 0), shared: !!r.campaign_budget.explicitly_shared, skip: skip.has(String(r.campaign.id))
        });
      }
      const plan = planPacing(list, needed, be);
      if (plan.direction === 'goed') return { description: `Pacing binnen marge: ${plan.needed} euro per dag nodig, ${plan.current} ingesteld`, undo: null };
      if (!plan.changes.length) throw new Error(plan.note || 'Geen campagne om aan te passen: alle campagnes leren, zijn recent aangepast of hebben een gedeeld budget');
      const byId = new Map(list.map((b) => [b.id, b]));
      await c.campaignBudgets.update(plan.changes.map((ch) => ({ resource_name: byId.get(ch.id)!.rn, amount_micros: Math.round(ch.to * 1e6) })), opts(dry));
      return {
        description: `Dagbudgetten ${plan.direction === 'omhoog' ? 'verhoogd' : 'verlaagd'} op ${plan.changes.length} ${plan.changes.length === 1 ? 'campagne' : 'campagnes'} (${Math.round(mtd)} van ${Math.round(budget)} euro besteed, nog ${daysLeft} dagen)${plan.note ? `. ${plan.note}` : ''}`,
        undo: { kind: 'budget_update', items: plan.changes.map((ch) => ({ resource_name: byId.get(ch.id)!.rn, amount_micros: Math.round(ch.from * 1e6) })) },
        details: { ids: plan.changes.map((ch) => ch.id), changes: plan.changes, needed: plan.needed, current: plan.current }
      };
    }

    case 'add_keywords': {
      const terms: { term: string; adGroupRn: string }[] = card.change?.terms ?? [];
      if (!terms.length) throw new Error('Geen zoektermen gekozen');
      const res = await c.adGroupCriteria.create(terms.map((t) => ({ ad_group: t.adGroupRn, status: enums.AdGroupCriterionStatus.ENABLED, keyword: { text: t.term, match_type: enums.KeywordMatchType.EXACT } })), { validate_only: dry, partial_failure: true });
      const made = okNames(res);
      return { description: `${made.length || terms.length} converterende zoektermen toegevoegd als exact zoekwoord`, undo: { kind: 'remove', adGroupCriteria: made }, details: { added: terms.map((t) => t.term) } };
    }

    case 'pause_keywords': {
      const kws: { rn: string; text: string }[] = card.change?.keywords ?? [];
      if (!kws.length) throw new Error('Geen zoekwoorden gekozen');
      await c.adGroupCriteria.update(kws.map((k) => ({ resource_name: k.rn, status: enums.AdGroupCriterionStatus.PAUSED })), opts(dry));
      return { description: `${kws.length} zoekwoorden zonder conversie gepauzeerd`, undo: { kind: 'criterion_update', items: kws.map((k) => ({ resource_name: k.rn, status: enums.AdGroupCriterionStatus.ENABLED })) }, details: { paused: kws.map((k) => k.text) } };
    }

    case 'create_rsa': {
      // Eén advertentie per groep: de nieuwe komt erbij, de huidige actieve RSA's gaan op pauze
      const d = card.change ?? {};
      const h = (d.headlines ?? []).map((x: any) => String(x.text ?? x).trim()).filter(Boolean);
      const desc = (d.descriptions ?? []).map((x: any) => String(x.text ?? x).trim()).filter(Boolean);
      if (h.length < 3 || desc.length < 2) throw new Error('Minimaal 3 koppen en 2 beschrijvingen nodig');
      if (h.some((t: string) => t.length > 30) || desc.some((t: string) => t.length > 90)) throw new Error('Een kop of beschrijving is te lang');
      const res = await c.adGroupAds.create([{
        ad_group: d.adGroupRn, status: enums.AdGroupAdStatus.ENABLED,
        ad: { final_urls: [d.finalUrl], responsive_search_ad: { headlines: h.map((text: string) => ({ text })), descriptions: desc.map((text: string) => ({ text })), path1: d.path1 || undefined, path2: d.path2 || undefined } }
      }], opts(dry));
      const made = okNames(res);
      const old: string[] = d.replace === false ? [] : (d.pauseAds ?? []);
      if (old.length && !dry) await c.adGroupAds.update(old.map((rn: string) => ({ resource_name: rn, status: enums.AdGroupAdStatus.PAUSED })));
      return { description: `Nieuwe advertentie geplaatst in ${d.adGroupName ?? 'advertentiegroep'} (${h.length} koppen, ${desc.length} beschrijvingen)${old.length ? `, ${old.length} oude op pauze` : ''}`, undo: { kind: 'rsa_replace', remove: made, enable: old } };
    }

    case 'create_sitelinks':
    case 'create_callouts': {
      const items: any[] = card.change?.items ?? [];
      if (!items.length) throw new Error('Geen extensies gekozen');
      const isLink = key === 'create_sitelinks';
      const assets = isLink
        ? items.map((s) => ({ final_urls: [s.url], sitelink_asset: { link_text: s.text, description1: s.d1 || undefined, description2: s.d2 || undefined } }))
        : items.map((s) => ({ callout_asset: { callout_text: s.text } }));
      if (dry) { await c.assets.create(assets, opts(true)); return { description: 'Proefrun', undo: null }; }
      const made = okNames(await c.assets.create(assets));
      const linkRes = await c.customerAssets.create(made.map((asset: string) => ({ asset, field_type: isLink ? enums.AssetFieldType.SITELINK : enums.AssetFieldType.CALLOUT })), { partial_failure: true });
      return { description: `${made.length} ${isLink ? 'sitelinks' : 'callouts'} toegevoegd op accountniveau`, undo: { kind: 'remove', customerAssets: okNames(linkRes) } as any };
    }

    case 'create_campaign': {
      // Nieuwe zoekcampagne volgens gepauzeerd, alleen Google zoeken, locatie op aanwezigheid, zonder target starten,
      // woordgroep en exact zolang er geen data is, uitsluitingslijsten gekoppeld. Gaat er iets mis, dan wordt alles weer verwijderd.
      const p = card.change ?? {};
      const groups: { name: string; finalUrl: string; keywords: string[]; rsa?: any }[] = p.adGroups ?? [];
      if (!groups.length) throw new Error('Geen advertentiegroepen in het plan');
      if (dry) return { description: 'Proefrun overgeslagen voor nieuwe campagnes', undo: null };
      const GEO: Record<string, number> = { NL: 2528, BE: 2056, DE: 2276, FR: 2250, GB: 2826, AT: 2040, LU: 2442 };
      const LANG: Record<string, number> = { nl: 1010, de: 1001, en: 1000, fr: 1002 };
      const stamp = new Date().toISOString().slice(0, 10);
      const budgetRn = okNames(await c.campaignBudgets.create([{ name: `${p.campaignName} budget ${stamp} ${Math.random().toString(36).slice(2, 6)}`, amount_micros: Math.round(Number(p.dailyBudget) * 1e6), delivery_method: enums.BudgetDeliveryMethod.STANDARD, explicitly_shared: false }]))[0];
      let campaignRn = '';
      try {
        campaignRn = okNames(await c.campaigns.create([{
          name: p.campaignName, status: enums.CampaignStatus.PAUSED, advertising_channel_type: enums.AdvertisingChannelType.SEARCH, campaign_budget: budgetRn,
          network_settings: { target_google_search: true, target_search_network: false, target_content_network: false, target_partner_search_network: false },
          geo_target_type_setting: { positive_geo_target_type: enums.PositiveGeoTargetType.PRESENCE },
          contains_eu_political_advertising: enums.EuPoliticalAdvertisingStatus.DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING,
          ...(p.model === 'leadgen' ? { maximize_conversions: {} } : { maximize_conversion_value: {} })
        }]))[0];
        const crit = [
          ...(p.countries ?? ['NL']).filter((x: string) => GEO[x]).map((x: string) => ({ campaign: campaignRn, location: { geo_target_constant: `geoTargetConstants/${GEO[x]}` } })),
          ...(LANG[p.language ?? 'nl'] ? [{ campaign: campaignRn, language: { language_constant: `languageConstants/${LANG[p.language ?? 'nl']}` } }] : [])
        ];
        if (crit.length) await c.campaignCriteria.create(crit);
        for (const g of groups) {
          const agRn = okNames(await c.adGroups.create([{ name: g.name, campaign: campaignRn, status: enums.AdGroupStatus.ENABLED, type: enums.AdGroupType.SEARCH_STANDARD }]))[0];
          const kws = g.keywords.flatMap((k) => [
            { ad_group: agRn, status: enums.AdGroupCriterionStatus.ENABLED, keyword: { text: k, match_type: enums.KeywordMatchType.PHRASE } },
            { ad_group: agRn, status: enums.AdGroupCriterionStatus.ENABLED, keyword: { text: k, match_type: enums.KeywordMatchType.EXACT } }
          ]);
          if (kws.length) await c.adGroupCriteria.create(kws, { partial_failure: true });
          if (g.rsa?.headlines?.length >= 3) {
            await c.adGroupAds.create([{ ad_group: agRn, status: enums.AdGroupAdStatus.ENABLED, ad: { final_urls: [g.finalUrl], responsive_search_ad: {
              headlines: g.rsa.headlines.map((x: any) => ({ text: String(x.text ?? x).trim() })).filter((x: any) => x.text && shownLen(x.text) <= 30), descriptions: g.rsa.descriptions.map((x: any) => ({ text: String(x.text ?? x).trim() })).filter((x: any) => x.text && shownLen(x.text) <= 90),
              path1: g.rsa.path1 || undefined, path2: g.rsa.path2 || undefined } } }]);
          }
        }
        // Bestaande uitsluitingslijsten koppelen: Irrelevant, N-gram en Merk (dit is een niet merk campagne)
        const sets = await c.query(`SELECT shared_set.resource_name, shared_set.name FROM shared_set WHERE shared_set.type = 'NEGATIVE_KEYWORDS' AND shared_set.status = 'ENABLED'`);
        const want = sets.filter((s: any) => ['Irrelevant', 'Niet converterend (N-gram)', 'Merk uitsluitingen'].includes(String(s.shared_set.name)));
        if (want.length) await c.campaignSharedSets.create(want.map((s: any) => ({ campaign: campaignRn, shared_set: s.shared_set.resource_name })), { partial_failure: true });
      } catch (e) {
        if (campaignRn) await c.campaigns.remove([campaignRn]).catch(() => null);
        await c.campaignBudgets.remove([budgetRn]).catch(() => null);
        throw e;
      }
      return {
        description: `Zoekcampagne "${p.campaignName}" klaargezet (gepauzeerd): ${groups.length} advertentiegroepen, ${groups.reduce((t, g) => t + g.keywords.length, 0)} zoekwoorden, budget ${p.dailyBudget} euro per dag`,
        undo: { kind: 'campaign_remove', campaigns: [campaignRn], budgets: [budgetRn] }, details: { campaign: campaignRn }
      };
    }

    case 'remove_conflicts': {
      const items: { kind: string; rn: string; campaignRn?: string; setRn?: string; text: string; match: string }[] = card.change?.items ?? [];
      if (!items.length) throw new Error('Geen conflicten gekozen');
      const camp = items.filter((i) => i.kind === 'campaign'), shared = items.filter((i) => i.kind === 'shared');
      if (camp.length) await c.campaignCriteria.remove(camp.map((i) => i.rn), opts(dry));
      if (shared.length) await c.sharedCriteria.remove(shared.map((i) => i.rn), opts(dry));
      return {
        description: `${items.length} blokkerende uitsluiting${items.length === 1 ? '' : 'en'} weggehaald (${items.map((i) => `"${i.text}"`).slice(0, 5).join(', ')}${items.length > 5 ? ', …' : ''})`,
        undo: { kind: 'recreate', campaignNegatives: camp.map((i) => ({ campaign: i.campaignRn!, text: i.text, match: i.match })), sharedCriteria: shared.map((i) => ({ set: i.setRn!, text: i.text, match: i.match })) },
        details: { removed: items.map((i) => i.text) }
      };
    }

    case 'budget_shift': {
      const { from, to, amount } = card.change ?? {};
      const rows = await c.query(`
        SELECT campaign.id, campaign.name, campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared
        FROM campaign WHERE campaign.id IN (${Number(from)}, ${Number(to)})`);
      const f = rows.find((r: any) => String(r.campaign.id) === String(from)), t = rows.find((r: any) => String(r.campaign.id) === String(to));
      if (!f || !t) throw new Error('Campagne niet gevonden');
      if (f.campaign_budget.explicitly_shared || t.campaign_budget.explicitly_shared) throw new Error('Een van de campagnes heeft een gedeeld budget. Pas dit handmatig aan.');
      if (f.campaign_budget.resource_name === t.campaign_budget.resource_name) throw new Error('Beide campagnes delen hetzelfde budget');
      const fCur = Number(f.campaign_budget.amount_micros), tCur = Number(t.campaign_budget.amount_micros);
      const shift = Math.min(Number(amount) * 1e6, fCur * 0.3, tCur * 0.3);
      const round = (m: number) => Math.round(m / 10000) * 10000;
      const fNew = round(Math.max(1e6, fCur - shift)), tNew = round(tCur + shift);
      await c.campaignBudgets.update([
        { resource_name: f.campaign_budget.resource_name, amount_micros: fNew },
        { resource_name: t.campaign_budget.resource_name, amount_micros: tNew }
      ], opts(dry));
      const eur = (m: number) => '€ ' + (m / 1e6).toLocaleString('nl-NL', { maximumFractionDigits: 2 });
      return {
        description: `Budget ${f.campaign.name} ${eur(fCur)} → ${eur(fNew)}, ${t.campaign.name} ${eur(tCur)} → ${eur(tNew)} per dag`,
        undo: { kind: 'budget_update', items: [{ resource_name: f.campaign_budget.resource_name, amount_micros: fCur }, { resource_name: t.campaign_budget.resource_name, amount_micros: tCur }] }
      };
    }

    case 'troas':
    case 'tcpa': {
      const id = card.change?.campaign_id ?? card.campaign_id;
      const rows = await c.query(`
        SELECT campaign.id, campaign.name, campaign.bidding_strategy, campaign.bidding_strategy_type,
          campaign.maximize_conversion_value.target_roas, campaign.target_roas.target_roas,
          campaign.maximize_conversions.target_cpa_micros, campaign.target_cpa.target_cpa_micros
        FROM campaign WHERE campaign.id = ${Number(id)}`);
      const cp = rows[0]?.campaign;
      if (!cp) throw new Error('Campagne niet gevonden');
      if (cp.bidding_strategy) throw new Error('Deze campagne gebruikt een portfolio biedstrategie. Pas het target in de gedeelde bibliotheek aan.');
      const type = name(enums.BiddingStrategyType as never, cp.bidding_strategy_type);
      const up = Number(card.change?.to) > Number(card.change?.from);
      const step = up ? 1.1 : 0.9;
      const rn = rnCampaign(cid, String(id));
      if (key === 'troas') {
        const cur = Number(cp.maximize_conversion_value?.target_roas ?? cp.target_roas?.target_roas ?? 0);
        const wanted = Number(card.change?.to);
        if (!cur) {
          // Nog geen doel: alleen bij Maximale conversiewaarde een doel instellen
          if (!card.change?.set_new || !(wanted > 0)) throw new Error('Geen doel ROAS ingesteld op deze campagne');
          if (type !== 'MAXIMIZE_CONVERSION_VALUE') throw new Error('Deze campagne gebruikt geen Maximale conversiewaarde. Pas de biedstrategie handmatig aan.');
          const next = Math.round(wanted * 100) / 100;
          await c.campaigns.update([{ resource_name: rn, maximize_conversion_value: { target_roas: next } }], opts(dry));
          return { description: `Doel ROAS ${cp.name} ingesteld op ${Math.round(next * 100)}%`, undo: { kind: 'campaign_update', items: [{ resource_name: rn, maximize_conversion_value: { target_roas: 0 } }] } };
        }
        // Exacte waarde (richting break-even), maar nooit meer dan 20% per stap
        const next = card.change?.exact && wanted > 0
          ? Math.round(Math.min(cur * 1.2, Math.max(cur * 0.8, wanted)) * 100) / 100
          : Math.round(cur * step * 100) / 100;
        const path = type === 'TARGET_ROAS' ? 'target_roas' : 'maximize_conversion_value';
        await c.campaigns.update([{ resource_name: rn, [path]: { target_roas: next } }], opts(dry));
        return { description: `tROAS ${cp.name} ${Math.round(cur * 100)}% → ${Math.round(next * 100)}%`, undo: { kind: 'campaign_update', items: [{ resource_name: rn, [path]: { target_roas: cur } }] } };
      }
      const cur = Number(cp.maximize_conversions?.target_cpa_micros ?? cp.target_cpa?.target_cpa_micros ?? 0);
      if (!cur) throw new Error('Geen tCPA ingesteld op deze campagne');
      const next = Math.round((cur * step) / 10000) * 10000;
      const path = type === 'TARGET_CPA' ? 'target_cpa' : 'maximize_conversions';
      await c.campaigns.update([{ resource_name: rn, [path]: { target_cpa_micros: next } }], opts(dry));
      return { description: `tCPA ${cp.name} € ${(cur / 1e6).toFixed(2)} → € ${(next / 1e6).toFixed(2)}`, undo: { kind: 'campaign_update', items: [{ resource_name: rn, [path]: { target_cpa_micros: cur } }] } };
    }

    case 'conversions': {
      const rns: string[] = card.change?.suspects ?? [];
      if (!rns.length) throw new Error('Geen kandidaten om naar secundair te zetten');
      await c.conversionActions.update(rns.map((rn) => ({ resource_name: rn, primary_for_goal: false })), opts(dry));
      return { description: `${rns.length} conversieactie(s) naar secundair`, undo: { kind: 'conversion_update', items: rns.map((rn) => ({ resource_name: rn, primary_for_goal: true })) } };
    }
  }
}

export async function revert(cid: string, undo: Undo) {
  const c: any = await customer(cid);
  switch (undo.kind) {
    case 'campaign_update': await c.campaigns.update(undo.items); break;
    case 'adgroup_update': await c.adGroups.update(undo.items); break;
    case 'budget_update': await c.campaignBudgets.update(undo.items); break;
    case 'conversion_update': await c.conversionActions.update(undo.items); break;
    case 'criterion_update': await c.adGroupCriteria.update(undo.items); break;
    case 'rsa_replace':
      if (undo.enable.length) await c.adGroupAds.update(undo.enable.map((rn) => ({ resource_name: rn, status: enums.AdGroupAdStatus.ENABLED })));
      if (undo.remove.length) await c.adGroupAds.remove(undo.remove);
      break;
    case 'campaign_remove':
      if (undo.campaigns.length) await c.campaigns.remove(undo.campaigns);
      if (undo.budgets.length) await c.campaignBudgets.remove(undo.budgets).catch(() => null);
      break;
    case 'recreate':
      if (undo.campaignNegatives.length) await c.campaignCriteria.create(undo.campaignNegatives.map((n) => ({ campaign: n.campaign, negative: true, keyword: { text: n.text, match_type: (enums.KeywordMatchType as any)[n.match] } })));
      if (undo.sharedCriteria.length) await c.sharedCriteria.create(undo.sharedCriteria.map((n) => ({ shared_set: n.set, keyword: { text: n.text, match_type: (enums.KeywordMatchType as any)[n.match] } })));
      break;
    case 'remove':
      if (undo.campaignSharedSets?.length) await c.campaignSharedSets.remove(undo.campaignSharedSets);
      if (undo.sharedCriteria?.length) await c.sharedCriteria.remove(undo.sharedCriteria);
      if (undo.customerNegatives?.length) await c.customerNegativeCriteria.remove(undo.customerNegatives);
      if (undo.adGroupCriteria?.length) await c.adGroupCriteria.remove(undo.adGroupCriteria);
      if (undo.customerAssets?.length) await c.customerAssets.remove(undo.customerAssets);
      break;
  }
}

// Doorvoeren. Een mutatie zonder partial_failure is bij Google atomair: alles of niets.
// Een proefrun voegt daarom alleen iets toe bij bod, budget en conversies, waar we vooraf willen weten of Google de waarde accepteert.
const DRY_RUN: ActionKey[] = ['budget_shift', 'troas', 'tcpa', 'conversions', 'pacing', 'remove_conflicts'];
export async function executeSafely(key: ActionKey, cid: string, card: Card, brandTerms: string[] = []) {
  if (DRY_RUN.includes(key)) await execute(key, cid, card, true, brandTerms);
  return execute(key, cid, card, false, brandTerms);
}
