'use client';
import { useEffect, useId, useState } from 'react';
import Link from 'next/link';

// Echte trechter vanaf de winkelwagen. Klikken staan erboven als instroom, zodat elke stap zichtbaar blijft.
type Dev = { device: string; clicks: number; cart: number; checkout?: number; purchase: number };
type F = { clicks: number; cart: number; checkout: number; purchase: number; measured?: { cart?: boolean; checkout?: boolean }; devices?: Dev[] };

export const FUNNEL_LIMITS = { cart: 0.75, checkout: 0.5, minCart: 30 };
const p0 = (n: number) => `${Math.round(n * 100)}%`;
const n0 = (n: number) => Math.round(n).toLocaleString('nl-NL');
const DEV: Record<string, string> = { MOBILE: 'Mobiel', DESKTOP: 'Desktop', TABLET: 'Tablet' };
const FILL = ['#1f2b47', '#3a4a6e', '#5b6b8f'];

// Telt op van 0 naar het getal; zonder animatie bij een voorkeur voor minder beweging
function useCount(target: number, key: string, delay = 0) {
  const [v, setV] = useState(target);
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || target <= 0) { setV(target); return; }
    let raf = 0; const dur = 700; let t0 = 0;
    setV(0);
    const step = (t: number) => { if (!t0) t0 = t + delay; const k = Math.min(1, Math.max(0, (t - t0) / dur)); setV(Math.round(target * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, key, delay]);
  return v;
}
function Num({ v, k, delay }: { v: number; k: string; delay: number }) { return <>{n0(useCount(v, k, delay))}</>; }

export function FunnelChart({ f, todosHref }: { f: F; todosHref: string }) {
  const devs = (f.devices ?? []).filter((d) => d.cart > 0 && d.device !== 'TABLET');
  const [view, setView] = useState<string>('ALL');
  const hasDev = devs.length > 1;
  const d = view === 'ALL' || !hasDev ? { clicks: f.clicks, cart: f.cart, checkout: f.checkout, purchase: f.purchase } : (() => { const x = devs.find((v) => v.device === view)!; return { clicks: x.clicks, cart: x.cart, checkout: x.checkout ?? 0, purchase: x.purchase }; })();
  const hasCo = !!f.measured?.checkout && d.checkout > 0;
  const few = d.cart < FUNNEL_LIMITS.minCart;

  const stages = [
    { label: 'Winkelwagen', v: d.cart, sub: '' },
    ...(hasCo ? [{ label: 'Checkout', v: d.checkout, sub: `${p0(d.checkout / d.cart)} van de wagens` }] : []),
    { label: 'Aankoop', v: d.purchase, sub: `${p0(d.cart ? d.purchase / d.cart : 0)} van de wagens` }
  ];
  const cartAb = d.cart ? 1 - d.purchase / d.cart : 0;
  const coAb = hasCo && d.checkout ? 1 - d.purchase / d.checkout : 0;
  const preAb = hasCo && d.cart ? 1 - d.checkout / d.cart : 0;
  // Overgangen met afhakers; rood als boven de grens en genoeg data
  const drops = hasCo
    ? [{ text: `${p0(preAb)} haakt af voor de checkout`, note: '', bad: false, card: 'funnel-cart' },
       { text: `${p0(coAb)} haakt af in de checkout`, note: `grens ${p0(FUNNEL_LIMITS.checkout)}`, bad: !few && coAb > FUNNEL_LIMITS.checkout, card: 'funnel-checkout' }]
    : [{ text: `${p0(cartAb)} haakt af`, note: `grens ${p0(FUNNEL_LIMITS.cart)}`, bad: !few && cartAb > FUNNEL_LIMITS.cart, card: 'funnel-cart' }];
  const cartBad = !few && cartAb > FUNNEL_LIMITS.cart;
  const worst = drops.filter((x) => x.bad).length > 1 ? (coAb >= preAb ? 1 : 0) : drops.findIndex((x) => x.bad);

  // Geometrie: breedte evenredig met het aantal, minimaal 8% zodat de laatste stap zichtbaar blijft
  const W = 260, CX = 380, H = 58, GAP = 8, TOP = 4, LX = 222, RX = 540;
  const w = (v: number) => Math.max(0.08, d.cart ? v / d.cart : 0) * W;
  const height = TOP + stages.length * (H + GAP);

  const key = `${view}`;
  // Stippen als kopers: per lek verdwijnt een deel naar buiten, in dezelfde verhouding als de cijfers
  const uid = useId().replace(/[^a-z0-9]/gi, '');
  const N = 12, DUR = 4.2;
  const yEnd = TOP + stages.length * (H + GAP) - GAP;
  const legs = drops.map((_, i) => {
    const yT = TOP + (i + 1) * (H + GAP) - GAP / 2;
    const edge = CX + w(stages[i + 1].v) / 2;
    const lost = stages[i].v - stages[i + 1].v;
    return { yT, edge, share: d.cart ? Math.max(0, lost) / d.cart : 0 };
  });
  const counts = legs.map((l) => Math.round(l.share * N));
  while (counts.reduce((t, c) => t + c, 0) > N - (d.purchase > 0 ? 1 : 0)) { const m = counts.indexOf(Math.max(...counts)); counts[m]--; }
  const types: number[] = [];
  counts.forEach((c, i) => { for (let k = 0; k < c; k++) types.push(i); });
  while (types.length < N) types.push(-1);
  // Gelijkmatig door elkaar, niet eerst alle uitvallers van de eerste stap
  const order = types.map((t, i) => ({ t, k: (i * 7) % N })).sort((a, b) => a.k - b.k).map((x) => x.t);
  const y0 = TOP + 4;
  const kf = [
    ...legs.map((l, i) => {
      const fall = Math.round(78 * (l.yT - y0) / (yEnd - y0));
      const out = Math.min(fall + 10, 92);
      return `@keyframes f${uid}${i}{0%{transform:translate(0,0);opacity:0;fill:#fff}6%{opacity:.9}${fall}%{transform:translate(0,${l.yT - y0 - 3}px);fill:#fff}${out}%{transform:translate(${l.edge - CX + 6}px,${l.yT - y0 + 1}px);fill:#e8b04a;opacity:1}100%{transform:translate(${RX - 12 - CX}px,${l.yT - y0 + 14}px);fill:#e8b04a;opacity:0}}`;
    }),
    `@keyframes f${uid}p{0%{transform:translate(0,0);opacity:0}6%{opacity:.9}90%{transform:translate(0,${yEnd - y0 - 8}px);opacity:.9}100%{transform:translate(0,${yEnd - y0}px);opacity:0}}`
  ].join('');
  const jitter = [-8, 4, -2, 9, -6, 2, 7, -4, 0, 5, -9, 3];
  const options: [string, string][] = [['ALL', 'Alles'], ['MOBILE', 'Mobiel'], ['DESKTOP', 'Desktop']];
  return (
    <div className="fnl">
      <div className="fnl-head">
        <span className="small">{d.clicks ? `Uit ${n0(d.clicks)} klikken legt ${p0(d.cart / d.clicks)} iets in de winkelwagen` : ''}</span>
        <div className="seg" role="group" aria-label="Apparaat">
          {options.map(([k, l]) => (
            <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>
          ))}
        </div>
      </div>
      {view !== 'ALL' && !hasDev && <p className="small fnl-note-dev" role="status">De cijfers per apparaat komen na de volgende analyse. Tot die tijd zie je hier alles.</p>}

      <svg key={key} viewBox={`0 0 760 ${height}`} width="100%" role="img" aria-label={`Trechter: ${stages.map((s) => `${s.label} ${s.v}`).join(', ')}. ${p0(cartAb)} van de winkelwagens wordt geen aankoop.`} className={few ? 'few' : ''}>
        {stages.map((s, i) => {
          const y = TOP + i * (H + GAP);
          const top = w(s.v), next = i < stages.length - 1 ? w(stages[i + 1].v) : top * 0.82;
          return (
            <g key={s.label}>
              <path className="fnl-stage" style={{ animationDelay: `${i * 160}ms` }} d={`M${CX - top / 2} ${y} H${CX + top / 2} L${CX + next / 2} ${y + H} H${CX - next / 2} Z`} fill={few ? '#c9ced8' : FILL[Math.min(i, FILL.length - 1)]} />
              <text x={LX} y={y + 22} textAnchor="end" className="fnl-label">{s.label}</text>
              <text x={LX} y={y + 42} textAnchor="end" className="fnl-num"><Num v={s.v} k={key} delay={i * 160} />{s.sub ? <tspan className="fnl-sub"> · {s.sub}</tspan> : null}</text>
            </g>
          );
        })}
        {drops.map((x, i) => {
          const y = TOP + (i + 1) * (H + GAP) - GAP / 2;
          const edge = CX + w(stages[i + 1].v) / 2 + 12;
          return (
            <g key={i} className={`fnl-dropg ${x.bad ? 'fnl-bad' : 'fnl-ok'} ${i === worst ? 'worst' : ''}`} style={{ animationDelay: `${stages.length * 160 + i * 140}ms` }}>
              <path d={`M${edge - 6} ${y} C ${edge + 40} ${y}, ${RX - 60} ${y + 8}, ${RX - 12} ${y + 14}`} fill="none" className="fnl-leak" />
              <text x={RX} y={y - 4} className="fnl-drop">{x.text}</text>
              <text x={RX} y={y + 14} className="fnl-note">{x.bad && i === worst ? `${x.note} · grootste lek` : x.note}</text>
            </g>
          );
        })}
        {!few && (
          <g className="fnl-dots" aria-hidden="true">
            <style>{kf + `.fnl-dot-${uid}{animation-duration:${DUR}s;animation-iteration-count:infinite;animation-timing-function:linear;opacity:0}`}</style>
            {order.map((t, i) => (
              <circle key={i} className={`fnl-dot-${uid}`} cx={CX + jitter[i % jitter.length]} cy={y0} r={3}
                style={{ animationName: t === -1 ? `f${uid}p` : `f${uid}${t}`, animationDelay: `${0.9 + (i * DUR) / N}s`, fill: '#fff' }} />
            ))}
          </g>
        )}
      </svg>
      <div className={`fnl-foot ${cartBad ? 'bad' : ''}`}>
        {few
          ? <span>Te weinig data om iets over te zeggen: minder dan {FUNNEL_LIMITS.minCart} winkelwagens in 30 dagen.</span>
          : <>
              <span><strong>{p0(cartAb)}</strong> van de winkelwagens wordt geen aankoop{cartBad ? ` (grens ${p0(FUNNEL_LIMITS.cart)})` : ''}.</span>
              {(cartBad || drops.some((x) => x.bad)) && (view === 'ALL' || !hasDev) && <Link href={`${todosHref}#card-${drops[Math.max(0, worst)].card}`} className="fnl-link">Bekijk oorzaken en wat het oplevert</Link>}
            </>}
      </div>
    </div>
  );
}
