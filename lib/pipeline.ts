import { supabaseAdmin } from './supabase/admin';
import {
  getCampaigns, getDaily, getSearchTerms, getNegativesAndKeywords, getConversionActions,
  getMonthToDateCost, getLinkStatus, errorText
} from './gads';
import { runDetectors, scoreFrom, type Account, type Campaign } from './detectors';
import { runSettingsChecks } from './detectors/settings';
import { getSettings } from './gads-settings';
import { methodiekFor } from './methodiek';
import { runAutomations } from './automation';
import { warningsFor } from './warnings';
import { logEvent } from './events';
import { measureDue } from './measure';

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

export async function runAccount(accountId: string) {
  const sb = supabaseAdmin();
  const { data: acc, error } = await sb.from('accounts').select('*').eq('id', accountId).single();
  if (error || !acc) throw new Error('Account niet gevonden');
  if (acc.status === 'pending') {
    const s = await refreshLinkStatus(acc.id);
    if (s !== 'active') return { skipped: 'Uitnodiging nog niet geaccepteerd' };
  }
  const cid = acc.customer_id as string;
  try {
    const { today, dates } = amsterdamDates(30);
    const d14 = new Set(dates.slice(-14));

    const brandTerms = parseBrandTerms(acc.brand_terms);
    const { data: keptRows } = await sb.from('ngram_decisions').select('ngram').eq('account_id', acc.id).eq('decision', 'keep').gte('decided_at', new Date(Date.now() - 90 * 86400000).toISOString());
    const keepNgrams = (keptRows ?? []).map((r) => String(r.ngram));
    const [rows, daily, searchTerms, negKw, conversions, mtdCost, settings] = await Promise.all([
      getCampaigns(cid), getDaily(cid), getSearchTerms(cid), getNegativesAndKeywords(cid), getConversionActions(cid), getMonthToDateCost(cid),
      getSettings(cid, brandTerms)
    ]);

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

    const drafts = [
      ...runDetectors({ account, campaigns, daily, searchTerms, negatives: negKw.negatives, keywords: negKw.keywords, conversions, mtdCost, today, dates, brandTerms, keepNgrams }),
      ...runSettingsChecks({ account, campaigns, s: settings, brandTerms, negatives: negKw.negatives, keywords: negKw.keywords, learningDays })
    ].map((d) => ({ ...d, sop_url: d.sop_url ?? methodiekFor(d.detector)?.url ?? null }));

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
    await sb.from('accounts').update({
      score: scoreFrom(openNow ?? []), last_synced_at: new Date().toISOString(),
      last_error: settings.errors.length ? `Deel van de checks overgeslagen: ${settings.errors.join(' | ')}`.slice(0, 500) : null
    }).eq('id', acc.id);

    // Live feed: analyse en nieuwe kansen
    const checks = 24; // 7 prestatie detectoren + 17 instellingschecks
    await logEvent(acc.id, 'analyse', `Analyse uitgevoerd: ${campaigns.length} campagnes, ${searchTerms.length} zoektermen, ${checks} checks`, {
      detail: settings.errors.length ? `${settings.errors.length} check(s) overgeslagen` : undefined, meta: { checks, campaigns: campaigns.length, terms: searchTerms.length }
    });
    for (const d of fresh.slice(0, 5)) {
      await logEvent(acc.id, 'gevonden', d.title, { detail: d.impact_label ?? undefined, meta: { detector: d.detector, prio: d.prio } });
    }
    if (fresh.length > 5) await logEvent(acc.id, 'gevonden', `En nog ${fresh.length - 5} andere kansen gevonden`);

    // Automatische acties en meting: fouten hier mogen de run niet breken
    let auto = { applied: 0 } as { applied: number; errors?: string[] };
    try { auto = await runAutomations(acc.id); } catch (e) { console.error('automatisering', e); }
    if (auto.applied) {
      const { data: still } = await sb.from('action_cards').select('prio').eq('account_id', acc.id).eq('status', 'open');
      await sb.from('accounts').update({ score: scoreFrom(still ?? []) }).eq('id', acc.id);
    }
    try { await measureDue(acc.id); } catch (e) { console.error('meting', e); }
    return { cards: drafts.length, auto: auto.applied };
  } catch (e) {
    const msg = errorText(e);
    await sb.from('accounts').update({ last_error: msg.slice(0, 500), last_synced_at: new Date().toISOString() }).eq('id', acc.id);
    throw new Error(msg);
  }
}
