import Link from 'next/link';

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || 'Optimizer';

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="logo" style={dark ? { color: '#1f2b47' } : undefined}>
      brandness
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 10 L10 10 L10 0 Z" fill="#fcdb3b" /></svg>
    </span>
  );
}

export function TeamHeader({ active }: { active: 'overzicht' | 'nieuw' | 'account' | 'instellingen' | 'automatiseringen' }) {
  return (
    <header className="top">
      <Link href="/team" style={{ display: 'flex', alignItems: 'center', textDecoration: 'none' }}>
        <Logo /><span className="badge-app">{APP_NAME}</span>
      </Link>
      <nav className="nav" aria-label="Hoofdmenu">
        <Link href="/team" className={active === 'overzicht' ? 'on' : ''}>Alle klanten</Link>
        <Link href="/team/automatiseringen" className={active === 'automatiseringen' ? 'on' : ''}>Automatiseringen</Link>
        <Link href="/team/accounts/new" className={active === 'nieuw' ? 'on' : ''}>Account toevoegen</Link>
        <Link href="/team/instellingen" className={active === 'instellingen' ? 'on' : ''}>Instellingen</Link>
        <form action="/auth/signout" method="post"><button type="submit">Uitloggen</button></form>
      </nav>
    </header>
  );
}

export function scoreClass(s: number | null | undefined) {
  if (s == null) return '';
  return s < 65 ? 's-red' : s < 80 ? 's-amber' : 's-green';
}
