'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireTeam, requireAccount, requireStaff, requirePlatformAdmin, assertBelongs, currentWorkspace } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { cleanCid } from '@/lib/format';
import { sendLinkInvite, getAccountInfo, errorText, getNegativesAndKeywords } from '@/lib/gads';
import { runAccount, refreshLinkStatus } from '@/lib/pipeline';
import { applyCard, applyChange, revertChange, runAutomations } from '@/lib/automation';
import { pulseSafe } from '@/lib/pulse';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { actionKeyFor, ACTION_INFO } from '@/lib/methodiek';

const numOrNull = (v: FormDataEntryValue | null, div = 1) => {
  const s = String(v ?? '').replace(',', '.').trim();
  if (!s) return null;
  const n = Number(s);
  return isFinite(n) ? n / div : null;
};

function goalsFrom(fd: FormData) {
  return {
    model: String(fd.get('model') || 'ecommerce'),
    marge: numOrNull(fd.get('marge'), 100),
    value_incl_vat: fd.get('value_incl_vat') === 'on',
    budget_maand: numOrNull(fd.get('budget_maand')),
    target_roas: numOrNull(fd.get('target_roas'), 100),
    target_cpa: numOrNull(fd.get('target_cpa')),
    brand_terms: String(fd.get('brand_terms') ?? '').trim() || null
  };
}

export async function addAccount(fd: FormData) {
  await requireStaff();
  const ws = await currentWorkspace();
  if (!ws) redirect('/team/accounts/new?e=' + encodeURIComponent('Geen werkomgeving gevonden.'));
  const sb = supabaseServer();
  const cid = cleanCid(String(fd.get('customer_id') || ''));
  const bron = String(fd.get('bron') || 'intern');
  if (cid.length !== 10) redirect('/team/accounts/new?e=' + encodeURIComponent('Een klant ID heeft 10 cijfers.'));
  const { data: dup } = await sb.from('accounts').select('id').eq('customer_id', cid).maybeSingle();
  if (dup) redirect(`/team/accounts/${dup.id}`);

  let naam = String(fd.get('naam') || '').trim();
  let status = 'active';
  let link: string | null = null;
  let currency = 'EUR';
  try {
    if (bron === 'extern') {
      link = await sendLinkInvite(cid);
      status = 'pending';
    } else {
      const info = await getAccountInfo(cid);
      naam = naam || info.naam;
      currency = info.currency;
    }
  } catch (e) {
    redirect('/team/accounts/new?e=' + encodeURIComponent('Google Ads: ' + errorText(e)));
  }
  const { data, error } = await sb.from('accounts').insert({
    workspace_id: ws!.id, customer_id: cid, naam: naam || cid, bron, status, link_resource: link, currency, ...goalsFrom(fd)
  }).select('id').single();
  if (error || !data) redirect('/team/accounts/new?e=' + encodeURIComponent(error?.message || 'Opslaan mislukt'));
  redirect(`/team/accounts/${data.id}?m=${bron === 'extern' ? 'invite' : 'added'}`);
}

export async function saveGoals(fd: FormData) {
  const id = String(fd.get('id'));
  await requireAccount(id);
  const sb = supabaseServer();
  await sb.from('accounts').update({
    naam: String(fd.get('naam') || '').trim() || undefined,
    bron: String(fd.get('bron') || 'intern'),
    ...goalsFrom(fd)
  }).eq('id', id);
  revalidatePath(`/team/accounts/${id}`, 'layout');
  redirect(`/team/accounts/${id}/instellingen?m=saved`);
}

export async function analyseNow(fd: FormData) {
  const id = String(fd.get('id'));
  await requireAccount(id);
  let msg = 'analysed';
  try {
    const r = await runAccount(id, 'handmatig');
    if ('skipped' in r) msg = 'pending';
  } catch (e) {
    redirect(`/team/accounts/${id}?e=` + encodeURIComponent((e as Error).message));
  }
  revalidatePath('/team');
  revalidatePath(`/team/accounts/${id}`, 'layout');
  redirect(`/team/accounts/${id}?m=${msg}`);
}

export async function checkLink(fd: FormData) {
  const id = String(fd.get('id'));
  await requireAccount(id);
  let s: string | null = null;
  try { s = await refreshLinkStatus(id); } catch (e) {
    redirect(`/team/accounts/${id}?e=` + encodeURIComponent(errorText(e)));
  }
  redirect(`/team/accounts/${id}?m=${s === 'active' ? 'linked' : 'pending'}`);
}

async function decideCore(userId: string, id: string, decision: string, accountId: string, reason: string | null) {
  await assertBelongs('action_cards', id, accountId);
  const sb = supabaseServer();
  const { data: card } = await sb.from('action_cards').select('*').eq('id', id).single();
  if (!card || card.status !== 'open') return;
  if (decision === 'applied') {
    await sb.from('action_cards').update({ status: 'applied', decided_by: userId, decided_at: new Date().toISOString() }).eq('id', id);
    // Baseline: laatste 14 dagen, van de campagne of van het hele account
    let baseline: Record<string, unknown> | null = null;
    if (card.campaign_id) {
      const { data: cs } = await sb.from('campaign_stats').select('cost14,conv14,value14').eq('account_id', accountId).eq('campaign_id', card.campaign_id).maybeSingle();
      if (cs) baseline = { ...cs, campaign_id: card.campaign_id };
    }
    if (!baseline) {
      const { data: cs } = await sb.from('campaign_stats').select('cost14,conv14,value14').eq('account_id', accountId);
      const sum = (k: 'cost14' | 'conv14' | 'value14') => (cs ?? []).reduce((t, r) => t + Number(r[k] || 0), 0);
      baseline = { cost14: sum('cost14'), conv14: sum('conv14'), value14: sum('value14'), campaign_id: null };
    }
    const measure = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    await sb.from('changelog').insert({
      account_id: accountId, card_id: id, description: card.title, applied_by: userId, measure_at: measure, baseline,
      source: 'manual', action_type: actionKeyFor(card), details: { ids: [card.campaign_id, card.change?.from, card.change?.to].filter(Boolean) }
    });
  } else {
    await sb.from('action_cards').update({
      status: 'rejected', decided_by: userId, decided_at: new Date().toISOString(),
      reject_reason: reason?.slice(0, 300) || null
    }).eq('id', id);
  }
}

export async function decideCard(fd: FormData) {
  const accountId = String(fd.get('account_id'));
  const p = await requireAccount(accountId);
  await decideCore(p.id, String(fd.get('card_id')), String(fd.get('decision')), accountId, String(fd.get('reason') || '') || null);
  revalidatePath(`/team/accounts/${accountId}`, 'layout');
  revalidatePath('/team');
  redirect(`/team/accounts/${accountId}#kaarten`);
}

export async function toggleChecklist(fd: FormData) {
  const accountId = String(fd.get('account_id'));
  const p = await requireAccount(accountId);
  const sb = supabaseServer();
  const period = String(fd.get('period'));
  const key = String(fd.get('item_key'));
  if (String(fd.get('checked')) === '1') {
    await sb.from('checklist_checks').delete().eq('account_id', accountId).eq('period', period).eq('item_key', key);
  } else {
    await sb.from('checklist_checks').upsert({ account_id: accountId, period, item_key: key, checked_by: p.id, checked_at: new Date().toISOString() });
  }
  revalidatePath(`/team/accounts/${accountId}`, 'layout');
  redirect(`/team/accounts/${accountId}/todos#checklist`);
}

export async function applyCardAction(fd: FormData) {
  const accountId = String(fd.get('account_id'));
  const p = await requireAccount(accountId);
  await assertBelongs('action_cards', String(fd.get('card_id')), accountId);
  try { await applyCard(String(fd.get('card_id')), 'app', p.id); }
  catch (e) { redirect(`/team/accounts/${accountId}?e=` + encodeURIComponent(errorText(e)) + '#kaarten'); }
  revalidatePath(`/team/accounts/${accountId}`, 'layout');
  redirect(`/team/accounts/${accountId}?m=applied#kaarten`);
}

export async function revertAction(fd: FormData) {
  const accountId = String(fd.get('account_id'));
  const p = await requireAccount(accountId);
  await assertBelongs('changelog', String(fd.get('changelog_id')), accountId);
  try { await revertChange(String(fd.get('changelog_id')), p.id); }
  catch (e) { redirect(`/team/accounts/${accountId}?e=` + encodeURIComponent(errorText(e)) + '#logboek'); }
  revalidatePath(`/team/accounts/${accountId}`, 'layout');
  redirect(`/team/accounts/${accountId}?m=reverted#logboek`);
}

export async function saveAutomation(fd: FormData) {
  const accountId = String(fd.get('account_id'));
  await requireAccount(accountId);
  const sb = supabaseServer();
  await sb.from('accounts').update({ automation_enabled: fd.get('automation_enabled') === 'on' }).eq('id', accountId);
  const autoKeys = [...Object.entries(ACTION_INFO).filter(([, v]) => v.tier === 'auto').map(([k]) => k), 'targets', 'profit_budget'].filter((k, i, a) => a.indexOf(k) === i);
  await sb.from('account_automation').upsert(autoKeys.map((k) => ({ account_id: accountId, action_key: k, enabled: fd.get(`a_${k}`) === 'on' })));
  // Wat direct mag, meteen doorvoeren
  let applied = 0;
  try { applied = (await runAutomations(accountId, { nightly: false })).applied; } catch (e) { console.error('direct doorvoeren', e); }
  revalidatePath(`/team/accounts/${accountId}`, 'layout');
  redirect(`/team/accounts/${accountId}/instellingen?m=${applied ? 'automation_run' : 'automation'}`);
}

// Acties zonder herladen: geven een resultaat terug dat de knop direct toont
export type InlineResult = { ok: boolean; message: string };
const fail = (e: unknown): InlineResult => ({ ok: false, message: errorText(e) });
const refresh = (accountId: string) => { revalidatePath(`/team/accounts/${accountId}`, 'layout'); revalidatePath('/team'); };

export async function applyInline(cardId: string, accountId: string): Promise<InlineResult> {
  try { const p = await requireAccount(accountId); await assertBelongs('action_cards', cardId, accountId); const r = await applyCard(cardId, 'app', p.id); refresh(accountId); return { ok: true, message: r.description }; }
  catch (e) { return fail(e); }
}

export async function decideInline(cardId: string, accountId: string, decision: 'applied' | 'rejected', reason?: string): Promise<InlineResult> {
  try { const p = await requireAccount(accountId); await decideCore(p.id, cardId, decision, accountId, reason ?? (decision === 'rejected' ? null : null)); refresh(accountId); return { ok: true, message: decision === 'applied' ? 'Gemarkeerd als gedaan' : 'Afgewezen' }; }
  catch (e) { return fail(e); }
}

export async function skipInline(cardId: string, accountId: string): Promise<InlineResult> {
  try { const p = await requireAccount(accountId); await decideCore(p.id, cardId, 'rejected', accountId, 'Overgeslagen in de wachtrij'); refresh(accountId); return { ok: true, message: 'Overgeslagen, komt 21 dagen niet terug' }; }
  catch (e) { return fail(e); }
}

export async function revertInline(changelogId: string, accountId: string): Promise<InlineResult> {
  try { const p = await requireAccount(accountId); await assertBelongs('changelog', changelogId, accountId); await revertChange(changelogId, p.id); refresh(accountId); return { ok: true, message: 'Teruggedraaid in Google Ads' }; }
  catch (e) { return fail(e); }
}

export async function setAutomationInline(accountId: string, on: boolean): Promise<InlineResult> {
  try {
    await requireAccount(accountId);
    await supabaseServer().from('accounts').update({ automation_enabled: on }).eq('id', accountId);
    let applied = 0;
    if (on) { try { applied = (await runAutomations(accountId, { nightly: false })).applied; } catch (e) { console.error('direct doorvoeren', e); } }
    refresh(accountId);
    return { ok: true, message: !on ? 'Automatisch doorvoeren staat uit' : applied ? `Aan. ${applied} ${applied === 1 ? 'actie is' : 'acties zijn'} direct doorgevoerd, zie het logboek.` : 'Automatisch doorvoeren staat aan' };
  }
  catch (e) { return fail(e); }
}

// Zoektermen: geselecteerde combinaties uitsluiten, niet geselecteerde onthouden als "houden"
export async function excludeNgramsInline(accountId: string, cardId: string | null, selected: string[], keep: string[], extra: string[]): Promise<InlineResult> {
  const sb = supabaseAdmin();
  try {
    const p = await requireAccount(accountId);
    if (cardId) await assertBelongs('action_cards', cardId, accountId);
    const clean = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
    const extras = [...new Set(extra.map(clean).filter((w) => w.length >= 2))];
    let ngrams: any[] = [];
    let card: any = null;
    if (cardId) {
      const { data } = await sb.from('action_cards').select('*').eq('id', cardId).single();
      if (!data || data.status !== 'open') throw new Error('Deze lijst is al verwerkt. Ververs de pagina.');
      card = data;
      ngrams = (data.change?.ngrams ?? []).filter((g: any) => selected.includes(g.ngram));
    }
    ngrams = [...ngrams, ...extras.filter((w) => !ngrams.some((g) => g.ngram === w)).map((w) => ({ ngram: w, cost: 0, terms: [] }))];
    let message = '';
    if (ngrams.length) {
      const change = { type: 'ngram_negatives', match: 'PHRASE', list: 'Niet converterend (N-gram)', ngrams };
      const r = card
        ? await applyChange({ ...card, change }, 'ngram', 'app', p.id, { skipSafety: true })
        : await applyChange({ id: null, account_id: accountId, detector: 'ngram_waste', fingerprint: 'searchterms:manual', campaign_id: null, change }, 'ngram', 'app', p.id, { skipSafety: true });
      message = r.description;
    } else if (card) {
      await sb.from('action_cards').update({ status: 'rejected', decided_by: p.id, decided_at: new Date().toISOString(), reject_reason: 'Alle combinaties bewust gehouden' }).eq('id', card.id);
      message = 'Niets uitgesloten. De combinaties worden 90 dagen niet opnieuw voorgesteld.';
    }
    const now = new Date().toISOString();
    const rows = [
      ...ngrams.map((g) => ({ account_id: accountId, ngram: g.ngram, decision: 'exclude', decided_by: p.id, decided_at: now })),
      ...keep.map((k) => ({ account_id: accountId, ngram: k, decision: 'keep', decided_by: p.id, decided_at: now }))
    ];
    if (rows.length) await sb.from('ngram_decisions').upsert(rows);
    refresh(accountId);
    return { ok: true, message: message || 'Opgeslagen' };
  } catch (e) { return fail(e); }
}

// Basis op orde: één punt doorvoeren (de client roept dit punt voor punt aan, zodat je ze live ziet afvinken)
export async function basisApplyInline(cardId: string, accountId: string): Promise<InlineResult> {
  try {
    const p = await requireAccount(accountId);
    await assertBelongs('action_cards', cardId, accountId);
    const sb = supabaseAdmin();
    const { data: card } = await sb.from('action_cards').select('*').eq('id', cardId).single();
    if (!card || card.status !== 'open') return { ok: true, message: 'Stond al goed' };
    const key = actionKeyFor(card);
    if (!key) throw new Error('Dit punt kan niet automatisch');
    const r = await applyChange(card, key, 'app', p.id, { skipSafety: true });
    return { ok: true, message: r.description };
  } catch (e) { return fail(e); }
}

export async function basisFinishInline(accountId: string): Promise<InlineResult> {
  try { await requireAccount(accountId); } catch (e) { return fail(e); }
  await supabaseAdmin().from('accounts').update({ basis_done_at: new Date().toISOString() }).eq('id', accountId);
  refresh(accountId);
  return { ok: true, message: 'Basis op orde' };
}

// Startlijst irrelevante woorden: alleen wat de gebruiker heeft aangevinkt gaat de lijst in
export async function approveStarterInline(accountId: string, selected: string[], rejected: string[]): Promise<InlineResult> {
  const sb = supabaseAdmin();
  try {
    const p = await requireAccount(accountId);
    let message = 'Niets uitgesloten';
    if (selected.length) {
      const { data: accS } = await sb.from('accounts').select('starter_review').eq('id', accountId).single();
      const costs = Object.fromEntries(((accS?.starter_review as any[]) ?? []).filter((e) => selected.includes(e.word)).map((e) => [e.word, Number(e.cost) || 0]));
      const r = await applyChange({ id: null, account_id: accountId, detector: 'irrelevant_starter', fingerprint: 'starter:irrelevant', campaign_id: null, change: { words: selected, costs } }, 'irrelevant', 'app', p.id, { skipSafety: true });
      message = r.description;
    }
    const now = new Date().toISOString();
    const rows = [
      ...selected.map((w) => ({ account_id: accountId, ngram: w, decision: 'exclude', decided_by: p.id, decided_at: now })),
      ...rejected.map((w) => ({ account_id: accountId, ngram: w, decision: 'keep', decided_by: p.id, decided_at: now }))
    ];
    if (rows.length) await sb.from('ngram_decisions').upsert(rows);
    await sb.from('accounts').update({ starter_done_at: now }).eq('id', accountId);
    refresh(accountId);
    return { ok: true, message };
  } catch (e) { return fail(e); }
}

// Vroeg signaal: één woord uitsluiten of bewust houden
export async function signalInline(accountId: string, word: string, decision: 'exclude' | 'keep'): Promise<InlineResult> {
  const sb = supabaseAdmin();
  try {
    const p = await requireAccount(accountId);
    let message = `"${word}" wordt niet meer gesignaleerd`;
    if (decision === 'exclude') {
      const { data: accS } = await sb.from('accounts').select('early_signals').eq('id', accountId).single();
      const sig = ((accS?.early_signals as any[]) ?? []).find((x) => x.word === word);
      const r = await applyChange({ id: null, account_id: accountId, detector: 'irrelevant_starter', fingerprint: 'signal:irrelevant', campaign_id: null, change: { words: [word], costs: { [word]: Number(sig?.cost) || 0 } } }, 'irrelevant', 'app', p.id, { skipSafety: true });
      message = r.description;
    }
    await sb.from('ngram_decisions').upsert({ account_id: accountId, ngram: word, decision, decided_by: p.id, decided_at: new Date().toISOString() });
    const { data: acc } = await sb.from('accounts').select('early_signals').eq('id', accountId).single();
    await sb.from('accounts').update({ early_signals: ((acc?.early_signals as any[]) ?? []).filter((s) => s.word !== word) }).eq('id', accountId);
    refresh(accountId);
    return { ok: true, message };
  } catch (e) { return fail(e); }
}

// Brandness bibliotheek
export async function addLibraryWord(fd: FormData) {
  const p = await requireStaff();
  const words = String(fd.get('word') ?? '').split(/[,\n]/).map((w) => w.toLowerCase().trim()).filter((w) => w.length >= 2);
  const category = String(fd.get('category') || 'Eigen woorden').slice(0, 60);
  const model = ['all', 'ecommerce', 'leadgen'].includes(String(fd.get('model'))) ? String(fd.get('model')) : 'all';
  if (words.length) await supabaseServer().from('negative_library').upsert(words.map((word) => ({ word, category, model, active: true, added_by: p.id })));
  revalidatePath('/team/instellingen');
  redirect('/team/instellingen?m=lib#bibliotheek');
}

export async function removeLibraryWord(fd: FormData) {
  await requireStaff();
  await supabaseServer().from('negative_library').update({ active: false }).eq('word', String(fd.get('word')));
  revalidatePath('/team/instellingen');
  redirect('/team/instellingen#bibliotheek');
}

// Uurcheck nu draaien voor één account
export async function pulseNowInline(accountId: string): Promise<InlineResult> {
  try { await requireAccount(accountId); } catch (e) { return fail(e); }
  const { data: acc } = await supabaseAdmin().from('accounts').select('id,customer_id').eq('id', accountId).single();
  if (!acc) return { ok: false, message: 'Account niet gevonden' };
  const r = await pulseSafe(acc);
  refresh(accountId);
  return r.ok ? { ok: true, message: 'Check gedaan' } : { ok: false, message: r.message ?? 'Check gaf een afwijking, zie de statusbalk' };
}

// Eén uitgesloten woord terugdraaien
export async function revertWordInline(changelogId: string, word: string, accountId: string): Promise<InlineResult> {
  const sb = supabaseAdmin();
  try {
    const p = await requireAccount(accountId);
    await assertBelongs('changelog', changelogId, accountId);
    const { data: row } = await sb.from('changelog').select('id,account_id,details,reverted_at').eq('id', changelogId).single();
    if (!row || row.reverted_at) throw new Error('Deze wijziging is al teruggedraaid');
    const rn = (row.details as any)?.criteria?.[word];
    if (!rn) throw new Error('Voor dit woord is geen terugdraaigegeven bewaard. Haal het handmatig uit de lijst.');
    const { data: acc } = await sb.from('accounts').select('customer_id').eq('id', row.account_id).single();
    const { customer } = await import('@/lib/gads');
    await ((await customer(acc!.customer_id)) as any).sharedCriteria.remove([rn]);
    const removed = [...(((row.details as any)?.removed as string[]) ?? []), word];
    await sb.from('changelog').update({ details: { ...(row.details as any), removed } }).eq('id', row.id);
    await sb.from('ngram_decisions').upsert({ account_id: accountId, ngram: word, decision: 'keep', decided_by: p.id, decided_at: new Date().toISOString() });
    const { logEvent } = await import('@/lib/events');
    await logEvent(accountId, 'teruggedraaid', `Uitsluiting "${word}" teruggedraaid`, { detail: (row.details as any)?.list ? `Uit de lijst "${(row.details as any).list}"` : undefined });
    refresh(accountId);
    return { ok: true, message: 'Teruggedraaid' };
  } catch (e) { return fail(e); }
}

// Noodstop: alle automatisering over alle klanten aan of uit
export async function setStopInline(on: boolean): Promise<InlineResult> {
  try {
    const p = await requireStaff();
    await supabaseAdmin().from('app_settings').upsert({ key: 'automation_stop', value: on, updated_by: p.id, updated_at: new Date().toISOString() });
    revalidatePath('/team/automatiseringen');
    return { ok: true, message: on ? 'Noodstop staat aan: er wordt niets automatisch doorgevoerd' : 'Automatisering draait weer' };
  } catch (e) { return fail(e); }
}

// Klant verwijderen uit de Optimizer. Alleen beheerders, met de naam als bevestiging.
// Het Google Ads account en de koppeling in de MCC blijven bestaan.
export async function deleteAccountInline(accountId: string, typed: string): Promise<InlineResult> {
  try {
    const me = await requireAccount(accountId);
    if (me.role !== 'admin') throw new Error('Alleen een beheerder kan klanten verwijderen');
    const sb = supabaseAdmin();
    const { data: a } = await sb.from('accounts').select('id,naam').eq('id', accountId).single();
    if (!a) throw new Error('Klant niet gevonden');
    if (typed.trim().toLowerCase() !== String(a.naam).trim().toLowerCase()) throw new Error('De naam klopt niet. Typ de naam precies zoals hij hierboven staat.');
    const { error } = await sb.from('accounts').delete().eq('id', accountId);
    if (error) throw new Error(error.message);
    revalidatePath('/team', 'layout');
    return { ok: true, message: `${a.naam} is verwijderd` };
  } catch (e) { return { ok: false, message: errorText(e) }; }
}

export async function saveProductSettings(fd: FormData) {
  const id = String(fd.get('id'));
  await requireAccount(id);
  const fl = Number(fd.get('feed_label'));
  const ml = String(fd.get('margin_label') ?? '');
  await supabaseServer().from('accounts').update({
    feed_label: fl >= 0 && fl <= 4 ? fl : 4,
    margin_label: ml === '' ? null : Math.min(4, Math.max(0, Number(ml)))
  }).eq('id', id);
  revalidatePath(`/team/accounts/${id}`, 'layout');
  redirect(`/team/accounts/${id}/producten?m=products_saved`);
}

// Zoektermen beoordelen: gekozen woorden uitsluiten in de lijst Irrelevant
export async function excludeReviewInline(accountId: string, items: { term: string; word: string; exact: boolean }[]): Promise<InlineResult> {
  const sb = supabaseAdmin();
  try {
    const p = await requireAccount(accountId);
    const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
    const has = (text: string, w: string) => ` ${norm(text)} `.includes(` ${norm(w)} `);
    const clean = items.map((i) => ({ term: norm(i.term), word: norm(i.word || i.term), exact: !!i.exact })).filter((i) => i.term && i.word);
    if (!clean.length) throw new Error('Niets geselecteerd');
    for (const i of clean) if (!i.exact && !has(i.term, i.word)) throw new Error(`"${i.word}" staat niet in de zoekterm "${i.term}"`);
    // Botst een (aangepast) woord met een eigen zoekwoord? Dan alleen die zoekterm exact uitsluiten.
    const { data: acc } = await sb.from('accounts').select('customer_id').eq('id', accountId).single();
    const { keywords } = await getNegativesAndKeywords(acc!.customer_id);
    const moved: string[] = [];
    for (const i of clean) if (!i.exact && [...keywords].some((k) => has(k, i.word))) { moved.push(i.word); i.exact = true; i.word = i.term; }
    const words = [...new Set(clean.filter((i) => !i.exact).map((i) => i.word))];
    const exact = [...new Set(clean.filter((i) => i.exact).map((i) => i.term))];
    const { data: open } = await sb.from('search_term_reviews').select('term,cost').eq('account_id', accountId).eq('status', 'open');
    const costs: Record<string, number> = {};
    for (const w of words) costs[w] = Math.round((open ?? []).filter((o) => has(o.term, w)).reduce((t, o) => t + Number(o.cost || 0), 0) * 100) / 100;
    for (const e of exact) costs[e] = Math.round(Number((open ?? []).find((o) => o.term === e)?.cost ?? 0) * 100) / 100;
    const r = await applyChange({ id: null, account_id: accountId, detector: 'term_review', fingerprint: 'terms:review', campaign_id: null, change: { words, exact, costs } }, 'irrelevant', 'app', p.id, { skipSafety: true });
    // Alles wat nu geblokkeerd wordt, van de lijst halen
    const done = (open ?? []).map((o) => o.term).filter((t) => exact.includes(t) || words.some((w) => has(t, w)));
    if (done.length) await sb.from('search_term_reviews').update({ status: 'uitgesloten', decided_by: p.id, decided_at: new Date().toISOString() }).eq('account_id', accountId).in('term', done);
    refresh(accountId);
    return { ok: true, message: `${r.description}${moved.length ? `. ${moved.map((m) => `"${m}"`).join(', ')} staat in een eigen zoekwoord, daarom alleen die zoekterm exact uitgesloten` : ''}` };
  } catch (e) { return fail(e); }
}

export async function markRelevantInline(accountId: string, terms: string[]): Promise<InlineResult> {
  try {
    const p = await requireAccount(accountId);
    if (!terms.length) throw new Error('Niets geselecteerd');
    await supabaseAdmin().from('search_term_reviews').update({ status: 'relevant', verdict: 'relevant', decided_by: p.id, decided_at: new Date().toISOString() }).eq('account_id', accountId).in('term', terms);
    refresh(accountId);
    return { ok: true, message: `${terms.length} ${terms.length === 1 ? 'zoekterm blijft' : 'zoektermen blijven'} gewoon meedoen` };
  } catch (e) { return fail(e); }
}
