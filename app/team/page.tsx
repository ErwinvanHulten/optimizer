import Link from 'next/link';
import { requireTeam, currentWorkspace, isStaff } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { eur, num, dateNl } from '@/lib/format';
import { TeamHeader, scoreClass } from '../components';
import { getStatus } from '@/lib/google-connection';
import { LiveFeed, Counter, type FeedEvent } from '../live';
import { breakEvenRoas, rendementOf } from '@/lib/profit';

export const dynamic = 'force-dynamic';

const PRIO: Record<string, number> = { kritiek: 0, hoog: 1, middel: 2, laag: 3 };

export default async function TeamOverview() {
  const me = await requireTeam();
  const ws = await currentWorkspace();
  const sb = supabaseServer();
  const { data: wsAccs } = await sb.from('accounts').select('id').eq('workspace_id', ws?.id ?? '');
  const ids = (wsAccs ?? []).map((a) => a.id);
  const inWs = ids.length ? ids : ['00000000-0000-0000-0000-000000000000'];
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);

  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const [{ data: accounts }, { data: cards }, { data: stats }, { data: applied }, { data: lastRun }, { data: feed }, { data: todayEv }, { data: monthEv }] = await Promise.all([
    sb.from('accounts').select('*').eq('workspace_id', ws?.id ?? '').order('naam'),
    sb.from('action_cards').select('id,account_id,prio,title,impact_value,created_at').eq('status', 'open').in('account_id', inWs),
    sb.from('campaign_stats').select('account_id,cost30,conv30,value30').in('account_id', inWs),
    sb.from('changelog').select('id').gte('applied_at', monthStart.toISOString()).in('account_id', inWs),
    sb.from('runs').select('finished_at,accounts_done').order('started_at', { ascending: false }).limit(1),
    sb.from('events').select('*').neq('kind', 'check').in('account_id', inWs).order('created_at', { ascending: false }).limit(14),
    sb.from('events').select('kind').gte('created_at', dayStart.toISOString()).in('account_id', inWs).limit(5000),
    sb.from('events').select('amount').gte('created_at', monthStart.toISOString()).in('account_id', inWs).not('amount', 'is', null).limit(5000)
  ]);
  const cnt = (kinds: string[]) => (todayEv ?? []).filter((e) => kinds.includes(e.kind)).length;
  const blockedMonth = Math.round((monthEv ?? []).reduce((t, e) => t + Number(e.amount || 0), 0));

  const gstatus = await getStatus();
  const accs = accounts ?? [];
  const open = cards ?? [];
  const byAcc = new Map<string, typeof open>();
  open.forEach((c) => byAcc.set(c.account_id, [...(byAcc.get(c.account_id) ?? []), c]));
  const totals = new Map<string, { cost: number; conv: number; value: number }>();
  (stats ?? []).forEach((s) => {
    const t = totals.get(s.account_id) ?? { cost: 0, conv: 0, value: 0 };
    t.cost += Number(s.cost30); t.conv += Number(s.conv30); t.value += Number(s.value30);
    totals.set(s.account_id, t);
  });

  const rows = accs.map((a) => {
    const list = (byAcc.get(a.id) ?? []).sort((x, y) => PRIO[x.prio] - PRIO[y.prio] || Number(y.impact_value) - Number(x.impact_value));
    const pot = list.reduce((s, c) => s + Number(c.impact_value || 0), 0);
    const t = totals.get(a.id);
    return { a, list, pot, t };
  }).sort((x, y) => {
    const px = x.list[0] ? PRIO[x.list[0].prio] : 9, py = y.list[0] ? PRIO[y.list[0].prio] : 9;
    return px - py || y.pot - x.pot;
  });

  const kritiek = open.filter((c) => c.prio === 'kritiek').length;
  const potTotal = rows.reduce((s, r) => s + (r.a.model === 'ecommerce' ? r.pot : 0), 0);
  const intern = accs.filter((a) => a.bron === 'intern').length;
  const recent = open.filter((c) => Date.now() - new Date(c.created_at).getTime() < 36 * 3600 * 1000 && (c.prio === 'kritiek' || c.prio === 'hoog')).slice(0, 6);
  const naamOf = (id: string) => accs.find((a) => a.id === id)?.naam ?? '';
  const run = lastRun?.[0];
  const names = Object.fromEntries(accs.map((a) => [a.id, a.naam]));
  const active = accs.filter((a) => a.status === 'active');
  const watched = active.filter((a) => a.last_pulse_at);
  const letOp = watched.filter((a) => a.pulse_status === 'let_op');
  const lastPulse = watched.map((a) => a.last_pulse_at as string).sort().pop();

  return (
    <>
      <TeamHeader active="overzicht" />
      <main className="wrap">
        <div>
          <p className="eyebrow">{run?.finished_at ? `Laatste run ${dateNl(run.finished_at)} · ${run.accounts_done} accounts` : 'Nog geen nachtrun gedraaid'}</p>
          <h1 className="h1">Goedemorgen{me.naam ? ` ${me.naam}` : ''}, er liggen {open.length} acties klaar</h1>
        </div>

        {!gstatus.connected && (
          <div className="alert err">
            {gstatus.last_error ? 'De Google Ads koppeling werkt niet meer.' : 'Google Ads is nog niet gekoppeld.'}{' '}
            <Link href="/team/instellingen" style={{ fontWeight: 700 }}>Ga naar Instellingen</Link>
          </div>
        )}

        <section className="card dark live-band" aria-label="Vandaag">
          <div className="row" style={{ gap: 10 }}>
            <span className="pulse" aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: '#4cc38a', animation: 'pulse 1.8s infinite' }} />
            <strong>{active.length ? `${active.length} accounts worden bewaakt` : 'Nog geen accounts bewaakt'}</strong>
            {lastPulse && <span style={{ color: '#c9cfdb', fontSize: 14 }}>
              Uurcheck {new Date(lastPulse).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })} · {watched.length - letOp.length} op koers{letOp.length ? ` · ` : ''}
              {letOp.length > 0 && <span style={{ color: 'var(--orange)', fontWeight: 700 }}>{letOp.length} let op</span>}
            </span>}
          </div>
          <div className="grid g4" style={{ marginTop: 16 }}>
            <div><div className="stat-label">Checks vandaag</div><div className="stat"><Counter value={cnt(['analyse', 'check'])} liveKinds={['analyse', 'check']} /></div></div>
            <div><div className="stat-label">Kansen gevonden vandaag</div><div className="stat"><Counter value={cnt(['gevonden'])} liveKinds={['gevonden']} /></div></div>
            <div><div className="stat-label">Wijzigingen doorgevoerd vandaag</div><div className="stat"><Counter value={cnt(['auto', 'doorgevoerd'])} liveKinds={['auto', 'doorgevoerd']} /></div></div>
            <div><div className="stat-label">Verspilling geblokkeerd deze maand</div><div className="stat" style={{ color: 'var(--orange)' }}><Counter value={blockedMonth} prefix="€ " liveKinds={['auto', 'doorgevoerd']} amount /></div><div className="small" style={{ color: '#c9cfdb' }}>30 dagen kosten van uitgesloten zoekcombinaties</div></div>
          </div>
        </section>

        <section className="grid g4" aria-label="Kerncijfers">
          <div className="card"><div className="stat-label">Accounts in de motor</div><div className="stat">{accs.length}</div><div className="small">{intern} intern · {accs.length - intern} extern</div></div>
          <div className="card"><div className="stat-label">Open acties</div><div className="stat">{open.length}</div><div className="small">{kritiek} kritiek</div></div>
          <div className="card"><div className="stat-label">Potentiële extra brutowinst</div><div className="stat" style={{ color: '#b07a17' }}>{eur(potTotal)} <span style={{ fontSize: 15, color: 'var(--muted)' }}>/ mnd</span></div><div className="small">e-commerce, berekend op marge per klant</div></div>
          <div className="card"><div className="stat-label">Doorgevoerd deze maand</div><div className="stat s-green">{applied?.length ?? 0}</div><div className="small">gemeten na 14 dagen</div></div>
        </section>

        <section className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
          <div style={{ flex: '999 1 680px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ fontSize: 20 }}>Klanten op prioriteit</h2>
            {rows.length === 0 ? (
              <div className="card">Nog geen accounts. {isStaff(me) ? <Link href="/team/accounts/new">Voeg je eerste account toe</Link> : 'Je Google Ads account koppel je straks in een paar stappen'}.</div>
            ) : (
              <div className="scroll">
                <table className="t">
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: '24%' }}>Klant</th>
                      <th scope="col" style={{ width: '10%' }}>Bron</th>
                      <th scope="col" style={{ width: '8%' }}>Staat</th>
                      <th scope="col" style={{ width: '8%' }}>Acties</th>
                      <th scope="col" style={{ width: '26%' }}>Hoogste prioriteit</th>
                      <th scope="col" style={{ width: '13%' }}>30 dagen</th>
                      <th scope="col" style={{ width: '11%' }}>Potentieel</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ a, list, pot, t }) => {
                      const be = breakEvenRoas(a);
                      const rend = t ? rendementOf(t, a) : null;
                      const perf = !t ? '–' : a.model === 'ecommerce'
                        ? `ROAS ${num(t.cost ? t.value / t.cost : 0)}${be ? ` / ${num(be)}` : ''}`
                        : `CPA ${t.conv ? eur(t.cost / t.conv) : '–'}${a.target_cpa ? ` / ${eur(Number(a.target_cpa))}` : ''}`;
                      return (
                        <tr key={a.id}>
                          <th scope="row">
                            <Link href={`/team/accounts/${a.id}`} style={{ fontWeight: 700 }}>{a.naam}</Link>
                            <div className="small" style={{ fontWeight: 400 }}>{a.model === 'ecommerce' ? 'E-commerce' : 'Leadgen'}
                              {a.status === 'pending' && <> · <span className="s-amber">wacht op akkoord</span></>}
                              {a.status === 'refused' && <> · <span className="s-red">uitnodiging geweigerd</span></>}
                              {a.last_error && !String(a.last_error).startsWith('Deel van') && <> · <span className="s-red">sync fout</span></>}
                            </div>
                          </th>
                          <td><span className={`pill ${a.bron === 'extern' ? 'ext' : ''}`}>{a.bron === 'extern' ? 'Extern' : 'Intern'}</span></td>
                          <td><strong className={scoreClass(a.score)}>{a.score ?? '–'}</strong></td>
                          <td>{list.length}</td>
                          <td>{list[0] ? <><span className={`pill ${list[0].prio}`} style={{ marginRight: 6 }}>{list[0].prio}</span>{list[0].title}</> : <span className="small">Geen open acties</span>}</td>
                          <td>{perf}{rend && rend.status !== 'onbekend' && <div><span className={`rend-mini ${rend.status}`}>{rend.label}</span></div>}{a.model === 'ecommerce' && !a.marge && <div className="small s-amber">marge ontbreekt</div>}</td>
                          <td><strong>{a.model === 'ecommerce' ? eur(pot) : '–'}</strong></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <aside style={{ flex: '1 1 340px', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <LiveFeed initial={(feed ?? []) as FeedEvent[]} names={names} hideChecks max={14} />
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h2 style={{ fontSize: 18 }}>Nieuw gevonden</h2>
              {recent.length === 0 && <span className="small">Geen nieuwe kritieke of hoge acties in de laatste 36 uur.</span>}
              {recent.map((c) => (
                <div key={c.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: c.prio === 'kritiek' ? 'var(--red)' : 'var(--orange)', marginTop: 5, flex: 'none' }} />
                  <Link href={`/team/accounts/${c.account_id}#kaarten`} style={{ fontSize: 14, lineHeight: 1.45, textDecoration: 'none' }}><strong>{naamOf(c.account_id)}</strong><br />{c.title}</Link>
                </div>
              ))}
            </div>
          </aside>
        </section>
      </main>
    </>
  );
}
