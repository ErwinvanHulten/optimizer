import { requirePlatformAdmin } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { stripeReady } from '@/lib/billing';
import { Pricing, type PricePlan } from '../../../pricing';
import { savePlan } from './actions';

export const dynamic = 'force-dynamic';

const val = (n: unknown) => (n == null ? '' : String(n).replace('.', ','));

function PlanForm({ p }: { p?: any }) {
  return (
    <form action={savePlan} className="card" style={{ display: 'grid', gap: 12 }}>
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong style={{ fontSize: 17 }}>{p ? p.naam : 'Nieuw pakket'}</strong>
        {p && <span className="small">{p.stripe_product_id ? 'Staat in Stripe' : p.op_maat ? 'Op maat, niet in Stripe' : 'Nog niet in Stripe'}</span>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12 }}>
        <div className="field"><label>Naam</label><input name="naam" defaultValue={p?.naam ?? ''} required placeholder="Groei" /></div>
        <div className="field"><label>Ondertitel</label><input name="ondertitel" defaultValue={p?.ondertitel ?? ''} placeholder="Voor groeiende webshops" /></div>
        <div className="field"><label>Budgetgrens per maand (€)</label><input name="budget_limit" inputMode="decimal" defaultValue={val(p?.budget_limit)} placeholder="Leeg = onbeperkt" /></div>
        <div className="field"><label>Prijs per maand, maandcontract (€)</label><input name="price_month" inputMode="decimal" defaultValue={val(p?.price_month)} placeholder="499" /></div>
        <div className="field"><label>Prijs per maand, jaarcontract (€)</label><input name="price_year_month" inputMode="decimal" defaultValue={val(p?.price_year_month)} placeholder="399" /></div>
        <div className="field"><label>Volgorde</label><input name="sort" inputMode="numeric" defaultValue={p?.sort ?? 0} /></div>
      </div>
      <div className="field"><label>Wat je krijgt (één punt per regel)</label><textarea name="features" rows={4} defaultValue={(p?.features ?? []).join('\n')} /></div>
      <div className="row" style={{ gap: 18, flexWrap: 'wrap' }}>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" name="active" defaultChecked={p ? p.active : true} /> Zichtbaar voor nieuwe klanten</label>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" name="highlight" defaultChecked={!!p?.highlight} /> Meest gekozen</label>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" name="op_maat" defaultChecked={!!p?.op_maat} /> Op maat (alleen contact, geen prijs)</label>
        <button className="btn navy" type="submit" style={{ marginLeft: 'auto' }}>{p ? 'Opslaan' : 'Pakket toevoegen'}</button>
      </div>
    </form>
  );
}

export default async function Pakketten({ searchParams }: { searchParams: { m?: string; e?: string } }) {
  await requirePlatformAdmin();
  const { data: plans } = await supabaseAdmin().from('plans').select('*').order('sort').order('price_month');
  const list = plans ?? [];
  return (
    <main className="page">
      <div className="page-head"><div><p className="eyebrow">Beheer</p><h1 className="h1">Pakketten</h1></div></div>
      {searchParams.m === 'saved' && <div className="alert ok">Opgeslagen en bijgewerkt in Stripe.</div>}
      {searchParams.m === 'nostripe' && <div className="alert">Opgeslagen. Stripe is nog niet gekoppeld, dus het pakket staat nog niet in Stripe. Sla het opnieuw op zodra de Stripe sleutel in Vercel staat.</div>}
      {searchParams.e && <div className="alert err">{searchParams.e}</div>}
      {!stripeReady() && <div className="alert">De Stripe sleutel ontbreekt nog in Vercel. Je kunt pakketten al aanmaken; afrekenen werkt pas na het koppelen.</div>}
      <p className="small">Prijzen zijn exclusief btw. Wijzig je een prijs, dan geldt de nieuwe prijs voor nieuwe klanten. Bestaande klanten houden hun prijs tot je ze in Stripe omzet. Een pakket verwijderen kan niet; zet het op onzichtbaar.</p>
      <div style={{ display: 'grid', gap: 16 }}>
        {list.map((p) => <PlanForm key={p.id} p={p} />)}
        <PlanForm />
      </div>
      {list.some((p) => p.active) && (
        <section style={{ marginTop: 32 }}>
          <h2 className="h2" style={{ marginBottom: 12 }}>Zo ziet een nieuwe klant het</h2>
          <Pricing plans={list.filter((p) => p.active) as PricePlan[]} contact="erwin@brandness.nl" />
        </section>
      )}
    </main>
  );
}
