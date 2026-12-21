'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase/browser';

export type FeedEvent = { id: number; account_id: string; kind: string; title: string; detail: string | null; amount: number | null; created_at: string };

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

export function LiveFeed({ initial, accountId, names, hideChecks = false, max = 12 }: { initial: FeedEvent[]; accountId?: string; names?: Record<string, string>; hideChecks?: boolean; max?: number }) {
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
        setItems((cur) => [e, ...cur.filter((x) => x.id !== e.id)].slice(0, max));
        setFreshIds((cur) => new Set(cur).add(e.id));
        setTimeout(() => setFreshIds((cur) => { const n = new Set(cur); n.delete(e.id); return n; }), 4000);
      })
      .subscribe((status: string) => setConnected(status === 'SUBSCRIBED'));
    return () => { clearInterval(t); sb.removeChannel(ch); };
  }, [accountId, hideChecks, max]);

  return (
    <div className="feed card">
      <div className="row between" style={{ marginBottom: 6 }}>
        <h2 style={{ fontSize: 18 }}>Live activiteit</h2>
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

export function PulseStatus({ status, text, lastPulse, lastSync }: { status: string | null; text: string | null; lastPulse: string | null; lastSync: string | null }) {
  const [now, setNow] = useState(Date.now());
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
    </div>
  );
}
