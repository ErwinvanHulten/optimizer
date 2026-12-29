'use client';
import { useMemo, useState, useTransition } from 'react';
import { excludeReviewInline, markRelevantInline, type InlineResult } from '../../../actions';

type Row = { term: string; word: string | null; exact: boolean; reason: string | null; zeker: string | null; source: string | null; campaign_name: string | null; clicks: number; cost: number; first_seen: string };
const eur = (n: number) => '€ ' + (Math.round(n * 100) / 100).toLocaleString('nl-NL', { minimumFractionDigits: n < 10 ? 2 : 0, maximumFractionDigits: n < 10 ? 2 : 0 });
const REASON: Record<string, string> = { informatief: 'Informatief', vacature: 'Vacature of baan', gratis: 'Gratis', 'zelf maken': 'Zelf maken', tweedehands: 'Tweedehands', 'ander product': 'Ander product', 'ander merk': 'Ander merk', locatie: 'Locatie', 'zakelijk of particulier': 'Zakelijk of particulier', overig: 'Overig' };

export function TermReview({ accountId, rows }: { accountId: string; rows: Row[] }) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(rows.filter((r) => r.zeker === 'hoog').map((r) => r.term)));
  const [words, setWords] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.term, r.word ?? r.term])));
  const [res, setRes] = useState<InlineResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const groups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of rows) { const k = REASON[r.reason ?? ''] ?? r.reason ?? 'Overig'; m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m.entries()].sort((a, b) => b[1].reduce((t, r) => t + r.cost, 0) - a[1].reduce((t, r) => t + r.cost, 0));
  }, [rows]);
  const toggle = (t: string) => setSel((s) => { const n = new Set(s); n.has(t) ? n.delete(t) : n.add(t); return n; });
  const chosen = rows.filter((r) => sel.has(r.term));
  const cost = chosen.reduce((t, r) => t + r.cost, 0);
  const run = (what: string, fn: () => Promise<InlineResult>) => { setBusy(what); setRes(null); start(async () => { setRes(await fn()); setBusy(null); }); };

  if (!rows.length) return <div className="card"><p className="small" style={{ margin: 0 }}>Niets te beoordelen. Elke nacht worden de nieuwe zoektermen bekeken; wat niet past bij het aanbod verschijnt hier.</p></div>;
  return (
    <>
      <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {groups.map(([g, list]) => (
          <div key={g} className="tr-group">
            <header><strong>{g}</strong><span className="small">{list.length} · {eur(list.reduce((t, r) => t + r.cost, 0))} in 30 dagen</span></header>
            <ul className="tr-list">
              {list.map((r) => (
                <li key={r.term} className={sel.has(r.term) ? 'sel' : ''}>
                  <input type="checkbox" checked={sel.has(r.term)} onChange={() => toggle(r.term)} aria-label={`Selecteer ${r.term}`} />
                  <div className="tr-main">
                    <div className="tr-term">{r.term}</div>
                    <div className="small">{r.campaign_name ?? ''}{r.source === 'bibliotheek' ? ' · uit de woordenlijst van Brandness' : ''}{r.zeker === 'middel' ? ' · twijfelgeval' : ''}</div>
                  </div>
                  <div className="tr-word">
                    {r.exact ? (
                      <span className="small" title="Het woord komt ook voor in een eigen zoekwoord of een zoekterm die converteert">Alleen deze zoekterm, exact</span>
                    ) : (
                      <label className="small">Sluit uit
                        <input value={words[r.term] ?? ''} onChange={(e) => setWords((w) => ({ ...w, [r.term]: e.target.value }))} aria-label={`Uit te sluiten woord voor ${r.term}`} />
                      </label>
                    )}
                  </div>
                  <div className="tr-num"><strong>{eur(r.cost)}</strong><span className="small">{r.clicks} {r.clicks === 1 ? 'klik' : 'klikken'}</span></div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
      <div className="sticky-bar">
        <span>{chosen.length ? <><strong>{chosen.length}</strong> geselecteerd · {eur(cost)} in 30 dagen</> : 'Selecteer zoektermen'}</span>
        <div className="row" style={{ gap: 8 }}>
          {res && <span className={`small ${res.ok ? '' : 's-red'}`} style={{ color: res.ok ? '#c9f0dc' : undefined, maxWidth: 420 }} role="status">{res.message}</span>}
          <button className="btn ghost sm" disabled={!chosen.length || pending} onClick={() => run('rel', () => markRelevantInline(accountId, chosen.map((r) => r.term)))}>{busy === 'rel' ? 'Bezig…' : 'Is wel relevant'}</button>
          <button className="btn sm" disabled={!chosen.length || pending} onClick={() => run('ex', () => excludeReviewInline(accountId, chosen.map((r) => ({ term: r.term, word: r.exact ? r.term : (words[r.term] || r.term), exact: r.exact }))))}>
            {busy === 'ex' ? <><span className="spinner" aria-hidden="true" /> Uitsluiten…</> : 'Uitsluiten in lijst Irrelevant'}
          </button>
        </div>
      </div>
    </>
  );
}
