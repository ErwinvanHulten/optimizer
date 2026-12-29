import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTeam } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { fmtCid, dateNl } from '@/lib/format';
import { scoreClass } from '../../../components';
import { analyseNow, checkLink } from '../../actions';
import { PulseStatus } from '../../../live';
import { SubNav } from '../../../shell';
import { AnalyseButton } from './ui';
import { bucketOf } from './shared';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export default async function AccountLayout({ children, params }: { children: React.ReactNode; params: { id: string } }) {
  await requireTeam();
  const sb = supabaseServer();
  const [{ data: a }, { data: open }] = await Promise.all([
    sb.from('accounts').select('*').eq('id', params.id).single(),
    sb.from('action_cards').select('detector,fingerprint,change').eq('account_id', params.id).eq('status', 'open')
  ]);
  if (!a) notFound();
  const cards = open ?? [];
  const n = (b: string) => cards.filter((c) => bucketOf(c) === b).length;
  const basisOpen = n('basis') + (a.last_synced_at && !a.starter_done_at && ((a.starter_review as any[]) ?? []).length ? 1 : 0);
  const partial = a.last_error?.startsWith('Deel van');
  const warn = a.pulse_status === 'let_op' && a.pulse_text;

  return (
    <>
      <header className="topbar">
        <div className="topbar-id">
          <nav className="crumbs" aria-label="Kruimelpad"><Link href="/team">Klanten</Link><span aria-hidden="true">/</span><span>{a.naam}</span></nav>
          <div className="topbar-meta">
            {a.model === 'ecommerce' ? 'E-commerce' : 'Leadgen'} · {a.bron === 'extern' ? 'Extern' : 'Intern'} · {fmtCid(a.customer_id)}
            {a.last_synced_at && <> · analyse {dateNl(a.last_synced_at)}</>}
          </div>
        </div>
        <div className="topbar-actions">
          <PulseStatus status={a.pulse_status} text={a.pulse_text} lastPulse={a.last_pulse_at} lastSync={a.last_synced_at} accountId={a.id} />
          <div className="score-chip" title="Accountscore: 100 min de open punten, zwaarder voor kritieke punten">
            <span>Score</span><strong className={scoreClass(a.score)}>{a.score ?? '–'}</strong>
          </div>
          {a.status === 'pending'
            ? <form action={checkLink}><input type="hidden" name="id" value={a.id} /><button className="btn ghost sm" type="submit">Uitnodiging controleren</button></form>
            : <AnalyseButton id={a.id} action={analyseNow} />}
        </div>
      </header>

      <main className="page">
        {(a.status === 'pending' || (a.last_error && !partial) || partial || warn) && (
          <section className="notices" aria-label="Meldingen">
            {a.status === 'pending' && <div className="notice info">Wacht op akkoord van de klant. Zodra de uitnodiging is geaccepteerd, neemt de nachtanalyse het account mee.</div>}
            {warn && <div className="notice warn"><strong>Let op uit de uurcheck.</strong> {a.pulse_text}</div>}
            {a.last_error && !partial && <div className="notice err"><strong>Laatste analyse gaf een fout.</strong> {a.last_error}</div>}
            {partial && <details className="notice info"><summary>Een paar checks konden niet draaien voor dit account</summary><p>{a.last_error}</p></details>}
          </section>
        )}
        <SubNav id={a.id} counts={{ basis: a.last_synced_at ? (basisOpen || '✓') : null, todos: n('todos') }} />
        {children}
      </main>
    </>
  );
}
