import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTeam } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { fmtCid, dateNl } from '@/lib/format';
import { TeamHeader, scoreClass } from '../../../components';
import { analyseNow, checkLink } from '../../actions';
import { PulseStatus } from '../../../live';
import { Tabs, AnalyseButton } from './ui';
import { bucketOf } from './shared';
import { actionKeyFor, ACTION_INFO } from '@/lib/methodiek';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export default async function AccountLayout({ children, params }: { children: React.ReactNode; params: { id: string } }) {
  await requireTeam();
  const sb = supabaseServer();
  const [{ data: a }, { data: open }, { data: prefs }] = await Promise.all([
    sb.from('accounts').select('*').eq('id', params.id).single(),
    sb.from('action_cards').select('detector,fingerprint,change').eq('account_id', params.id).eq('status', 'open'),
    sb.from('account_automation').select('action_key,enabled').eq('account_id', params.id)
  ]);
  if (!a) notFound();
  const cards = open ?? [];
  const disabled = new Set((prefs ?? []).filter((p) => !p.enabled).map((p) => p.action_key));
  const n = (b: string) => cards.filter((c) => bucketOf(c) === b).length;
  const basisOpen = n('basis') + (a.last_synced_at && !a.starter_done_at && ((a.starter_review as any[]) ?? []).length ? 1 : 0);
  const ngram = cards.find((c) => c.detector === 'ngram_waste');
  const queued = cards.filter((c) => { const k = actionKeyFor(c); return !!k && ACTION_INFO[k].tier === 'auto' && !disabled.has(k); }).length;
  const partial = a.last_error?.startsWith('Deel van');

  return (
    <>
      <TeamHeader active="account" />
      <main className="wrap">
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <div>
            <Link href="/team" style={{ fontSize: 14, textDecoration: 'none' }}>← Alle klanten</Link>
            <h1 className="h1" style={{ margin: '8px 0 4px' }}>{a.naam}</h1>
            <p className="small" style={{ margin: 0 }}>
              {a.model === 'ecommerce' ? 'E-commerce' : 'Leadgen'} · {a.bron} · Google Ads {fmtCid(a.customer_id)}
              {a.last_synced_at && <> · geanalyseerd {dateNl(a.last_synced_at)}</>}
            </p>
          </div>
          <div className="row">
            {a.status === 'pending' && (
              <form action={checkLink}><input type="hidden" name="id" value={a.id} /><button className="btn ghost" type="submit">Status uitnodiging controleren</button></form>
            )}
            <AnalyseButton id={a.id} action={analyseNow} />
            <div className="card" style={{ padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="small">Accountscore</span>
              <span className={scoreClass(a.score)} style={{ fontSize: 28, fontWeight: 700 }}>{a.score ?? '–'}</span>
            </div>
          </div>
        </div>

        {a.status === 'pending' && <div className="alert info">Wacht op akkoord van de klant. Zodra de uitnodiging is geaccepteerd, neemt de nachtrun het account mee.</div>}
        {a.last_error && !partial && <div className="alert err">Laatste analyse gaf een fout: {a.last_error}</div>}
        {a.last_error && partial && <details className="alert info"><summary style={{ cursor: 'pointer' }}>Een paar checks konden niet draaien voor dit account</summary><p style={{ margin: '8px 0 0', fontSize: 13 }}>{a.last_error}</p></details>}

        <PulseStatus status={a.pulse_status} text={a.pulse_text} lastPulse={a.last_pulse_at} lastSync={a.last_synced_at} accountId={a.id} />

        <Tabs id={a.id} counts={{
          basis: a.last_synced_at ? (basisOpen || '✓') : null,
          todos: n('todos'),
          zoektermen: ngram ? (ngram.change?.ngrams?.length ?? 0) : 0,
          automatiseringen: queued
        }} />

        {children}
      </main>
    </>
  );
}
