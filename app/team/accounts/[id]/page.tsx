import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { eur, num, pct } from '@/lib/format';
import { LiveFeed, Counter, AnalysisRun, type FeedEvent } from '../../../live';
import { Flash, bucketOf, FunnelView } from './shared';
import { actionKeyFor, ACTION_INFO } from '@/lib/methodiek';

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
  const [{ data: a }, { data: daily }, { data: camps }, { data: feed }, { data: monthEv }, { data: open }, { data: runs }] = await Promise.all([
    sb.from('accounts').select('*').eq('id', params.id).single(),
    sb.from('daily_stats').select('date,cost,conv,value').eq('account_id', params.id).limit(10000),
    sb.from('campaign_stats').select('*').eq('account_id', params.id).order('cost30', { ascending: false }),
    sb.from('events').select('*').eq('account_id', params.id).order('created_at', { ascending: false }).limit(12),
    sb.from('events').select('kind,amount').eq('account_id', params.id).gte('created_at', monthStart.toISOString()).limit(5000),
    sb.from('action_cards').select('detector,fingerprint,change,impact_value,prio').eq('account_id', params.id).eq('status', 'open'),
    sb.from('analyses').select('*').eq('account_id', params.id).order('started_at', { ascending: false }).limit(8)
  ]);
  if (!a) return null;
  const ecom = a.model === 'ecommerce';
  const marge = a.marge != null ? Number(a.marge) : null;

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

  return (
    <>
      <Flash sp={searchParams} />

      <AnalysisRun accountId={a.id} initial={(runs ?? [])[0] ?? null} history={(runs ?? []) as any[]} />

      {!a.basis_done_at && a.last_synced_at && inB('basis').length > 0 && (
        <Link href={`${base}/basis`} className="cta-banner">
          <div><strong>Start met Basis op orde</strong><div className="small">{inB('basis').length} instellingen die vanaf dag 1 goed moeten staan. Eén klik, en je ziet ze afvinken.</div></div>
          <span className="btn">Naar Basis op orde →</span>
        </Link>
      )}

      {a.last_synced_at && allCamps.filter((x) => String(x.status) === 'ENABLED').length === 0 && (
        <Link href={`${base}/opzetten`} className="cta-banner">
          <div><strong>Dit account heeft nog geen actieve campagnes</strong><div className="small">Laat Claude vanuit de website een zoekcampagne voorstellen. Jij keurt alles goed, daarna staat hij gepauzeerd klaar.</div></div>
          <span className="btn">Campagne opzetten →</span>
        </Link>
      )}

      <nav className="seg" aria-label="Periode">
        {Object.entries(PERIODS).map(([k, v]) => <Link key={k} href={`${base}?p=${k}`} className={k === pkey ? 'on' : ''} aria-current={k === pkey ? 'true' : undefined}>{v.label}</Link>)}
      </nav>

      <section className="grid g4" aria-label={`Resultaat ${PERIODS[pkey].label}`}>
        <div className="card kpi"><div className="stat-label">Kosten</div><div className="stat">{eur(c.cost)}</div>{delta(c.cost, pv?.cost)}</div>
        <div className="card kpi"><div className="stat-label">Conversies</div><div className="stat">{num(c.conv, 0)}</div>{delta(c.conv, pv?.conv)}</div>
        {ecom ? (
          <>
            <div className="card kpi"><div className="stat-label">ROAS{marge ? ` · break even ${num(1 / marge)}` : ''}</div><div className="stat" style={{ color: marge && roas < 1 / marge ? 'var(--red)' : undefined }}>{num(roas)}</div>{delta(roas, roasPrev)}</div>
            <div className="card kpi"><div className="stat-label">Brutowinst na ads</div><div className="stat">{marge ? eur(c.value * marge - c.cost) : '–'}</div>{marge && pv ? delta(c.value * marge - c.cost, pv.value * marge - pv.cost) : <span className="small">{marge ? '' : 'vul de marge in bij Instellingen'}</span>}</div>
          </>
        ) : (
          <>
            <div className="card kpi"><div className="stat-label">CPA{a.target_cpa ? ` · target ${eur(Number(a.target_cpa))}` : ''}</div><div className="stat">{c.conv ? eur(cpa) : '–'}</div>{delta(cpa, cpaPrev, false)}</div>
            <div className="card kpi"><div className="stat-label">Budget per maand</div><div className="stat">{a.budget_maand ? eur(Number(a.budget_maand)) : '–'}</div></div>
          </>
        )}
      </section>

      {ecom && <FunnelView f={a.funnel} />}

      <section className="grid g4" aria-label="Wat er klaarstaat">
        <Link href={`${base}/basis`} className="card tile"><div className="stat-label">Basis op orde</div><div className="stat">{inB('basis').length ? inB('basis').length : '✓'}</div><div className="small">{inB('basis').length ? 'instellingen te doen' : a.last_synced_at ? 'alles staat goed' : 'na eerste analyse'}</div></Link>
        <Link href={`${base}/todos`} className="card tile"><div className="stat-label">To-do's</div><div className="stat">{todos.length}</div><div className="small">{ecom && todoPot ? `samen ${eur(todoPot)} winst / mnd potentieel` : 'wachten op jouw akkoord'}</div></Link>
        <Link href={`${base}/zoektermen`} className="card tile"><div className="stat-label">Zoektermen</div><div className="stat" style={{ color: ngramCost ? 'var(--orange)' : undefined }}>{ngramCost ? eur(ngramCost) : '✓'}</div><div className="small">{ngramCost ? `verspild aan ${ngram?.change?.ngrams?.length} woordcombinaties` : 'geen verspilling boven de drempel'}</div></Link>
        <Link href={`${base}/automatiseringen`} className="card tile"><div className="stat-label">Automatiseringen</div><div className="stat">{autoQueued}</div><div className="small">{a.automation_enabled ? 'gepland voor vannacht' : 'automatisch staat uit'}</div></Link>
      </section>

      <section className="row" style={{ alignItems: 'stretch', gap: 16 }}>
        <div className="card dark" style={{ flex: '1 1 280px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="stat-label">Deze maand voor {a.naam}</div>
          <div><div className="stat"><Counter value={mChecks} accountId={a.id} liveKinds={['analyse', 'check']} /></div><div className="small" style={{ color: '#c9cfdb' }}>checks uitgevoerd</div></div>
          <div><div className="stat"><Counter value={mChanges} accountId={a.id} liveKinds={['auto', 'doorgevoerd']} /></div><div className="small" style={{ color: '#c9cfdb' }}>wijzigingen doorgevoerd</div></div>
          <div><div className="stat" style={{ color: 'var(--orange)' }}><Counter value={mBlocked} prefix="€ " accountId={a.id} liveKinds={['auto', 'doorgevoerd']} amount /></div><div className="small" style={{ color: '#c9cfdb' }}>verspilling geblokkeerd</div></div>
        </div>
        <div style={{ flex: '999 1 520px', minWidth: 0 }}>
          <LiveFeed initial={(feed ?? []) as FeedEvent[]} accountId={a.id} max={12} />
        </div>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row between">
          <h2 style={{ fontSize: 18 }}>{showAll ? 'Alle campagnes' : 'Actieve campagnes'}, laatste 30 dagen</h2>
          {hidden > 0 && <Link href={showAll ? `${base}?p=${pkey}` : `${base}?p=${pkey}&alle=1`} className="small">{showAll ? 'Alleen actieve tonen' : `Toon ook ${hidden} gepauzeerde`}</Link>}
        </div>
        <div className="scroll">
          <table className="t">
            <thead><tr>
              <th scope="col" style={{ width: '30%' }}>Campagne</th><th scope="col" style={{ width: '12%' }}>Kosten</th><th scope="col" style={{ width: '10%' }}>Conv.</th>
              <th scope="col" style={{ width: '12%' }}>{ecom ? 'ROAS' : 'CPA'}</th><th scope="col" style={{ width: '14%' }}>Target</th><th scope="col" style={{ width: '12%' }}>Budget / dag</th><th scope="col" style={{ width: '10%' }}>IS verloren budget</th>
            </tr></thead>
            <tbody>
              {cs.length === 0 && <tr><td colSpan={7} className="small">Nog geen data. Klik op Nu analyseren.</td></tr>}
              {cs.map((x) => (
                <tr key={x.campaign_id}>
                  <th scope="row" style={{ fontWeight: 400 }}><strong>{x.name}</strong><div className="small">{String(x.channel).toLowerCase()} · {String(x.status).toLowerCase()}{String(x.bidding_status ?? '').includes('LEARNING') ? ' · leerfase' : ''}</div></th>
                  <td>{eur(Number(x.cost30))}</td>
                  <td>{num(Number(x.conv30), 0)}</td>
                  <td>{ecom ? num(Number(x.cost30) ? Number(x.value30) / Number(x.cost30) : 0) : (Number(x.conv30) ? eur(Number(x.cost30) / Number(x.conv30)) : '–')}</td>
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
