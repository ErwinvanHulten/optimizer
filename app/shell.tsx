'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export type ShellAccount = { id: string; naam: string; model: string; score: number | null; status: string; letOp: boolean; taken: number; zoektermen: number; auto: number; fout: boolean };

const P: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  taken: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  zoek: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5',
  ads: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5',
  box: 'M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8',
  bied: 'M4 19h16M7 16V10M12 16V6M17 16v-4',
  auto: 'M13 2 4 14h7l-1 8 9-12h-7z',
  log: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  set: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  klanten: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  plus: 'M12 5v14M5 12h14',
  uit: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  menu: 'M3 6h18M3 12h18M3 18h18',
  chev: 'M7 10l5 5 5-5'
};
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[name]} /></svg>;
}

function dotOf(a: ShellAccount) {
  if (a.status === 'pending') return 'grey';
  if (a.fout || a.letOp) return 'red';
  if (a.score == null) return 'grey';
  return a.score < 65 ? 'red' : a.score < 80 ? 'amber' : 'green';
}

function Switcher({ accounts, current, canAdd = true }: { accounts: ShellAccount[]; current: ShellAccount | null; canAdd?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const list = useMemo(() => accounts.filter((a) => a.naam.toLowerCase().includes(q.trim().toLowerCase())), [accounts, q]);
  return (
    <div className="sw" ref={box}>
      <button className="sw-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="true">
        {current ? <span className={`dot ${dotOf(current)}`} aria-hidden="true" /> : null}
        <span className="sw-name">{current ? current.naam : 'Kies een klant'}</span>
        <Icon name="chev" size={16} />
      </button>
      {open && (
        <div className="sw-pop" role="dialog" aria-label="Klant kiezen">
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoek een klant" aria-label="Zoek een klant" />
          <ul>
            {list.map((a) => (
              <li key={a.id}>
                <Link href={`/team/accounts/${a.id}`} onClick={() => { setOpen(false); setQ(''); }} className={current?.id === a.id ? 'on' : ''}>
                  <span className={`dot ${dotOf(a)}`} aria-hidden="true" />
                  <span className="sw-n">{a.naam}</span>
                  <span className="sw-s">{a.status === 'pending' ? 'wacht' : a.score ?? '–'}</span>
                </Link>
              </li>
            ))}
            {list.length === 0 && <li className="small" style={{ padding: '8px 10px' }}>Geen klant gevonden</li>}
          </ul>
          {canAdd && <Link href="/team/accounts/new" className="sw-add" onClick={() => setOpen(false)}><Icon name="plus" size={16} /> Account toevoegen</Link>}
        </div>
      )}
    </div>
  );
}

function Item({ href, icon, label, on, count, tone }: { href: string; icon: string; label: string; on: boolean; count?: number; tone?: 'ok' | 'warn' }) {
  return (
    <Link href={href} className={`side-item ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}>
      <Icon name={icon} /><span>{label}</span>
      {!!count && <span className={`side-count ${tone ?? ''}`}>{count}</span>}
    </Link>
  );
}

export function Sidebar({ accounts, appName, userName, staff = true, admin = false, workspace = '', billing = false }: { accounts: ShellAccount[]; appName: string; userName: string; staff?: boolean; admin?: boolean; workspace?: string; billing?: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const m = path.match(/^\/team\/accounts\/([0-9a-f-]{36})/);
  const current = m ? accounts.find((a) => a.id === m[1]) ?? null : null;
  const base = current ? `/team/accounts/${current.id}` : '';
  const is = (...subs: string[]) => subs.some((s) => (s === '' ? path === base : path.startsWith(`${base}/${s}`)));
  const totalOpen = accounts.reduce((t, a) => t + a.taken, 0);

  return (
    <>
      <div className="mbar">
        <button className="mbar-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="side" aria-label="Menu"><Icon name="menu" size={22} /></button>
        <span className="logo">brandness<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 10 L10 10 L10 0 Z" fill="#fcdb3b" /></svg></span>
      </div>
      <aside id="side" className={`side ${open ? 'open' : ''}`}>
        <Link href="/team" className="side-brand">
          <span className="logo">brandness<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 10 L10 10 L10 0 Z" fill="#fcdb3b" /></svg></span>
          <span className="side-app">{appName}</span>
        </Link>

        <div className="side-sec">
          <div className="side-label">Klant</div>
          <Switcher accounts={accounts} current={current} canAdd={staff} />
        </div>

        {current && (
          <nav className="side-nav" aria-label={`Menu ${current.naam}`}>
            <Item href={base} icon="home" label="Overzicht" on={is('')} />
            <Item href={`${base}/todos`} icon="taken" label="Taken" on={is('todos', 'basis')} count={current.taken} />
            <Item href={`${base}/zoektermen`} icon="zoek" label="Zoektermen" on={is('zoektermen')} count={current.zoektermen} />
            {current.model === 'ecommerce' && <Item href={`${base}/producten`} icon="box" label="Producten" on={is('producten')} />}
            <Item href={`${base}/teksten`} icon="ads" label="Advertenties" on={is('teksten', 'opzetten')} />
            <Item href={`${base}/biedstrategie`} icon="bied" label="Biedstrategie" on={is('biedstrategie')} />
            <Item href={`${base}/automatiseringen`} icon="auto" label="Automatiseringen" on={is('automatiseringen')} count={current.auto} tone="ok" />
            <Item href={`${base}/logboek`} icon="log" label="Logboek" on={is('logboek')} />
            <Item href={`${base}/instellingen`} icon="set" label="Instellingen" on={is('instellingen')} />
          </nav>
        )}

        <nav className="side-nav side-team" aria-label="Team">
          <div className="side-label">{admin && workspace ? workspace : staff ? 'Team' : 'Mijn omgeving'}</div>
          <Item href="/team" icon="klanten" label={staff ? 'Alle klanten' : 'Mijn accounts'} on={path === '/team'} count={totalOpen} />
          {staff && <Item href="/team/automatiseringen" icon="auto" label="Automatiseringen" on={path.startsWith('/team/automatiseringen')} />}
          {staff && <Item href="/team/accounts/new" icon="plus" label="Account toevoegen" on={path === '/team/accounts/new'} />}
          {staff && <Item href="/team/instellingen" icon="set" label="Instellingen" on={path.startsWith('/team/instellingen')} />}
          {billing && <Item href="/team/abonnement" icon="set" label="Abonnement" on={path.startsWith('/team/abonnement')} />}
          {admin && <Item href="/team/beheer" icon="klanten" label="Beheer" on={path === '/team/beheer'} />}
          {admin && <Item href="/team/beheer/pakketten" icon="box" label="Pakketten" on={path.startsWith('/team/beheer/pakketten')} />}
        </nav>

        <div className="side-foot">
          <span className="side-user">{userName}</span>
          <form action="/auth/signout" method="post"><button type="submit" className="side-out" aria-label="Uitloggen" title="Uitloggen"><Icon name="uit" size={17} /></button></form>
        </div>
      </aside>
      {open && <div className="side-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
    </>
  );
}

/* Subnavigatie binnen een onderdeel (Taken, Advertenties) */
export function SubNav({ id, counts }: { id: string; counts: { basis: number | string | null; todos: number } }) {
  const path = usePathname();
  const base = `/team/accounts/${id}`;
  const groups: Record<string, { href: string; label: string; count?: number | string | null }[]> = {
    taken: [{ href: `${base}/todos`, label: "To-do's", count: counts.todos }, { href: `${base}/basis`, label: 'Basis op orde', count: counts.basis }],
    ads: [{ href: `${base}/teksten`, label: 'Teksten verbeteren' }, { href: `${base}/opzetten`, label: 'Nieuwe campagne' }]
  };
  const g = path.startsWith(`${base}/todos`) || path.startsWith(`${base}/basis`) ? groups.taken : path.startsWith(`${base}/teksten`) || path.startsWith(`${base}/opzetten`) ? groups.ads : null;
  if (!g) return null;
  return (
    <nav className="subnav" aria-label="Onderdeel">
      {g.map((t) => {
        const on = path.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>
            {t.label}{t.count !== undefined && t.count !== null && t.count !== 0 && <span className={`side-count ${t.count === '✓' ? 'ok' : ''}`}>{t.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
