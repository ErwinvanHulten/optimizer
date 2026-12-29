'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useFormStatus } from 'react-dom';
import {
  applyInline, decideInline, skipInline, revertInline, setAutomationInline,
  excludeNgramsInline, basisApplyInline, basisFinishInline, approveStarterInline, signalInline, revertWordInline, type InlineResult
} from '../../actions';

const eur = (n: number) => '€ ' + Math.round(n).toLocaleString('nl-NL');

/* Tabs */
export function Tabs({ id, counts }: { id: string; counts: Record<string, number | string | null> }) {
  const path = usePathname();
  const base = `/team/accounts/${id}`;
  const tabs = [
    { href: base, label: 'Overzicht', key: '' },
    { href: `${base}/basis`, label: 'Basis op orde', key: 'basis' },
    { href: `${base}/todos`, label: "To-do's", key: 'todos' },
    { href: `${base}/zoektermen`, label: 'Zoektermen', key: 'zoektermen' },
    { href: `${base}/biedstrategie`, label: 'Biedstrategie', key: 'biedstrategie' },
    { href: `${base}/teksten`, label: 'Teksten', key: 'teksten' },
    { href: `${base}/automatiseringen`, label: 'Automatiseringen', key: 'automatiseringen' },
    { href: `${base}/logboek`, label: 'Logboek', key: 'logboek' },
    { href: `${base}/instellingen`, label: 'Instellingen', key: 'instellingen' }
  ];
  return (
    <nav className="tabs" aria-label="Account onderdelen">
      {tabs.map((t) => {
        const on = t.key === '' ? path === base : path.startsWith(t.href);
        const c = counts[t.key];
        return (
          <Link key={t.href} href={t.href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>
            {t.label}
            {c !== undefined && c !== null && c !== 0 && <span className={`tab-count ${c === '✓' ? 'ok' : ''}`}>{c}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/* Analyse knop met voortgang */
function AnalyseInner() {
  const { pending } = useFormStatus();
  return (
    <button className="btn" type="submit" disabled={pending} aria-live="polite">
      {pending ? <><span className="spinner" aria-hidden="true" /> Analyse loopt, dit duurt even…</> : 'Nu analyseren'}
    </button>
  );
}
export function AnalyseButton({ id, action }: { id: string; action: (fd: FormData) => Promise<void> }) {
  return <form action={action}><input type="hidden" name="id" value={id} /><AnalyseInner /></form>;
}

function Msg({ r }: { r: InlineResult | null }) {
  if (!r) return null;
  return <div className={`alert ${r.ok ? 'ok' : 'err'}`} role="status" style={{ fontSize: 13 }}>{r.message}</div>;
}

/* Kaartknoppen */
export function CardActions({ cardId, accountId, canApply, hint }: { cardId: string; accountId: string; canApply: boolean; hint?: string }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<InlineResult | null>(null);
  const [reason, setReason] = useState('');
  const run = (what: string, fn: () => Promise<InlineResult>) => { setBusy(what); setRes(null); start(async () => { const r = await fn(); setRes(r); setBusy(null); }); };
  if (res?.ok) return <Msg r={res} />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {canApply && (
        <>
          <button className="btn navy" disabled={pending} onClick={() => run('apply', () => applyInline(cardId, accountId))}>
            {busy === 'apply' ? <><span className="spinner light" aria-hidden="true" /> Bezig in Google Ads…</> : 'Doorvoeren in Google Ads'}
          </button>
          {hint && <span className="small">{hint}</span>}
        </>
      )}
      <button className="btn" disabled={pending} onClick={() => run('done', () => decideInline(cardId, accountId, 'applied'))}>
        {busy === 'done' ? 'Opslaan…' : canApply ? 'Al handmatig gedaan' : 'Gedaan'}
      </button>
      <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reden (optioneel)" aria-label="Reden van afwijzen"
          style={{ flex: 1, minWidth: 0, font: 'inherit', fontSize: 13, minHeight: 40, padding: '0 10px', border: '1px solid #cfd4de', borderRadius: 8 }} />
        <button className="btn ghost" disabled={pending} onClick={() => run('reject', () => decideInline(cardId, accountId, 'rejected', reason))}>Afwijzen</button>
      </div>
      <Msg r={res} />
    </div>
  );
}

/* Wachtrij regel */
export function QueueButtons({ cardId, accountId, label = 'Nu doorvoeren' }: { cardId: string; accountId: string; label?: string }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<InlineResult | null>(null);
  const run = (what: string, fn: () => Promise<InlineResult>) => { setBusy(what); setRes(null); start(async () => { setRes(await fn()); setBusy(null); }); };
  if (res?.ok) return <span className="pill ok">{res.message}</span>;
  return (
    <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
      <button className="btn navy sm" disabled={pending} onClick={() => run('apply', () => applyInline(cardId, accountId))}>
        {busy === 'apply' ? <><span className="spinner light" aria-hidden="true" /> Bezig…</> : label}
      </button>
      <button className="btn ghost sm" disabled={pending} onClick={() => run('skip', () => skipInline(cardId, accountId))}>Overslaan</button>
      {res && !res.ok && <span className="small s-red" style={{ flexBasis: '100%', textAlign: 'right' }}>{res.message}</span>}
    </div>
  );
}

export function RevertButton({ changelogId, accountId }: { changelogId: string; accountId: string }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<InlineResult | null>(null);
  if (res?.ok) return <span className="small s-green">Teruggedraaid</span>;
  return (
    <>
      <button className="linkbtn" disabled={pending} onClick={() => start(async () => setRes(await revertInline(changelogId, accountId)))}>
        {pending ? 'Bezig met terugdraaien…' : 'Terugdraaien'}
      </button>
      {res && !res.ok && <div className="small s-red">{res.message}</div>}
    </>
  );
}

export function AutomationSwitch({ accountId, on }: { accountId: string; on: boolean }) {
  const [state, setState] = useState(on);
  const [pending, start] = useTransition();
  return (
    <button role="switch" aria-checked={state} className={`switch ${state ? 'on' : ''}`} disabled={pending}
      onClick={() => { const next = !state; setState(next); start(async () => { const r = await setAutomationInline(accountId, next); if (!r.ok) setState(!next); }); }}>
      <span className="knob" aria-hidden="true" />
      <span>{state ? 'Automatisch doorvoeren aan' : 'Automatisch doorvoeren uit'}</span>
    </button>
  );
}

/* Zoektermen review */
type Term = { term: string; cost: number; clicks: number };
type Gram = { ngram: string; cost: number; clicks?: number; termCount?: number; terms: (Term | string)[] };

function highlight(term: string, gram: string) {
  const i = (' ' + term + ' ').indexOf(' ' + gram + ' ');
  if (i < 0) return term;
  return <>{term.slice(0, i)}<mark>{term.slice(i, i + gram.length)}</mark>{term.slice(i + gram.length)}</>;
}

export function NgramReview({ accountId, cardId, grams, threshold }: { accountId: string; cardId: string | null; grams: Gram[]; threshold: string | null }) {
  const [sel, setSel] = useState<Set<string>>(new Set(grams.map((g) => g.ngram)));
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [extra, setExtra] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [pending, start] = useTransition();
  const [res, setRes] = useState<InlineResult | null>(null);
  const toggle = (set: Set<string>, k: string) => { const n = new Set(set); n.has(k) ? n.delete(k) : n.add(k); return n; };
  const total = grams.filter((g) => sel.has(g.ngram)).reduce((t, g) => t + g.cost, 0);
  const count = sel.size + extra.length;
  const addExtra = () => { const w = input.trim().toLowerCase(); if (w.length >= 2 && !extra.includes(w)) setExtra([...extra, w]); setInput(''); };

  if (res?.ok) return (
    <div className="card done-card">
      <div className="big-check" aria-hidden="true">✓</div>
      <h2 style={{ fontSize: 20 }}>Verwerkt</h2>
      <p style={{ margin: 0 }}>{res.message}</p>
      <p className="small" style={{ margin: 0 }}>Combinaties die je niet aanvinkte, stellen we 90 dagen niet opnieuw voor.</p>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {grams.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="ng-head">
            <label className="row" style={{ gap: 10 }}>
              <input type="checkbox" checked={sel.size === grams.length} onChange={(e) => setSel(e.target.checked ? new Set(grams.map((g) => g.ngram)) : new Set())} />
              <strong>Alles</strong>
            </label>
            <span className="small">{threshold}</span>
          </div>
          <ul className="ng-list">
            {grams.map((g) => {
              const terms = g.terms.map((t) => (typeof t === 'string' ? { term: t, cost: 0, clicks: 0 } : t));
              const isOpen = open.has(g.ngram);
              return (
                <li key={g.ngram} className={sel.has(g.ngram) ? 'sel' : ''}>
                  <div className="ng-row">
                    <input type="checkbox" checked={sel.has(g.ngram)} onChange={() => setSel(toggle(sel, g.ngram))} aria-label={`"${g.ngram}" uitsluiten`} />
                    <button className="ng-main" onClick={() => setOpen(toggle(open, g.ngram))} aria-expanded={isOpen}>
                      <span className="ng-word">"{g.ngram}"</span>
                      <span className="small">{g.termCount ?? terms.length} zoektermen{g.clicks ? ` · ${g.clicks} klikken` : ''} · 0 conversies</span>
                    </button>
                    <strong className="ng-cost">{eur(g.cost)}</strong>
                    <button className="ng-chev" onClick={() => setOpen(toggle(open, g.ngram))} aria-label={isOpen ? 'Zoektermen verbergen' : 'Zoektermen tonen'}>{isOpen ? '−' : '+'}</button>
                  </div>
                  {isOpen && (
                    <table className="ng-terms">
                      <tbody>
                        {terms.map((t) => (
                          <tr key={t.term}><td>{highlight(t.term, g.ngram)}</td><td>{t.clicks ? `${t.clicks} klikken` : ''}</td><td style={{ textAlign: 'right' }}>{t.cost ? eur(t.cost) : ''}</td></tr>
                        ))}
                        {(g.termCount ?? 0) > terms.length && <tr><td colSpan={3} className="small">En nog {(g.termCount ?? 0) - terms.length} kleinere zoektermen</td></tr>}
                      </tbody>
                    </table>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h3 style={{ fontSize: 16 }}>Zelf een woord uitsluiten</h3>
        <p className="small" style={{ margin: 0 }}>Komt in dezelfde lijst, als woordgroep. Elke zoekopdracht waar dit woord in staat, wordt niet meer vertoond.</p>
        <div className="row" style={{ gap: 8 }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addExtra(); } }}
            placeholder="bijvoorbeeld gratis, tweedehands, vacature" aria-label="Woord om uit te sluiten"
            style={{ flex: '1 1 260px', font: 'inherit', minHeight: 44, padding: '0 12px', border: '1px solid #cfd4de', borderRadius: 8 }} />
          <button className="btn ghost" onClick={addExtra}>Toevoegen</button>
        </div>
        {extra.length > 0 && <div className="row" style={{ gap: 8 }}>{extra.map((w) => <span key={w} className="chip">"{w}" <button aria-label={`${w} weghalen`} onClick={() => setExtra(extra.filter((x) => x !== w))}>×</button></span>)}</div>}
      </div>

      <div className="sticky-bar">
        <div>
          <strong>{count} {count === 1 ? 'woord' : 'woorden'} geselecteerd</strong>
          {total > 0 && <span className="small" style={{ color: '#c9cfdb' }}> · kostten samen {eur(total)} in 30 dagen zonder conversie</span>}
        </div>
        <button className="btn" disabled={pending || count === 0 && grams.length === 0}
          onClick={() => start(async () => setRes(await excludeNgramsInline(accountId, cardId, [...sel], grams.map((g) => g.ngram).filter((g) => !sel.has(g)), extra)))}>
          {pending ? <><span className="spinner" aria-hidden="true" /> Uitsluiten in Google Ads…</> : count ? 'Uitsluiten in Google Ads' : 'Niets uitsluiten, onthouden'}
        </button>
      </div>
      {res && !res.ok && <Msg r={res} />}
    </div>
  );
}

/* Basis op orde */
type BasisItem = { key: string; cardId: string | null; label: string; uitleg: string; detail: string | null };
type Status = 'todo' | 'bezig' | 'klaar' | 'fout' | 'goed';

export function BasisRunner({ accountId, items, analysed }: { accountId: string; items: BasisItem[]; analysed: boolean }) {
  const [status, setStatus] = useState<Record<string, Status>>(Object.fromEntries(items.map((i) => [i.key, i.cardId ? 'todo' : 'goed'])));
  const [msgs, setMsgs] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const todo = items.filter((i) => i.cardId);
  const doneCount = items.filter((i) => ['klaar', 'goed'].includes(status[i.key])).length;

  const runAll = async () => {
    setRunning(true);
    for (const it of todo) {
      if (status[it.key] === 'klaar') continue;
      setStatus((s) => ({ ...s, [it.key]: 'bezig' }));
      const r = await basisApplyInline(it.cardId!, accountId);
      setStatus((s) => ({ ...s, [it.key]: r.ok ? 'klaar' : 'fout' }));
      setMsgs((m) => ({ ...m, [it.key]: r.message }));
    }
    await basisFinishInline(accountId);
    setRunning(false); setFinished(true);
  };

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="row between">
        <div>
          <h2 style={{ fontSize: 20 }}>Automatisch in te stellen</h2>
          <p className="small" style={{ margin: '4px 0 0' }}>{analysed ? `${doneCount} van ${items.length} staan goed` : 'Draai eerst een analyse, dan zie je wat er moet gebeuren.'}</p>
        </div>
        {analysed && todo.length > 0 && !finished && (
          <button className="btn" onClick={runAll} disabled={running}>
            {running ? <><span className="spinner" aria-hidden="true" /> Bezig met instellen…</> : `Alles instellen (${todo.length})`}
          </button>
        )}
        {finished && <span className="pill ok" style={{ fontSize: 14, padding: '8px 14px' }}>Basis staat</span>}
      </div>
      <div className="progress" aria-hidden="true"><span style={{ width: `${(doneCount / Math.max(1, items.length)) * 100}%` }} /></div>
      <ul className="basis-list">
        {items.map((it) => {
          const st = analysed ? status[it.key] : 'todo';
          return (
            <li key={it.key} className={`b-${st}`}>
              <span className="b-icon" aria-hidden="true">{st === 'klaar' || st === 'goed' ? '✓' : st === 'bezig' ? <span className="spinner" /> : st === 'fout' ? '!' : ''}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>{it.label}</div>
                <div className="small">{msgs[it.key] ?? (st === 'goed' ? 'Staat al goed' : it.detail ?? it.uitleg)}</div>
              </div>
              <span className="small b-state">{st === 'goed' ? 'In orde' : st === 'klaar' ? 'Ingesteld' : st === 'bezig' ? 'Bezig' : st === 'fout' ? 'Mislukt' : analysed ? 'Te doen' : ''}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ManualDone({ cardId, accountId }: { cardId: string; accountId: string }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<InlineResult | null>(null);
  if (res?.ok) return <span className="pill ok">Gedaan</span>;
  return (
    <>
      <button className="btn ghost sm" disabled={pending} onClick={() => start(async () => setRes(await decideInline(cardId, accountId, 'applied')))}>{pending ? 'Opslaan…' : 'Gedaan'}</button>
      {res && !res.ok && <span className="small s-red">{res.message}</span>}
    </>
  );
}

/* Startlijst irrelevante woorden: de gebruiker keurt goed */
type Ev = { word: string; category: string; cost: number; clicks: number; conv: number; convTerms: string[]; keyword: boolean; examples: { term: string; cost: number; clicks: number }[] };

export function StarterReview({ accountId, evidence, done }: { accountId: string; evidence: Ev[]; done: boolean }) {
  const conflict = (e: Ev) => e.conv > 0 || e.keyword;
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [reviewed, setReviewed] = useState(false);
  const [pending, start] = useTransition();
  const [res, setRes] = useState<InlineResult | null>(null);
  const groups = new Map<string, Ev[]>();
  evidence.forEach((e) => groups.set(e.category, [...(groups.get(e.category) ?? []), e]));
  const toggle = (w: string) => { const n = new Set(sel); n.has(w) ? n.delete(w) : n.add(w); setSel(n); };
  const selectSafe = (cat: string) => { const n = new Set(sel); (groups.get(cat) ?? []).filter((e) => !conflict(e)).forEach((e) => n.add(e.word)); setSel(n); };
  const seenCost = evidence.filter((e) => sel.has(e.word)).reduce((t, e) => t + e.cost, 0);

  if (res?.ok || (done && !evidence.length)) return (
    <div className="card done-card">
      <div className="big-check" aria-hidden="true">✓</div>
      <strong>Startlijst verwerkt</strong>
      <span className="small">{res?.message ?? 'Alle woorden zijn beoordeeld.'}</span>
    </div>
  );
  if (!evidence.length) return null;

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h2 style={{ fontSize: 20 }}>Startlijst irrelevante woorden</h2>
        <p className="small" style={{ margin: '4px 0 0', maxWidth: 760 }}>
          Woorden die bij de meeste bedrijven nooit converteren. Maar niet bij elk bedrijf: wie vacatures, verhuur of tweedehands aanbiedt, moet die woorden juist houden.
          Daarom staat niets vooraf aangevinkt. Loop per groep na wat bij dit bedrijf past. Woorden die al converteren of in een zoekwoord staan, zijn rood gemarkeerd.
        </p>
      </div>
      {[...groups.entries()].map(([cat, list]) => (
        <div key={cat} className="st-group">
          <header>
            <span>{cat}</span>
            <button className="linkbtn" onClick={() => selectSafe(cat)}>Veilige woorden in deze groep aanvinken</button>
          </header>
          {list.map((e) => (
            <label key={e.word} className={`st-word ${conflict(e) ? 'conflict' : ''}`}>
              <input type="checkbox" checked={sel.has(e.word)} onChange={() => toggle(e.word)} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong>{e.word}</strong>
                <div className="small">
                  {e.conv > 0 ? <span className="s-red">Converteert bij jou: {e.conv} conversies, bijvoorbeeld "{e.convTerms[0]}"</span>
                    : e.keyword ? <span className="s-red">Staat in een actief zoekwoord</span>
                    : e.clicks > 0 ? `${e.clicks} klikken, € ${Math.round(e.cost)} in 30 dagen zonder conversie${e.examples[0] ? `, bijvoorbeeld "${e.examples[0].term}"` : ''}`
                    : 'Nog niet gezien in de zoektermen'}
                </div>
              </div>
            </label>
          ))}
        </div>
      ))}
      <label className="row" style={{ gap: 10, fontSize: 14 }}>
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} style={{ width: 20, height: 20 }} />
        Ik heb de woorden gecontroleerd tegen wat dit bedrijf verkoopt of aanbiedt
      </label>
      <div className="sticky-bar">
        <div><strong>{sel.size} woorden geselecteerd</strong>{seenCost > 0 && <span className="small" style={{ color: '#c9cfdb' }}> · kostten samen € {Math.round(seenCost)} in 30 dagen</span>}</div>
        <button className="btn" disabled={pending || !reviewed}
          onClick={() => start(async () => setRes(await approveStarterInline(accountId, [...sel], evidence.map((e) => e.word).filter((w) => !sel.has(w)))))}>
          {pending ? <><span className="spinner" aria-hidden="true" /> Toevoegen in Google Ads…</> : sel.size ? `Goedkeuren en ${sel.size} woorden uitsluiten` : 'Niets uitsluiten, alles houden'}
        </button>
      </div>
      {!reviewed && <span className="small">Vink eerst aan dat je de woorden hebt gecontroleerd.</span>}
      {res && !res.ok && <Msg r={res} />}
    </div>
  );
}

/* Vroeg signaal per woord */
type Sig = { word: string; cost: number; clicks: number; terms: { term: string; cost: number; clicks: number }[] };
export function SignalList({ accountId, signals }: { accountId: string; signals: Sig[] }) {
  const [gone, setGone] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const act = (w: string, d: 'exclude' | 'keep') => { setBusy(w); start(async () => { const r = await signalInline(accountId, w, d); setGone((g) => ({ ...g, [w]: r.message })); setBusy(null); }); };
  if (!signals.length) return null;
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <h3 style={{ fontSize: 18 }}>Vroeg gesignaleerd</h3>
        <p className="small" style={{ margin: '4px 0 0' }}>Zoektermen met een woord uit de Brandness bibliotheek, al vanaf de eerste klik. Nog geen conversie. Beslis nu, dan hoeft het niet eerst geld te kosten.</p>
      </div>
      <ul className="q-list">
        {signals.map((s) => (
          <li key={s.word} className="q-row" style={{ alignItems: 'flex-start' }}>
            <span className="q-dot wacht" aria-hidden="true" style={{ marginTop: 6 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>"{s.word}" · {s.clicks} klikken · € {Math.round(s.cost)}</div>
              <div className="small">{s.terms.slice(0, 4).map((t) => t.term).join(' · ')}{s.terms.length > 4 ? ` · en nog ${s.terms.length - 4}` : ''}</div>
            </div>
            {gone[s.word] ? <span className="pill ok">{gone[s.word]}</span> : (
              <div className="row" style={{ gap: 8 }}>
                <button className="btn navy sm" disabled={busy === s.word} onClick={() => act(s.word, 'exclude')}>{busy === s.word ? 'Bezig…' : 'Uitsluiten'}</button>
                <button className="btn ghost sm" disabled={busy === s.word} onClick={() => act(s.word, 'keep')}>Houden</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RevertWord({ changelogId, word, accountId }: { changelogId: string; word: string; accountId: string }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<InlineResult | null>(null);
  if (res?.ok) return <span className="small s-green">Teruggedraaid</span>;
  return (
    <>
      <button className="linkbtn" disabled={pending} onClick={() => start(async () => setRes(await revertWordInline(changelogId, word, accountId)))}>{pending ? 'Bezig…' : 'Terugdraaien'}</button>
      {res && !res.ok && <div className="small s-red">{res.message}</div>}
    </>
  );
}
