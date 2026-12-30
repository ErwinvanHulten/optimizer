'use server';

import { redirect } from 'next/navigation';
import { requireOwner } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { stripe } from '@/lib/billing';
import { siteUrl } from '@/lib/site-url';

async function customerFor(wsId: string, naam: string, email: string | null): Promise<string> {
  const sb = supabaseAdmin();
  const { data } = await sb.from('workspaces').select('stripe_customer_id').eq('id', wsId).single();
  if (data?.stripe_customer_id) return data.stripe_customer_id;
  const c = await stripe().customers.create({ name: naam, email: email ?? undefined, preferred_locales: ['nl'], metadata: { workspace_id: wsId } });
  await sb.from('workspaces').update({ stripe_customer_id: c.id }).eq('id', wsId);
  return c.id;
}

// Afrekenen: Stripe Checkout met btw, btw nummer en factuuradres
export async function startCheckout(fd: FormData) {
  const { p, ws } = await requireOwner();
  const planId = String(fd.get('plan') || '');
  const interval = fd.get('interval') === 'year' ? 'year' : 'month';
  const sb = supabaseAdmin();
  const { data: full } = await sb.from('workspaces').select('stripe_subscription_id,status').eq('id', ws.id).single();
  if (full?.stripe_subscription_id && ['actief', 'achterstand'].includes(full.status)) redirect('/team/abonnement');
  const { data: plan } = await sb.from('plans').select('*').eq('id', planId).eq('active', true).maybeSingle();
  const price = interval === 'year' ? plan?.stripe_price_year_id : plan?.stripe_price_month_id;
  if (!plan || plan.op_maat || !price) redirect('/start?e=' + encodeURIComponent('Dit pakket is niet beschikbaar. Kies een ander pakket.'));
  let url: string | null = null;
  try {
    const customer = await customerFor(ws.id, ws.naam, p.email);
    const session = await stripe().checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: ws.id,
      line_items: [{ price: price!, quantity: 1 }],
      subscription_data: { metadata: { workspace_id: ws.id, plan_id: plan!.id } },
      metadata: { workspace_id: ws.id },
      automatic_tax: { enabled: true },
      tax_id_collection: { enabled: true },
      billing_address_collection: 'required',
      customer_update: { address: 'auto', name: 'auto' },
      allow_promotion_codes: true,
      locale: 'nl',
      success_url: `${siteUrl()}/start?checkout=ok`,
      cancel_url: `${siteUrl()}/start?checkout=cancel`
    });
    url = session.url;
  } catch (e) {
    console.error('checkout', e);
    redirect('/start?e=' + encodeURIComponent('Afrekenen kon niet worden gestart. Probeer het opnieuw of neem contact met ons op.'));
  }
  redirect(url!);
}

// Klantportaal van Stripe: facturen, betaalmethode, gegevens en opzeggen. Met upgrade: direct naar pakket wijzigen.
export async function openPortal(fd: FormData) {
  const { p, ws } = await requireOwner();
  const upgrade = fd.get('upgrade') === '1';
  const sb = supabaseAdmin();
  const { data: full } = await sb.from('workspaces').select('stripe_subscription_id').eq('id', ws.id).single();
  let url: string | null = null;
  try {
    const customer = await customerFor(ws.id, ws.naam, p.email);
    const session = await stripe().billingPortal.sessions.create({
      customer, locale: 'nl', return_url: `${siteUrl()}/team/abonnement`,
      ...(upgrade && full?.stripe_subscription_id ? { flow_data: { type: 'subscription_update' as const, subscription_update: { subscription: full.stripe_subscription_id } } } : {})
    });
    url = session.url;
  } catch (e) {
    console.error('portal', e);
    redirect('/team/abonnement?e=' + encodeURIComponent('Het klantportaal kon niet worden geopend. Probeer het opnieuw.'));
  }
  redirect(url!);
}
