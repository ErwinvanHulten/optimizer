import { redirect } from 'next/navigation';
import { requireTeam, currentWorkspace, usable } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { Logo, APP_NAME } from '../components';
import { Pricing, type PricePlan } from '../pricing';

export const dynamic = 'force-dynamic';

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'erwin@brandness.nl';

// Startpunt voor een nieuwe omgeving: abonnement kiezen en afrekenen
export default async function Start({ searchParams }: { searchParams: { checkout?: string; e?: string } }) {
  const me = await requireTeam();
  const ws = await currentWorkspace();
  if (usable(ws)) redirect('/team');
  const status = ws?.status ?? 'nieuw';
  const { data: plans } = await supabaseAdmin().from('plans')
    .select('id,naam,ondertitel,budget_limit,price_month,price_year_month,features,highlight,op_maat')
    .eq('active', true).order('sort').order('price_month');
  const first = me.naam ? me.naam.split(' ')[0] : '';
  const waiting = searchParams.checkout === 'ok';

  return (
    <main style={{ minHeight: '100vh', padding: '40px 24px 64px' }}>
      {waiting && <meta httpEquiv="refresh" content="3" />}
      <div style={{ maxWidth: 1160, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 24, alignItems: 'center' }}>
        <div className="row" style={{ gap: 10, width: '100%', justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 10 }}><Logo dark /><span className="badge-app" style={{ marginLeft: 0 }}>{APP_NAME}</span></div>
          <form action="/auth/signout" method="post"><button className="btn sm" type="submit">Uitloggen</button></form>
        </div>

        {waiting ? (
          <div className="card" style={{ maxWidth: 520, padding: 32, textAlign: 'center' }}>
            <h1 style={{ fontSize: 24 }}>Bedankt, je betaling wordt verwerkt</h1>
            <p>Dit duurt meestal een paar seconden. Deze pagina ververst vanzelf en brengt je daarna naar je omgeving.</p>
          </div>
        ) : (
          <>
            <div style={{ textAlign: 'center', maxWidth: 680 }}>
              <h1 style={{ fontSize: 34, marginBottom: 8 }}>
                {status === 'opgezegd' ? 'Start je abonnement opnieuw' : `Welkom${first ? `, ${first}` : ''}. Kies je pakket.`}
              </h1>
              <p style={{ color: 'var(--muted)' }}>
                {status === 'opgezegd'
                  ? 'Je abonnement loopt niet meer, daarom staat de Optimizer stil. Je gegevens zijn bewaard. Kies een pakket om verder te gaan.'
                  : `Je omgeving ${ws?.naam ?? ''} staat klaar. Na het afrekenen koppel je je Google Ads account en zetten we samen de basis goed. Je kiest het pakket dat past bij je advertentiebudget per maand.`}
              </p>
            </div>
            {status === 'geblokkeerd' && <div className="alert err">Je omgeving is tijdelijk geblokkeerd. Neem contact met ons op via {CONTACT}.</div>}
            {searchParams.checkout === 'cancel' && <div className="alert">Je hebt het afrekenen afgebroken. Er is niets afgeschreven.</div>}
            {searchParams.e && <div className="alert err">{searchParams.e}</div>}
            {status !== 'geblokkeerd' && ((plans ?? []).length
              ? <Pricing plans={(plans ?? []) as PricePlan[]} contact={CONTACT} />
              : <div className="alert">Er zijn nog geen pakketten beschikbaar. We laten het je weten zodra je kunt starten.</div>)}
          </>
        )}
      </div>
    </main>
  );
}
