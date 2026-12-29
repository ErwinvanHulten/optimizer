import { redirect } from 'next/navigation';
import { requireTeam, currentWorkspace, usable } from '@/lib/auth';
import { AuthCard } from '../auth-card';

export const dynamic = 'force-dynamic';

// Startpunt voor een nieuwe omgeving. In fase B komt hier de keuze van het abonnement.
export default async function Start() {
  const me = await requireTeam();
  const ws = await currentWorkspace();
  if (usable(ws)) redirect('/team');
  const status = ws?.status ?? 'nieuw';
  const title = status === 'opgezegd' ? 'Je abonnement is beëindigd' : status === 'geblokkeerd' ? 'Je omgeving is tijdelijk geblokkeerd' : `Welkom${me.naam ? `, ${me.naam.split(' ')[0]}` : ''}`;
  return (
    <AuthCard title={title}>
      {status === 'nieuw' && <>
        <p>Je omgeving <strong>{ws?.naam ?? ''}</strong> staat klaar. De volgende stap is een abonnement kiezen. Daarna koppel je je Google Ads account en zetten we samen de basis goed.</p>
        <div className="alert">Abonnementen zijn binnenkort beschikbaar. We laten het je weten zodra je kunt starten.</div>
      </>}
      {status === 'opgezegd' && <p>Je abonnement loopt niet meer, daarom staat de Optimizer stil. Je gegevens zijn bewaard. Wil je weer starten? Neem contact met ons op.</p>}
      {status === 'geblokkeerd' && <p>Neem contact met ons op via erwin@brandness.nl, dan zoeken we het samen uit.</p>}
      <form action="/auth/signout" method="post"><button className="btn" type="submit">Uitloggen</button></form>
    </AuthCard>
  );
}
