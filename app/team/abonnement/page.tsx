import { requireOwner } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { budgetState, GRACE_DAYS } from '@/lib/billing';
import { dateNl } from '@/lib/format';
import { openPortal } from '../../billing-actions';

export const dynamic = 'force-dynamic';

const eur = (n: number) => `€ ${Math.round(n).toLocaleString('nl-NL')}`;

export default async function Abonnement({ searchParams }: { searchParams: { e?: string } }) {
  const { ws } = await requireOwner();
  const sb = supabaseAdmin();
  const { data: w } = await sb.from('workspaces').select('*').eq('id', ws.id).single();
  const { data: plan } = w?.plan_id ? await sb.from('plans').select('*').eq('id', w.plan_id).maybeSingle() : { data: null };
  const limit = plan?.budget_limit == null ? null : Number(plan.budget_limit);
  const st = budgetState(w ?? { over_budget_since: null, spend30: 0 }, limit);
  const pct = limit ? Math.min(100, Math.round((st.spend / limit) * 100)) : 0;
  const price = w?.billing_interval === 'year' ? plan?.price_year_month : plan?.price_month;

  return (
    <main className="page">
      <div className="page-head"><div><p className="eyebrow">Instellingen</p><h1 className="h1">Abonnement</h1></div></div>
      {searchParams.e && <div className="alert err">{searchParams.e}</div>}
      {w?.status === 'achterstand' && <div className="alert err">De laatste betaling is niet gelukt. Werk je betaalgegevens bij, anders stopt de Optimizer.</div>}

      <section className="kpis" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
        <div className="kpi"><span className="stat-label">Pakket</span><span className="stat">{plan?.naam ?? 'Onbekend'}</span>
          <span className="small">{price ? `${eur(Number(price))} per maand excl. btw, ${w?.billing_interval === 'year' ? 'jaarlijks' : 'maandelijks'} gefactureerd` : ''}</span></div>
        <div className="kpi"><span className="stat-label">{w?.cancel_at_period_end ? 'Loopt af op' : 'Volgende betaling'}</span><span className="stat">{w?.current_period_end ? dateNl(w.current_period_end) : 'Onbekend'}</span>
          <span className="small">{w?.cancel_at_period_end ? 'Opgezegd. Tot die datum blijft alles werken.' : w?.billing_interval === 'year' ? 'Jaarcontract' : 'Maandelijks opzegbaar'}</span></div>
        <div className="kpi"><span className="stat-label">Advertentiebudget, laatste 30 dagen</span><span className="stat">{eur(st.spend)}</span>
          <span className="small">{limit ? `Je pakket gaat tot ${eur(limit)} per maand` : 'Onbeperkt in je pakket'}</span></div>
      </section>

      {limit && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><strong>Gebruik van je budgetgrens</strong><span>{pct}%</span></div>
          <div style={{ height: 10, background: '#eef0f5', borderRadius: 999, marginTop: 10, overflow: 'hidden' }}>
            <div style={{ width: `${pct}%`, height: '100%', background: st.over ? 'var(--red)' : pct > 85 ? 'var(--orange)' : 'var(--green)' }} />
          </div>
          <p className="small" style={{ marginTop: 10 }}>
            {st.over
              ? st.blocked ? 'Je zit boven je budgetgrens. De automatiseringen staan stil tot je upgradet.' : `Je zit boven je budgetgrens. Nog ${st.daysLeft} ${st.daysLeft === 1 ? 'dag' : 'dagen'}, daarna stoppen de automatiseringen tot je upgradet.`
              : `Kom je boven je grens, dan heb je ${GRACE_DAYS} dagen om te upgraden. De Optimizer blijft in die tijd gewoon werken.`}
          </p>
        </div>
      )}

      <div className="card" style={{ marginTop: 16, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <form action={openPortal}><input type="hidden" name="upgrade" value="1" /><button className="btn navy" type="submit" disabled={!w?.stripe_subscription_id}>Pakket wijzigen of upgraden</button></form>
        <form action={openPortal}><button className="btn" type="submit">Facturen en betaalgegevens</button></form>
        <form action={openPortal}><button className="btn" type="submit">Abonnement opzeggen</button></form>
        <p className="small" style={{ flexBasis: '100%', margin: 0 }}>Je beheert je abonnement in de beveiligde omgeving van Stripe, onze betaalpartner. Opzeggen gaat in aan het eind van de lopende periode. Wat al betaald is, wordt niet terugbetaald.</p>
      </div>
    </main>
  );
}
