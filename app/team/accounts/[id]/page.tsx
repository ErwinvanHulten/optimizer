import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { eur, num, pct } from '@/lib/format';
import { LiveFeed, Counter, AnalysisRun, type FeedEvent } from '../../../live';
import { Flash, bucketOf, FunnelView } from './shared';
import { actionKeyFor, ACTION_INFO } from '@/lib/methodiek';
import { breakEvenRoas, profitOf } from '@/lib/profit';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const PERIODS: Record<string, { label: string; days: number }> = {
  '1': { label: 'Gisteren', days: 1 }, '7': { label: '7 dagen', days: 7 }, '14': { label: '14 dagen', days: 14 }, '30': { label: '30 dagen', days: 30 }
};

export default async function Overzicht({ params, searchParams }: { params: { id: string }; searchParams: { m?: string; e?: string; p?: string; alle?: string } }) {
  const sb = supabaseServer();
  const pkey = PERIODS[searchParams.p ?? ''] ? searchParams.p! : '30';
  const days = PERIODS[pkey].days;
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const [{ data: a }, { data: daily }, { data: camps }, { data: feed }, { data: monthEv }, { data: open }, { data: runs }, { data: rev }] = await Promise.all([
    sb.from('accounts').select('*').eq('id', params.id).single(),
    sb.from('daily_stats').select('date,cost,conv,value').eq('account_id', params.id).limit(10000),
    sb.from('campaign_stats').select('*').eq('account_id', params.id).order('cost30', { ascending: false }),
    sb.from('events').select('*').eq('account_id', params.id).order('created_at', { ascending: false }).limit(12),
    sb.from('events').select('kind,amount').eq('account_id', params.id).gte('created_at', monthStart.toISOString()).limit(5000),
    sb.from('action_cards').select('detector,fingerprint,change,impact_value,prio').eq('account_id', params.id).eq('status', 'open'),
    sb.from('analyses').select('*').eq('account_id', params.id).order('started_at', { ascending: false }).limit(8),
    sb.from('search_term_reviews').select('cost').eq('account_id', params.id).eq('status', 'open').limit(2000)
  ]);
  if (!a) return null;
  const ecom = a.model === 'ecommerce';
  const marge = a.marge != null ? Number(a.marge) : null;
  const be = breakEvenRoas(a);
  const pf = (v: number, c: number) => profitOf(v, c, a) ?? 0;

  // Periodecijfers uit de dagdata, met vergelijking met de periode ervoor waar die data er is
  const dates = [...new Set((daily ?? []).map((d) => String(d.date)))].sort();
  const cur = new Set(dates.slice(-days));
  const prev = days <= 14 ? new Set(dates.slice(-days * 2, -days)) : null;
  const sum = (set: Set<string>) => (daily ?? []).filter((d) => set.has(String(d.date))).reduce((t, d) => ({ cost: t.cost + Number(d.cost), conv: t.conv + Number(d.conv), value: t.value + Number(d.value) }), { cost: 0, conv: 0, value: 0 });
  const c = sum(cur), pv = prev && prev.size === days ? sum(prev) : null;
  const delta = (now: number, before: number | undefined, goodUp = true) => {
    if (before == null || !before) return null;
    const d = (now - before) / before;
    const good = goodUp ? d >= 0 : d <= 0;
    return <span className={good ? 's-green' : 's-red'} style={{ fontSize: 13, fontWeight: 700 }}>{d >= 0 ? '▲' : '▼'} {Math.abs(Math.round(d * 100))}%</span>;
  };
  const roas = c.cost ? c.value / c.cost : 0, roasPrev = pv && pv.cost ? pv.value / pv.cost : undefined;
  const cpa = c.conv ? c.cost / c.conv : 0, cpaPrev = pv && pv.conv ? pv.cost / pv.conv : undefined;

  const mEv = monthEv ?? [];
  const mChecks = mEv.filter((e) => e.kind === 'analyse' || e.kind === 'check').length;
  const mChanges = mEv.filter((e) => e.kind === 'auto' || e.kind === 'doorgevoerd').length;
  const mBlocked = Math.round(mEv.reduce((t, e) => t + Number(e.amount || 0), 0));

  const cards = open ?? [];
  const inB = (b: string) => cards.filter((x) => bucketOf(x) === b);
  const ngram = cards.find((x) => x.detector === 'ngram_waste');
  const ngramCost = (ngram?.change?.ngrams ?? []).reduce((t: number, g: any) => t + Number(g.cost || 0), 0);
  const todos = inB('todos');
  const todoPot = todos.reduce((t, x) => t + Number(x.impact_value || 0), 0);
  const autoQueued = cards.filter((x) => { const k = actionKeyFor(x); return k && ACTION_INFO[k].tier === 'auto'; }).length;
  const base = `/team/accounts/${a.id}`;
  const allCamps = camps ?? [];
  const showAll = searchParams.alle === '1';
  const cs = showAll ? allCamps : allCamps.filter((x) => String(x.status) === 'ENABLED');
  const hidden = allCamps.length - allCamps.filter((x) => String(x.status) === 'ENABLED').length;

  const basisN = inB('basis').length;
  return (
    <>
      <Flash sp={searchParams} />

      <div className="page-head">
        <div>
          <h1 className="page-title">Overzicht</h1>
          <p className="page-sub">Resultaat van {a.naam} en wat er voor je klaarstaat.</p>
        </div>
        <nav className="seg" aria-label="Periode">
          {Object.entries(PERIODS).map(([k, v]) => <Link key={k} href={`${base}?p=${k}`} className={k === pkey ? 'on' : ''} aria-current={k === pkey ? 'true' : undefined}>{v.label}</Link>)}
        </nav>
      </div>

      {a.last_synced_at && allCamps.filter((x) => String(x.status) === 'ENABLED').length === 0 ? (
        <Link href={`${base}/opzetten`} className="cta-banner">
          <div><strong>Dit account heeft nog geen actieve campagnes</strong><div className="small">Laat Claude vanuit de website een zoekcampagne voorstellen. Jij keurt alles goed, daarna staat hij gepauzeerd klaar.</div></div>
          <span className="btn sm">Campagne opzetten</span>
        </Link>
      ) : !a.basis_done_at && a.last_synced_at && basisN > 0 ? (
        <Link href={`${base}/basis`} className="cta-banner">
          <div><strong>Begin met Basis op orde</strong><div className="small">{basisN} instellingen die vanaf dag 1 goed moeten staan. Eén klik, en je ziet ze afvinken.</div></div>
          <span className="btn sm">Naar Basis op orde</span>
        </Link>
      ) : null}

      <section className="kpis" aria-label={`Resultaat ${PERIODS[pkey].label}`}>
        <div className="kpi"><div className="stat-label">Kosten</div><div className="stat">{eur(c.cost)}</div>{delta(c.cost, pv?.cost)}</div>
        <div className="kpi"><div className="stat-label">Conversies</div><div className="stat">{num(c.conv, 0)}</div>{delta(c.conv, pv?.conv)}</div>
        {ecom ? (
          <>
            <div className="kpi"><div className="stat-label">ROAS{be ? ` · break-even ${num(be)}` : ''}</div><div className="stat" style={{ color: be && roas < be ? 'var(--red)' : be && roas >= be * 1.1 ? 'var(--green)' : undefined }}>{num(roas)}</div>{delta(roas, roasPrev)}</div>
            <div className="kpi"><div className="stat-label">Brutowinst na ads</div><div className="stat" style={{ color: marge && pf(c.value, c.cost) < 0 ? 'var(--red)' : undefined }}>{marge ? eur(pf(c.value, c.cost)) : '–'}</div>{marge && pv ? delta(pf(c.value, c.cost), pf(pv.value, pv.cost)) : <span className="small">{marge ? '' : 'vul de marge in bij Instellingen'}</span>}</div>
          </>
        ) : (
          <>
            <div className="kpi"><div className="stat-label">CPA{a.target_cpa ? ` · target ${eur(Number(a.target_cpa))}` : ''}</div><div className="stat">{c.conv ? eur(cpa) : '–'}</div>{delta(cpa, cpaPrev, false)}</div>
            <div className="kpi"><div className="stat-label">Budget per maand</div><div className="stat">{a.budget_maand ? eur(Number(a.budget_maand)) : '–'}</div></div>
          </>
        )}
      </section>

      <section aria-label="Klaar voor jou">
        <h2 className="sec-title">Klaar voor jou</h2>
        <div className="ready">
          <Link href={`${base}/todos`} className="ready-item">
            <span className="ready-n">{todos.length + basisN || '✓'}</span>
            <span><strong>Taken</strong><span className="small">{todos.length + basisN ? (ecom && todoPot ? `samen ${eur(todoPot)} winst per maand potentieel` : 'wachten op jouw akkoord') : a.last_synced_at ? 'niets open' : 'na de eerste analyse'}</span></span>
          </Link>
          <Link href={`${base}/zoektermen`} className="ready-item">
            <span className={`ready-n ${ngramCost || (rev ?? []).length ? 'hot' : ''}`}>{ngramCost + (rev ?? []).reduce((t, r) => t + Number(r.cost || 0), 0) ? eur(ngramCost + (rev ?? []).reduce((t, r) => t + Number(r.cost || 0), 0)) : '✓'}</span>
            <span><strong>Zoektermen</strong><span className="small">{[(rev ?? []).length ? `${(rev ?? []).length} niet relevant` : '', ngramCost ? `${ngram?.change?.ngrams?.length} woordcombinaties zonder conversie` : ''].filter(Boolean).join(' · ') || 'niets te beoordelen'}</span></span>
          </Link>
          <Link href={`${base}/automatiseringen`} className="ready-item">
            <span className="ready-n">{autoQueued}</span>
            <span><strong>Automatiseringen</strong><span className="small">{!a.automation_enabled ? 'automatisch staat uit' : autoQueued ? 'staan in de wachtrij' : 'niets in de wachtrij'}</span></span>
          </Link>
        </div>
      </section>

      {ecom && <FunnelView f={a.funnel} accountId={a.id} />}

      <section className="two-col">
        <div className="col-main">
          <AnalysisRun accountId={a.id} initial={(runs ?? [])[0] ?? null} history={(runs ?? []) as any[]} />
          <LiveFeed initial={(feed ?? []) as FeedEvent[]} accountId={a.id} max={10} />
        </div>
        <aside className="col-side">
          <div className="card month">
            <h2 className="sec-title" style={{ margin: 0 }}>Deze maand</h2>
            <div className="month-row"><span className="small">Checks uitgevoerd</span><strong><Counter value={mChecks} accountId={a.id} liveKinds={['analyse', 'check']} /></strong></div>
            <div className="month-row"><span className="small">Wijzigingen doorgevoerd</span><strong><Counter value={mChanges} accountId={a.id} liveKinds={['auto', 'doorgevoerd']} /></strong></div>
            <div className="month-row"><span className="small">Verspilling geblokkeerd</span><strong className="accent"><Counter value={mBlocked} prefix="€ " accountId={a.id} liveKinds={['auto', 'doorgevoerd']} amount /></strong></div>
          </div>
        </aside>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row between">
          <h2 className="sec-title" style={{ margin: 0 }}>{showAll ? 'Alle campagnes' : 'Actieve campagnes'} <span className="small">laatste 30 dagen</span></h2>
          {hidden > 0 && <Link href={showAll ? `${base}?p=${pkey}` : `${base}?p=${pkey}&alle=1`} className="small">{showAll ? 'Alleen actieve tonen' : `Toon ook ${hidden} gepauzeerde`}</Link>}
        </div>
        <div className="scroll">
          <table className="t">
            <thead><tr>
              <th scope="col" style={{ width: '30%' }}>Campagne</th><th scope="col" style={{ width: '12%' }}>Kosten</th><th scope="col" style={{ width: '10%' }}>Conv.</th>
              <th scope="col" style={{ width: '12%' }}>{ecom ? 'ROAS' : 'CPA'}</th>{ecom && be && <th scope="col" style={{ width: '12%' }}>Winst</th>}<th scope="col" style={{ width: '14%' }}>Target</th><th scope="col" style={{ width: '12%' }}>Budget / dag</th><th scope="col" style={{ width: '10%' }}>IS verloren budget</th>
            </tr></thead>
            <tbody>
              {cs.length === 0 && <tr><td colSpan={ecom && be ? 8 : 7} className="small">Nog geen data. Klik op Nu analyseren.</td></tr>}
              {cs.map((x) => (
                <tr key={x.campaign_id}>
                  <th scope="row" style={{ fontWeight: 400 }}><strong>{x.name}</strong><div className="small">{String(x.channel).toLowerCase()} · {String(x.status).toLowerCase()}{String(x.bidding_status ?? '').includes('LEARNING') ? ' · leerfase' : ''}</div></th>
                  <td>{eur(Number(x.cost30))}</td>
                  <td>{num(Number(x.conv30), 0)}</td>
                  <td className={ecom && be && Number(x.cost30) > 0 ? (Number(x.value30) / Number(x.cost30) < be ? 's-red' : Number(x.value30) / Number(x.cost30) >= be * 1.1 ? 's-green' : '') : ''}>{ecom ? num(Number(x.cost30) ? Number(x.value30) / Number(x.cost30) : 0) : (Number(x.conv30) ? eur(Number(x.cost30) / Number(x.conv30)) : '–')}</td>
                  {ecom && be && <td><strong className={pf(Number(x.value30), Number(x.cost30)) < 0 ? 's-red' : ''}>{eur(pf(Number(x.value30), Number(x.cost30)))}</strong></td>}
                  <td>{x.target_roas ? `tROAS ${pct(Number(x.target_roas))}` : x.target_cpa ? `tCPA ${eur(Number(x.target_cpa))}` : String(x.bidding).toLowerCase().replace(/_/g, ' ')}</td>
                  <td>{eur(Number(x.budget_daily))}</td>
                  <td>{x.budget_lost_is != null ? pct(Number(x.budget_lost_is)) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
