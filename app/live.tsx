'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase/browser';
import { useTransition } from 'react';
import { pulseNowInline, setStopInline } from './team/actions';

export type FeedEvent = { id: number; account_id: string; kind: string; title: string; detail: string | null; amount: number | null; created_at: string; meta?: any };

const KIND: Record<string, { label: string; color: string }> = {
  analyse: { label: 'Analyse', color: '#5b8def' },
  check: { label: 'Uurcheck', color: '#8a94a8' },
  gevonden: { label: 'Kans gevonden', color: '#e8b04a' },
  auto: { label: 'Automatisch', color: '#1f7a4d' },
  doorgevoerd: { label: 'Doorgevoerd', color: '#1f7a4d' },
  teruggedraaid: { label: 'Teruggedraaid', color: '#9a6a12' },
  meting: { label: 'Meting', color: '#7b5bd6' },
  alert: { label: 'Let op', color: '#b3261e' }
};

function ago(iso: string, now: number) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'zojuist';
  if (s < 3600) return `${Math.floor(s / 60)} min geleden`;
  if (s < 86400) return `${Math.floor(s / 3600)} uur geleden`;
  return new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) + ' ' + new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
}

export function LiveFeed({ initial, accountId, names, hideChecks = false, max = 12, kinds, title = 'Live activiteit' }: { initial: FeedEvent[]; accountId?: string; names?: Record<string, string>; hideChecks?: boolean; max?: number; kinds?: string[]; title?: string }) {
  const [items, setItems] = useState<FeedEvent[]>(initial);
  const [freshIds, setFreshIds] = useState<Set<number>>(new Set());
  const [now, setNow] = useState(Date.now());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    const sb = supabaseBrowser();
    const ch = sb.channel(`events-${accountId ?? 'all'}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', ...(accountId ? { filter: `account_id=eq.${accountId}` } : {}) }, (p: { new: FeedEvent }) => {
        const e = p.new;
        if (hideChecks && e.kind === 'check') return;
        if (kinds && !kinds.includes(e.kind)) return;
        setItems((cur) => [e, ...cur.filter((x) => x.id !== e.id)].slice(0, max));
        setFreshIds((cur) => new Set(cur).add(e.id));
        setTimeout(() => setFreshIds((cur) => { const n = new Set(cur); n.delete(e.id); return n; }), 4000);
      })
      .subscribe((status: string) => setConnected(status === 'SUBSCRIBED'));
    return () => { clearInterval(t); sb.removeChannel(ch); };
  }, [accountId, hideChecks, max, kinds?.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="feed card">
      <div className="row between" style={{ marginBottom: 6 }}>
        <h2 style={{ fontSize: 18 }}>{title}</h2>
        <span className={`live-tag ${connected ? 'on' : ''}`}><span className="dot" />{connected ? 'live' : 'verbinden'}</span>
      </div>
      {items.length === 0 && <p className="small" style={{ margin: '8px 0' }}>Nog geen activiteit. Na de eerste analyse of uurcheck verschijnt hier alles wat de Optimizer doet.</p>}
      <ul className="feed-list">
        {items.map((e) => {
          const k = KIND[e.kind] ?? KIND.analyse;
          return (
            <li key={e.id} className={freshIds.has(e.id) ? 'in' : ''}>
              <span className="feed-dot" style={{ background: k.color }} aria-hidden="true" />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="feed-title">{e.title}</div>
                {e.detail && <div className="small">{e.detail}</div>}
                {e.kind === 'analyse' && Array.isArray(e.meta?.steps) && (
                  <ul className={`mini-steps ${freshIds.has(e.id) ? 'play' : ''}`}>
                    {e.meta.steps.map((st: { label: string; status: string }, i: number) => (
                      <li key={i} className={`ms-${st.status}`} style={{ animationDelay: `${i * 0.18}s` }}><span aria-hidden="true">{st.status === 'fout' ? '!' : st.status === 'overgeslagen' ? '–' : '✓'}</span>{st.label}</li>
                    ))}
                  </ul>
                )}
                <div className="feed-meta">
                  <span style={{ color: k.color, fontWeight: 700 }}>{k.label}</span>
                  {names && names[e.account_id] && <> · <Link href={`/team/accounts/${e.account_id}`}>{names[e.account_id]}</Link></>}
                  {' · '}{ago(e.created_at, now)}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Telt op bij het laden, en verhoogt live bij nieuwe gebeurtenissen van de gegeven soorten
export function Counter({ value, prefix = '', liveKinds, accountId, amount = false }: { value: number; prefix?: string; liveKinds?: string[]; accountId?: string; amount?: boolean }) {
  const [target, setTarget] = useState(value);
  const [shown, setShown] = useState(0);
  const [bump, setBump] = useState(false);
  const raf = useRef<number | undefined>(undefined);

  useEffect(() => {
    const from = shown, start = performance.now(), dur = 900;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      setShown(Math.round(from + (target - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => { if (raf.current) cancelAnimationFrame(raf.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  useEffect(() => {
    if (!liveKinds?.length) return;
    const sb = supabaseBrowser();
    const ch = sb.channel(`count-${liveKinds.join('-')}-${accountId ?? 'all'}-${Math.random().toString(36).slice(2, 7)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', ...(accountId ? { filter: `account_id=eq.${accountId}` } : {}) }, (p: { new: FeedEvent }) => {
        if (!liveKinds.includes(p.new.kind)) return;
        const inc = amount ? Number(p.new.amount || 0) : 1;
        if (!inc) return;
        setTarget((v) => v + inc); setBump(true); setTimeout(() => setBump(false), 700);
      })
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [liveKinds, accountId, amount]);

  return <span className={`count ${bump ? 'bump' : ''}`}>{prefix}{shown.toLocaleString('nl-NL')}</span>;
}

export function PulseStatus({ status, text, lastPulse, lastSync, accountId }: { status: string | null; text: string | null; lastPulse: string | null; lastSync: string | null; accountId?: string }) {
  const [now, setNow] = useState(Date.now());
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const d = new Date(now);
  const h = d.getHours();
  const next = h >= 6 && h < 22 ? `${String(h + 1).padStart(2, '0')}:07` : '07:07';
  const last = lastPulse ?? lastSync;
  const warn = status === 'let_op';
  return (
    <div className={`pulse-bar ${warn ? 'warn' : ''}`}>
      <span className="pulse" aria-hidden="true" />
      <strong>{warn ? 'Let op' : 'Bewaakt'}</strong>
      {text && <span className="pulse-text">{text}</span>}
      <span className="small" style={{ marginLeft: 'auto' }}>
        {last ? `laatste check ${ago(last, now)}` : 'nog niet gecheckt'} · volgende check {next} · nachtanalyse tussen 02:00 en 06:00
      </span>
      {accountId && (
        <button className="linkbtn" disabled={pending} onClick={() => { setErr(null); start(async () => { const r = await pulseNowInline(accountId); if (!r.ok) setErr(r.message); }); }}>
          {pending ? 'Bezig met checken…' : 'Nu checken'}
        </button>
      )}
      {err && <span className="small" style={{ flexBasis: '100%' }}>{err}</span>}
    </div>
  );
}

/* Live analyse: echte stappen uit de analyses tabel, live via realtime */
type Run = { id: string; account_id: string; trigger: string; status: string; steps: { key: string; label: string; status: string; at?: string }[]; summary: any; started_at: string; finished_at: string | null };

export function AnalysisRun({ accountId, initial, history }: { accountId: string; initial: Run | null; history: Run[] }) {
  const [run, setRun] = useState<Run | null>(initial);
  const [shown, setShown] = useState(initial?.status === 'running' ? 99 : 0);
  const [now, setNow] = useState(Date.now());

  // Afgeronde run bij het openen: stappen één voor één laten afvinken
  useEffect(() => {
    if (!run || run.status === 'running') { setShown(99); return; }
    setShown(0);
    let i = 0;
    const t = setInterval(() => { i++; setShown(i); if (i > (run.steps?.length ?? 0)) clearInterval(t); }, 260);
    return () => clearInterval(t);
  }, [run?.id, run?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20000);
    const sb = supabaseBrowser();
    const ch = sb.channel(`analyses-${accountId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'analyses', filter: `account_id=eq.${accountId}` }, (p: { new: Run }) => {
        if (p.new?.id) setRun((cur) => (!cur || cur.id === p.new.id || new Date(p.new.started_at) >= new Date(cur.started_at) ? p.new : cur));
      })
      .subscribe();
    return () => { clearInterval(t); sb.removeChannel(ch); };
  }, [accountId]);

  if (!run) return (
    <div className="card run-card">
      <div className="run-head"><span className="run-icon idle" aria-hidden="true" /><div><strong>Nog geen analyse</strong><div className="small">Klik op Nu analyseren, of wacht op de nachtanalyse.</div></div></div>
    </div>
  );
  const running = run.status === 'running';
  const steps = run.steps ?? [];
  const s = run.summary ?? {};
  const t = new Date(run.started_at);
  const when = ago(run.started_at, now);
  return (
    <div className={`card run-card ${running ? 'is-running' : ''}`} aria-live="polite">
      <div className="run-head">
        <span className={`run-icon ${running ? 'spin' : run.status === 'error' ? 'err' : 'ok'}`} aria-hidden="true">{running ? '' : run.status === 'error' ? '!' : '✓'}</span>
        <div style={{ flex: 1 }}>
          <strong>{running ? 'Analyse loopt…' : run.status === 'error' ? 'Analyse gaf een fout' : 'Analyse afgerond'}</strong>
          <div className="small">{run.trigger === 'handmatig' ? 'Handmatig gestart' : 'Nachtanalyse'} · {t.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })} · {when}</div>
        </div>
        {!running && run.status === 'done' && (
          <div className="run-chips">
            <span className={`chip ${s.fresh ? '' : 'muted'}`}>{s.fresh ? `+${s.fresh} nieuwe ${s.fresh === 1 ? 'kans' : 'kansen'}` : 'Geen nieuwe kansen'}</span>
            {s.scoreAfter != null && <span className="chip muted">score {s.scoreBefore ?? '–'} → <strong style={{ marginLeft: 4 }}>{s.scoreAfter}</strong></span>}
          </div>
        )}
      </div>
      <ul className="run-steps">
        {steps.map((st, i) => {
          const visible = i < shown;
          const status = !visible ? 'wacht' : st.status;
          return (
            <li key={st.key} className={`rs-${status}`}>
              <span className="rs-icon" aria-hidden="true">{status === 'bezig' ? <span className="spinner" /> : status === 'klaar' ? '✓' : status === 'fout' ? '!' : status === 'overgeslagen' ? '–' : ''}</span>
              <span>{st.label}</span>
            </li>
          );
        })}
      </ul>
      {run.status === 'error' && s.error && <div className="small s-red">{s.error}</div>}
      {history.length > 1 && (
        <details className="run-history">
          <summary>Eerdere analyses</summary>
          <ul>
            {history.slice(1, 8).map((h) => (
              <li key={h.id}>
                <span className={`q-dot ${h.status === 'done' ? 'klaar' : h.status === 'error' ? 'err' : 'wacht'}`} aria-hidden="true" />
                {new Date(h.started_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })} {new Date(h.started_at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
                <span className="small"> · {h.trigger === 'handmatig' ? 'handmatig' : 'nacht'}{h.summary?.fresh != null ? ` · ${h.summary.fresh} nieuw` : ''}{h.summary?.scoreAfter != null ? ` · score ${h.summary.scoreAfter}` : ''}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function StopSwitch({ on }: { on: boolean }) {
  const [state, setState] = useState(on);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
      <button className={`btn ${state ? 'navy' : ''}`} disabled={pending} style={state ? {} : { background: 'var(--red)', color: '#fff' }}
        onClick={() => { const next = !state; if (next && !confirm('Alle automatisering over alle klanten stoppen?')) return; setState(next); start(async () => { const r = await setStopInline(next); setMsg(r.message); if (!r.ok) setState(!next); }); }}>
        {pending ? 'Bezig…' : state ? 'Automatisering weer aanzetten' : 'Noodstop: alles stoppen'}
      </button>
      {msg && <span className="small">{msg}</span>}
    </div>
  );
}
