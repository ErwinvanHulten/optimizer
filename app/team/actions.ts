'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireTeam } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { cleanCid } from '@/lib/format';
import { sendLinkInvite, getAccountInfo, errorText } from '@/lib/gads';
import { runAccount, refreshLinkStatus } from '@/lib/pipeline';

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
    budget_maand: numOrNull(fd.get('budget_maand')),
    target_roas: numOrNull(fd.get('target_roas'), 100),
    target_cpa: numOrNull(fd.get('target_cpa'))
  };
}

export async function addAccount(fd: FormData) {
  await requireTeam();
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
    customer_id: cid, naam: naam || cid, bron, status, link_resource: link, currency, ...goalsFrom(fd)
  }).select('id').single();
  if (error || !data) redirect('/team/accounts/new?e=' + encodeURIComponent(error?.message || 'Opslaan mislukt'));
  redirect(`/team/accounts/${data.id}?m=${bron === 'extern' ? 'invite' : 'added'}`);
}

export async function saveGoals(fd: FormData) {
  await requireTeam();
  const id = String(fd.get('id'));
  const sb = supabaseServer();
  await sb.from('accounts').update({
    naam: String(fd.get('naam') || '').trim() || undefined,
    bron: String(fd.get('bron') || 'intern'),
    ...goalsFrom(fd)
  }).eq('id', id);
  revalidatePath(`/team/accounts/${id}`);
  redirect(`/team/accounts/${id}?m=saved`);
}

export async function analyseNow(fd: FormData) {
  await requireTeam();
  const id = String(fd.get('id'));
  let msg = 'analysed';
  try {
    const r = await runAccount(id);
    if ('skipped' in r) msg = 'pending';
  } catch (e) {
    redirect(`/team/accounts/${id}?e=` + encodeURIComponent((e as Error).message));
  }
  revalidatePath('/team');
  redirect(`/team/accounts/${id}?m=${msg}`);
}

export async function checkLink(fd: FormData) {
  await requireTeam();
  const id = String(fd.get('id'));
  let s: string | null = null;
  try { s = await refreshLinkStatus(id); } catch (e) {
    redirect(`/team/accounts/${id}?e=` + encodeURIComponent(errorText(e)));
  }
  redirect(`/team/accounts/${id}?m=${s === 'active' ? 'linked' : 'pending'}`);
}

export async function decideCard(fd: FormData) {
  const p = await requireTeam();
  const sb = supabaseServer();
  const id = String(fd.get('card_id'));
  const decision = String(fd.get('decision'));
  const accountId = String(fd.get('account_id'));
  const { data: card } = await sb.from('action_cards').select('*').eq('id', id).single();
  if (!card || card.status !== 'open') redirect(`/team/accounts/${accountId}`);
  if (decision === 'applied') {
    await sb.from('action_cards').update({ status: 'applied', decided_by: p.id, decided_at: new Date().toISOString() }).eq('id', id);
    let baseline = null;
    if (card.campaign_id) {
      const { data: cs } = await sb.from('campaign_stats').select('cost14,conv14,value14,cost30,conv30,value30').eq('account_id', accountId).eq('campaign_id', card.campaign_id).maybeSingle();
      baseline = cs;
    }
    const measure = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    await sb.from('changelog').insert({ account_id: accountId, card_id: id, description: card.title, applied_by: p.id, measure_at: measure, baseline });
  } else {
    await sb.from('action_cards').update({
      status: 'rejected', decided_by: p.id, decided_at: new Date().toISOString(),
      reject_reason: String(fd.get('reason') || '').slice(0, 300) || null
    }).eq('id', id);
  }
  revalidatePath(`/team/accounts/${accountId}`);
  revalidatePath('/team');
  redirect(`/team/accounts/${accountId}#kaarten`);
}
