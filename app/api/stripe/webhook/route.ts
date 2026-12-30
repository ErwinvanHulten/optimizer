import { NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { stripe, applySubscription } from '@/lib/billing';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

// Stripe meldt hier betalingen, wijzigingen en opzeggingen. Alleen echte berichten van Stripe worden verwerkt.
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  const sig = req.headers.get('stripe-signature');
  if (!secret || !sig) return NextResponse.json({ error: 'niet geconfigureerd' }, { status: 400 });
  const body = await req.text();
  let event: Stripe.Event;
  try { event = stripe().webhooks.constructEvent(body, sig, secret); }
  catch { return NextResponse.json({ error: 'ongeldige handtekening' }, { status: 400 }); }

  const sb = supabaseAdmin();
  // Elk bericht maar één keer verwerken
  const { error: dup } = await sb.from('stripe_events').insert({ id: event.id, type: event.type });
  if (dup) return NextResponse.json({ received: true, duplicate: true });

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const s = event.data.object as Stripe.Checkout.Session;
        const ws = s.client_reference_id || s.metadata?.workspace_id || null;
        if (ws && s.customer) await sb.from('workspaces').update({ stripe_customer_id: typeof s.customer === 'string' ? s.customer : s.customer.id }).eq('id', ws).neq('kind', 'brandness');
        if (s.subscription) {
          const sub = await stripe().subscriptions.retrieve(typeof s.subscription === 'string' ? s.subscription : s.subscription.id);
          await applySubscription(sub, ws);
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
      case 'customer.subscription.paused':
      case 'customer.subscription.resumed': {
        // Alleen het ID uit het bericht gebruiken en het abonnement zelf ophalen in de API versie van de app.
        // Zo maakt de API versie van de webhook niet uit.
        const id = (event.data.object as { id: string }).id;
        try { await applySubscription(await stripe().subscriptions.retrieve(id)); }
        catch (e: any) {
          // Een verwijderd abonnement kan soms niet meer worden opgehaald: dan het bericht zelf gebruiken
          if (event.type === 'customer.subscription.deleted' && (e?.code === 'resource_missing' || e?.statusCode === 404)) await applySubscription(event.data.object as Stripe.Subscription);
          else throw e;
        }
        break;
      }
      case 'invoice.payment_failed':
      case 'invoice.paid': {
        const inv = event.data.object as any;
        const subId = inv.subscription ?? inv.parent?.subscription_details?.subscription ?? null;
        if (subId) await applySubscription(await stripe().subscriptions.retrieve(typeof subId === 'string' ? subId : subId.id));
        break;
      }
    }
  } catch (e) {
    // Bericht vrijgeven zodat Stripe het opnieuw probeert
    await sb.from('stripe_events').delete().eq('id', event.id);
    console.error('stripe webhook', event.type, e);
    return NextResponse.json({ error: 'verwerken mislukt' }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
