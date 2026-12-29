import { supabaseAdmin } from './supabase/admin';
import {
  getCampaigns, getDaily, getSearchTerms, getNegativesAndKeywords, getConversionActions,
  getMonthToDateCost, getLinkStatus, errorText
} from './gads';
import { runDetectors, scoreFrom, type Account, type Campaign } from './detectors';
import { runSettingsChecks } from './detectors/settings';
import { getSettings } from './gads-settings';
import { methodiekFor } from './methodiek';
import { breakEvenRoas } from './profit';
import { updateProductLabels } from './products';
import { reviewSearchTerms } from './term-review';
import { diagnoseDelivery } from './diagnose';
import { runAutomations } from './automation';
import { warningsFor } from './warnings';
import { logEvent } from './events';
import { measureDue } from './measure';
import { Progress } from './progress';
import { getConversionDetails, getFunnel, type Funnel, type ConvDetail } from './conversions';
import { runConversionChecks, runFunnelChecks } from './detectors/conversions';
import { getExtra, type ExtraData } from './gads-extra';
import { runExtraChecks } from './detectors/extra';
import { getAdGroups, weak } from './gads-ads';
import { STARTER, starterEvidence, earlySignals, type StarterWord } from './negatives';

const eurS = (n: number) => '€ ' + Math.round(n).toLocaleString('nl-NL');
const nl = (n: number) => Math.round(n).toLocaleString('nl-NL');

async function loadLibrary(): Promise<StarterWord[]> {
  try {
    const { data } = await supabaseAdmin().from('negative_library').select('word,category,model').eq('active', true);
    if (data && data.length) return data as StarterWord[];
  } catch { /* tabel nog niet aangemaakt */ }
  return STARTER;
}

export const parseBrandTerms = (s: string | null | undefined) =>
  String(s ?? '').split(/[,\n;]/).map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2);

function amsterdamDates(days: number) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = new Date(fmt.format(new Date()) + 'T12:00:00Z');
  const out: string[] = [];
  for (let i = days; i >= 1; i--) out.push(new Date(today.getTime() - i * 86400000).toISOString().slice(0, 10));
  return { today, dates: out };
}

// Externe accounts: kijk of de uitnodiging is geaccepteerd
export async function refreshLinkStatus(accountId: string) {
  const sb = supabaseAdmin();
  const { data: acc } = await sb.from('accounts').select('id,customer_id,status').eq('id', accountId).single();
  if (!acc) return null;
  const status = await getLinkStatus(acc.customer_id);
  const map: Record<string, string> = { ACTIVE: 'active', PENDING: 'pending', REFUSED: 'refused', CANCELED: 'refused', INACTIVE: 'refused' };
  const next = status ? map[status] ?? acc.status : acc.status;
  if (next !== acc.status) await sb.from('accounts').update({ status: next }).eq('id', acc.id);
  return next;
}

export async function runAccount(accountId: string, trigger: 'nacht' | 'handmatig' = 'nacht') {
  const sb = supabaseAdmin();
  const { data: acc, error } = await sb.from('accounts').select('*').eq('id', accountId).single();
  if (error || !acc) throw new Error('Account niet gevonden');
  if (acc.status === 'pending') {
    const s = await refreshLinkStatus(acc.id);
    if (s !== 'active') return { skipped: 'Uitnodiging nog niet geaccepteerd' };
  }
  const cid = acc.customer_id as string;
  const prog = await Progress.start(acc.id, trigger, { skip: acc.model === 'leadgen' ? ['funnel'] : [] });
  try {
    const { today, dates } = amsterdamDates(30);
    const d14 = new Set(dates.slice(-14));

    const brandTerms = parseBrandTerms(acc.brand_terms);
    const { data: keptRows } = await sb.from('ngram_decisions').select('ngram').eq('account_id', acc.id).eq('decision', 'keep').gte('decided_at', new Date(Date.now() - 90 * 86400000).toISOString());
    const keepNgrams = (keptRows ?? []).map((r) => String(r.ngram));
    const model = acc.model === 'leadgen' ? 'leadgen' : 'ecommerce';
    const [rows, daily, searchTerms, negKw, conversions, mtdCost, settings, convDetails, library, decisions] = await Promise.all([
      prog.track(getCampaigns(cid), 'campagnes', (r) => `${r.filter((c) => c.status === 'ENABLED').length} actieve campagnes gelezen, ${eurS(r.reduce((t, c) => t + c.cost30, 0))} besteed in 30 dagen`),
      getDaily(cid),
      prog.track(getSearchTerms(cid), 'zoektermen', (r) => `${nl(r.length)} zoektermen doorzocht`),
      getNegativesAndKeywords(cid), getConversionActions(cid), getMonthToDateCost(cid),
      prog.track(getSettings(cid, brandTerms), 'instellingen', (r) => `Instellingen gecontroleerd${r.errors.length ? `, ${r.errors.length} check(s) overgeslagen` : ''}`),
      prog.track(getConversionDetails(cid).catch(() => null as ConvDetail[] | null), 'conversies', (r) => r ? `${r.length} conversieacties geverifieerd` : 'Conversiedetails ophalen…'),
      loadLibrary(),
      sb.from('ngram_decisions').select('ngram,decision').eq('account_id', acc.id).then((r) => r.data ?? [])
    ]);
    const enabledCamps = rows.filter((c) => c.status === 'ENABLED');
    let funnel: Funnel | null = null;
    if (model === 'ecommerce') {
      try {
        funnel = await getFunnel(cid, rows);
        await prog.set('funnel', funnel.measured.cart && funnel.measured.checkout
          ? `Funnel: ${nl(funnel.clicks)} klikken → ${nl(funnel.cart)} winkelwagens → ${nl(funnel.checkout)} checkouts → ${nl(funnel.purchase)} aankopen`
          : 'Funnel niet volledig te meten: winkelwagen of checkout ontbreekt');
      } catch { await prog.set('funnel', 'Funnel kon niet worden opgehaald', 'fout'); }
    }

    // Zoekwoorden, producten, uitsluitingen en lijstkoppelingen
    let extra: ExtraData | null = null;
    try {
      extra = await getExtra(cid, rows.some((c) => c.status === 'ENABLED' && ['SHOPPING', 'PERFORMANCE_MAX'].includes(String(c.channel))), { marginLabel: acc.margin_label });
      await prog.set('zoekwoorden', `${nl(extra.activeKeywords?.length ?? 0)} zoekwoorden, ${nl(extra.products?.length ?? 0)} producten en ${nl((extra.negCampaign?.length ?? 0) + (extra.negShared?.length ?? 0))} uitsluitingen gecontroleerd`);
    } catch { await prog.set('zoekwoorden', 'Zoekwoorden en uitsluitingen konden niet worden opgehaald', 'fout'); }

    // Zwakke advertenties: groepen zonder RSA of met sterkte Slecht of Gemiddeld
    let weakGroups: { name: string; campaignName: string; strength: string; cost30: number }[] = [];
    try {
      weakGroups = (await getAdGroups(cid)).filter(weak).map((g) => ({ name: g.name, campaignName: g.campaignName, strength: g.ads[0]?.strength ?? 'GEEN', cost30: g.cost30 }));
    } catch { /* geen zoekcampagnes of geen toegang: geen kaart */ }

    // Startlijst irrelevante woorden en vroeg signaal, getoetst aan de eigen data
    const decided = new Set(decisions.map((d: any) => String(d.ngram)));
    const evidence = starterEvidence(library, model, searchTerms, negKw.keywords, negKw.negatives);
    const signals = earlySignals(library.filter((w) => w.model === 'all' || w.model === model).map((w) => w.word), searchTerms, new Set([...decided, ...negKw.negatives]));
    await sb.from('accounts').update({ funnel, starter_review: evidence, early_signals: signals }).eq('id', acc.id);

    const campaigns: Campaign[] = rows.map((c) => {
      const last = daily.filter((d) => d.campaign_id === c.campaign_id && d14.has(d.date));
      return {
        ...c,
        cost14: last.reduce((s, d) => s + d.cost, 0),
        conv14: last.reduce((s, d) => s + d.conv, 0),
        value14: last.reduce((s, d) => s + d.value, 0)
      };
    });

    // Ruwe data opslaan (vervangen per run)
    await sb.from('campaign_stats').delete().eq('account_id', acc.id);
    const statusById = new Map((settings.campaigns ?? []).map((c) => [c.id, c.systemStatus]));
    if (campaigns.length) await sb.from('campaign_stats').insert(campaigns.map((c) => ({ account_id: acc.id, ...c, bidding_status: statusById.get(c.campaign_id) ?? null, updated_at: new Date().toISOString() })));
    await sb.from('daily_stats').delete().eq('account_id', acc.id);
    for (let i = 0; i < daily.length; i += 500) {
      await sb.from('daily_stats').insert(daily.slice(i, i + 500).map((d) => ({ account_id: acc.id, ...d })));
    }
    await sb.from('conversion_actions').delete().eq('account_id', acc.id);
    if (conversions.length) await sb.from('conversion_actions').insert(conversions.map((c) => ({ account_id: acc.id, ...c })));

    // Detectoren
    const account: Account = {
      id: acc.id, naam: acc.naam, model: acc.model,
      marge: acc.marge != null ? Number(acc.marge) : null,
      value_incl_vat: !!acc.value_incl_vat,
      budget_maand: acc.budget_maand != null ? Number(acc.budget_maand) : null,
      target_roas: acc.target_roas != null ? Number(acc.target_roas) : null,
      target_cpa: acc.target_cpa != null ? Number(acc.target_cpa) : null
    };
    // Hoe lang campagnes al in leren staan, bijgehouden over runs heen
    const learningDays = new Map<string, number>();
    if (settings.campaigns) {
      const todayStr = today.toISOString().slice(0, 10);
      const learning = settings.campaigns.filter((c) => c.systemStatus.startsWith('LEARNING') || c.systemStatus === 'MULTIPLE_LEARNING');
      const { data: obs } = await sb.from('observations').select('key,first_seen').eq('account_id', acc.id).like('key', 'learning:%');
      const known = new Map((obs ?? []).map((o) => [o.key, o.first_seen as string]));
      for (const c of learning) {
        const key = `learning:${c.id}`;
        const first = known.get(key) ?? todayStr;
        if (!known.has(key)) await sb.from('observations').insert({ account_id: acc.id, key, first_seen: todayStr, last_seen: todayStr });
        else await sb.from('observations').update({ last_seen: todayStr }).eq('account_id', acc.id).eq('key', key);
        learningDays.set(c.id, Math.round((new Date(todayStr).getTime() - new Date(first).getTime()) / 86400000));
      }
      const stillLearning = new Set(learning.map((c) => `learning:${c.id}`));
      const gone = [...known.keys()].filter((k) => !stillLearning.has(k));
      if (gone.length) await sb.from('observations').delete().eq('account_id', acc.id).in('key', gone);
    }

    // Gelezen pagina's van de website, voor de controle in de funnelkaart
    let snapshot: { pages: { url: string; text: string }[]; countries: string[] } | null = null;
    if (model === 'ecommerce') {
      const [{ data: snap }, { data: prof }] = await Promise.all([
        sb.from('site_snapshots').select('pages').eq('account_id', acc.id).maybeSingle(),
        sb.from('account_profile').select('countries').eq('account_id', acc.id).maybeSingle()
      ]);
      snapshot = { pages: Array.isArray(snap?.pages) ? (snap!.pages as any[]) : [], countries: (prof?.countries as string[]) ?? ['NL'] };
    }
    const drafts = [
      ...runDetectors({ account, campaigns, daily, searchTerms, negatives: negKw.negatives, keywords: negKw.keywords, conversions, mtdCost, today, dates, brandTerms, keepNgrams }),
      ...runSettingsChecks({ account, campaigns, s: settings, brandTerms, negatives: negKw.negatives, keywords: negKw.keywords, learningDays }),
      ...(convDetails ? runConversionChecks(model, convDetails) : []),
      ...runFunnelChecks(model, funnel, {
        aov: (() => { const cv = rows.reduce((t, c) => t + c.conv30, 0); return cv ? rows.reduce((t, c) => t + c.value30, 0) / cv : 0; })(),
        marge: acc.marge != null ? Number(acc.marge) : null, vatIncl: !!acc.value_incl_vat,
        pages: snapshot?.pages ?? [], countries: snapshot?.countries ?? ['NL']
      }),
      ...(weakGroups.length ? [{
        fingerprint: 'ads:weak', detector: 'rsa_weak', module: 'Advertenties', prio: (weakGroups.reduce((t, g) => t + g.cost30, 0) > 300 ? 'hoog' : 'middel') as 'hoog' | 'middel',
        title: `${weakGroups.length} advertentiegroep${weakGroups.length === 1 ? '' : 'en'} met een zwakke of geen advertentie`,
        why_team: 'Advertenties met sterkte Slecht of Gemiddeld krijgen minder vertoningen en betalen meer per klik. Open de tab Teksten: Claude schrijft een nieuwe advertentie vanuit de website, jij controleert en plaatst.',
        change_text: weakGroups.slice(0, 15).map((g) => `${g.campaignName} › ${g.name} · ${g.strength === 'GEEN' ? 'geen advertentie' : g.strength.toLowerCase()} · € ${Math.round(g.cost30)} in 30 dagen`).join('\n'),
        change: { type: 'info' }, sop_ref: 'SOP Write Compelling RSAs', impact_value: 0, impact_label: 'Betere advertentiesterkte', confidence: 'middel' as const
      }] : []),
      ...(extra ? runExtraChecks(extra, {
        model, brandTerms,
        campaigns: rows.map((c) => ({ campaign_id: c.campaign_id, name: c.name, channel: String(c.channel), status: String(c.status), conv30: c.conv30, cost30: c.cost30, value30: c.value30 })),
        aov: (() => { const cv = rows.reduce((t, c) => t + c.conv30, 0); return cv ? rows.reduce((t, c) => t + c.value30, 0) / cv : 0; })(),
        targetCpa: acc.target_cpa != null ? Number(acc.target_cpa) : null,
        breakEven: breakEvenRoas(acc)
      }) : [])
    ].map((d) => ({ ...d, sop_url: d.sop_url ?? methodiekFor(d.detector)?.url ?? null }));

    // Nieuwe zoektermen dagelijks op relevantie beoordelen
    try {
      const rv = await reviewSearchTerms(acc, searchTerms, negKw.negatives, negKw.keywords, library);
      await prog.set('beoordelen', rv.reviewed ? `${rv.reviewed} nieuwe zoektermen beoordeeld, ${rv.irrelevant} niet relevant` : 'Geen nieuwe zoektermen om te beoordelen');
      if (rv.irrelevant) await logEvent(acc.id, 'gevonden', `${rv.irrelevant} nieuwe zoektermen lijken niet relevant`, { detail: 'Bekijk ze bij Zoektermen, Te beoordelen' });
    } catch (e) { console.error('zoektermen beoordelen', e); await prog.set('beoordelen', 'Zoektermen beoordelen lukte niet', 'fout'); }

    // Productlabels voor Shopping en PMax (e-commerce met marge)
    let labelInfo: { total: number; winnaar: number; verlies: number; zonder_verkoop: number } | null = null;
    if (model === 'ecommerce' && acc.marge && extra?.products?.length) {
      const cv = rows.reduce((t, c) => t + c.conv30, 0);
      const aov = cv ? rows.reduce((t, c) => t + c.value30, 0) / cv : 0;
      try { labelInfo = await updateProductLabels(acc.id, extra.products, { marge: Number(acc.marge), value_incl_vat: !!acc.value_incl_vat }, aov); }
      catch (e) { console.error('productlabels', e); }
      if (labelInfo) await logEvent(acc.id, 'meting', `Productlabels bijgewerkt: ${labelInfo.winnaar} winnaars, ${labelInfo.verlies} verlies, ${labelInfo.zonder_verkoop} zonder verkoop`, { detail: `${labelInfo.total} producten met kosten in 30 dagen of in de rustperiode` });
    }
    if (acc.feed_fetched_at) {
      for (const d of drafts) if (d.detector === 'product_waste') {
        d.why_team = `Deze producten krijgen automatisch het label zonder_verkoop of verlies in custom label ${acc.feed_label ?? 4} via de productfeed van de Optimizer. Staat dat label uitgesloten in je Shopping en PMax campagnes, dan hoef je niets te doen: ze vallen er vanzelf uit en krijgen na 30 dagen een nieuwe kans. Zo niet, zie de pagina Producten.`;
        d.prio = 'middel';
      }
    }

    // Geen vertoningen: zelf de oorzaak zoeken in plaats van een lijstje om na te lopen
    for (const d of drafts.filter((x) => x.detector === 'no_impressions').slice(0, 3)) {
      const ch = (d.change as any)?.channel ?? '';
      try {
        const dg = await diagnoseDelivery(cid, String(d.campaign_id), ch);
        const lines = [
          ...(dg.problems.length ? [`Probleem: ${dg.problems.join(', ')}`] : []),
          ...(dg.ok.length ? [`Klopt: ${dg.ok.join(', ')}`] : []),
          ...(dg.skipped.includes('Merchant Center') ? ['Controleren: Merchant Center productstatus'] : [])
        ];
        d.change_text = lines.join('\n');
        if (dg.problems.length) {
          d.why_team = `${d.why_team} De Optimizer vond de oorzaak: ${dg.problems[0].charAt(0).toLowerCase() + dg.problems[0].slice(1)}${dg.problems.length > 1 ? `, en nog ${dg.problems.length - 1} ander punt` : ''}.`;
        } else {
          d.why_team = `${d.why_team} De Optimizer vond geen technische oorzaak: campagne, advertenties, budget en facturering zijn in orde. Waarschijnlijk werd er gisteren weinig gezocht. Komt er vandaag weer niets, kijk dan naar biedingen en concurrentie.`;
          d.prio = 'middel'; d.confidence = 'middel'; d.impact_label = 'Waarschijnlijk weinig zoekvolume';
        }
      } catch (e) { d.change_text = 'Controleren: advertentie status, budget, facturering'; console.error('diagnose', e); }
    }

    // Labels aanvullen met wat er gevonden is
    const nConv = drafts.filter((d) => d.detector === 'primary_conversions').length;
    const nSet = drafts.filter((d) => d.fingerprint.startsWith('settings:')).length;
    prog.set('instellingen', `17 instellingen gecontroleerd${nSet ? `, ${nSet} ${nSet === 1 ? 'afwijking' : 'afwijkingen'}` : ', alles in orde'}${settings.errors.length ? ` (${settings.errors.length} overgeslagen)` : ''}`);
    if (!convDetails) prog.set('conversies', 'Conversiedetails konden niet worden opgehaald', 'fout');
    else prog.set('conversies', `${convDetails.length} conversieacties geverifieerd${nConv ? `, ${nConv} ${nConv === 1 ? 'aandachtspunt' : 'aandachtspunten'}` : ', sturing klopt'}`);

    // Data gedreven waarschuwingen per kaart
    const statMap = new Map(campaigns.map((c) => [c.campaign_id, { campaign_id: c.campaign_id, name: c.name, bidding_status: statusById.get(c.campaign_id) ?? null, conv30: c.conv30 }]));
    const { data: recentChanges } = await sb.from('changelog').select('applied_at,details,baseline').eq('account_id', acc.id).gte('applied_at', new Date(Date.now() - 14 * 86400000).toISOString()).is('reverted_at', null);
    for (const d of drafts) (d as Record<string, unknown>).warnings = warningsFor(d, statMap, recentChanges ?? []);

    // Kaarten bijwerken: open kaart met zelfde fingerprint updaten, onlangs besliste niet opnieuw tonen
    const { data: existing } = await sb.from('action_cards').select('id,fingerprint,status,decided_at').eq('account_id', acc.id).in('status', ['open', 'applied', 'rejected', 'approved']);
    const now = Date.now();
    const recentDecided = new Set((existing ?? []).filter((c) => c.status !== 'open' && c.decided_at && now - new Date(c.decided_at).getTime() < 21 * 86400000).map((c) => c.fingerprint));
    const openByFp = new Map((existing ?? []).filter((c) => c.status === 'open').map((c) => [c.fingerprint, c.id]));
    const seen = new Set<string>();
    const fresh: typeof drafts = [];

    for (const d of drafts) {
      if (recentDecided.has(d.fingerprint)) continue;
      seen.add(d.fingerprint);
      const row = { ...d, account_id: acc.id, updated_at: new Date().toISOString() };
      const id = openByFp.get(d.fingerprint);
      if (id) await sb.from('action_cards').update(row).eq('id', id);
      else { await sb.from('action_cards').insert(row); fresh.push(d); }
    }
    const stale = [...openByFp.entries()].filter(([fp]) => !seen.has(fp)).map(([, id]) => id);
    if (stale.length) await sb.from('action_cards').update({ status: 'expired', updated_at: new Date().toISOString() }).in('id', stale);

    const { data: openNow } = await sb.from('action_cards').select('prio').eq('account_id', acc.id).eq('status', 'open');
    const newScore = scoreFrom(openNow ?? []);
    await prog.set('kansen', `${fresh.length ? `${fresh.length} nieuwe ${fresh.length === 1 ? 'kans' : 'kansen'}` : 'Geen nieuwe kansen'} · ${(openNow ?? []).length} open · score ${acc.score ?? '–'} → ${newScore}`);
    await prog.finish({ fresh: fresh.length, open: (openNow ?? []).length, scoreBefore: acc.score, scoreAfter: newScore, campaigns: enabledCamps.length, terms: searchTerms.length });
    await sb.from('accounts').update({
      score: newScore, last_synced_at: new Date().toISOString(),
      last_error: settings.errors.length ? `Deel van de checks overgeslagen: ${settings.errors.join(' | ')}`.slice(0, 500) : null
    }).eq('id', acc.id);

    // Live feed: analyse en nieuwe kansen
    const checks = 24 + (convDetails ? 8 : 0) + (funnel ? 2 : 0);
    await logEvent(acc.id, 'analyse', `Analyse uitgevoerd: ${enabledCamps.length} campagnes, ${nl(searchTerms.length)} zoektermen, ${checks} checks`, {
      detail: `${fresh.length ? `${fresh.length} nieuwe kansen` : 'Geen nieuwe kansen'} · score ${acc.score ?? '–'} → ${newScore}${settings.errors.length ? ` · ${settings.errors.length} check(s) overgeslagen` : ''}`,
      meta: { checks, campaigns: enabledCamps.length, terms: searchTerms.length, analysis: prog.id, steps: prog.steps.map((x) => ({ label: x.label, status: x.status })) }
    });
    for (const d of fresh.slice(0, 5)) {
      await logEvent(acc.id, 'gevonden', d.title, { detail: d.impact_label ?? undefined, meta: { detector: d.detector, prio: d.prio } });
    }
    if (fresh.length > 5) await logEvent(acc.id, 'gevonden', `En nog ${fresh.length - 5} andere kansen gevonden`);

    // Automatische acties en meting: fouten hier mogen de run niet breken
    let auto = { applied: 0 } as { applied: number; errors?: string[] };
    try { auto = await runAutomations(acc.id, { nightly: trigger === 'nacht' }); } catch (e) { console.error('automatisering', e); }
    if (auto.applied) {
      const { data: still } = await sb.from('action_cards').select('prio').eq('account_id', acc.id).eq('status', 'open');
      await sb.from('accounts').update({ score: scoreFrom(still ?? []) }).eq('id', acc.id);
    }
    try { await measureDue(acc.id); } catch (e) { console.error('meting', e); }
    return { cards: drafts.length, auto: auto.applied };
  } catch (e) {
    const msg = errorText(e);
    await prog.fail(msg);
    await sb.from('accounts').update({ last_error: msg.slice(0, 500), last_synced_at: new Date().toISOString() }).eq('id', acc.id);
    throw new Error(msg);
  }
}
