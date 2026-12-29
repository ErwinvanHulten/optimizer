export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || 'Optimizer';

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="logo" style={dark ? { color: '#1f2b47' } : undefined}>
      brandness
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 10 L10 10 L10 0 Z" fill="#fcdb3b" /></svg>
    </span>
  );
}

// De navigatie zit nu in de zijbalk (app/shell.tsx). Deze component blijft bestaan zodat oude imports niet breken.
export function TeamHeader(_: { active: 'overzicht' | 'nieuw' | 'account' | 'instellingen' | 'automatiseringen' }) {
  return null;
}

export function scoreClass(s: number | null | undefined) {
  if (s == null) return '';
  return s < 65 ? 's-red' : s < 80 ? 's-amber' : 's-green';
}
