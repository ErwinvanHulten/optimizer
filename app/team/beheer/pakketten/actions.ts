'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requirePlatformAdmin } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { syncPlanToStripe, stripeReady, type Plan } from '@/lib/billing';

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').replace(/\./g, '').replace(',', '.').trim();
  if (!s) return null;
  const n = Number(s);
  return isFinite(n) && n >= 0 ? n : null;
};

// Pakket opslaan en meteen in Stripe zetten
export async function savePlan(fd: FormData) {
  await requirePlatformAdmin();
  const sb = supabaseAdmin();
  const id = String(fd.get('id') || '');
  const row = {
    naam: String(fd.get('naam') || '').trim().slice(0, 40),
    ondertitel: String(fd.get('ondertitel') || '').trim().slice(0, 80) || null,
    budget_limit: num(fd.get('budget_limit')),
    price_month: num(fd.get('price_month')),
    price_year_month: num(fd.get('price_year_month')),
    features: String(fd.get('features') || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 12),
    highlight: fd.get('highlight') === 'on',
    op_maat: fd.get('op_maat') === 'on',
    active: fd.get('active') === 'on',
    sort: Math.round(num(fd.get('sort')) ?? 0),
    updated_at: new Date().toISOString()
  };
  if (!row.naam) redirect('/team/beheer/pakketten?e=' + encodeURIComponent('Geef het pakket een naam'));
  if (!row.op_maat && !row.price_month && !row.price_year_month) redirect('/team/beheer/pakketten?e=' + encodeURIComponent('Vul een prijs per maand of per jaar in, of vink Op maat aan'));
  const { data: saved, error } = id
    ? await sb.from('plans').update(row).eq('id', id).select('*').single()
    : await sb.from('plans').insert(row).select('*').single();
  if (error || !saved) redirect('/team/beheer/pakketten?e=' + encodeURIComponent(error?.message || 'Opslaan mislukt'));
  // "Meest gekozen" mag maar bij één pakket
  if (row.highlight) await sb.from('plans').update({ highlight: false }).neq('id', saved!.id);
  if (!stripeReady()) redirect('/team/beheer/pakketten?m=nostripe');
  try {
    const ids = await syncPlanToStripe(saved as Plan);
    if (Object.keys(ids).length) await sb.from('plans').update(ids).eq('id', saved!.id);
  } catch (e) {
    redirect('/team/beheer/pakketten?e=' + encodeURIComponent('Opgeslagen, maar Stripe gaf een fout: ' + (e as Error).message));
  }
  revalidatePath('/team/beheer/pakketten');
  redirect('/team/beheer/pakketten?m=saved');
}
