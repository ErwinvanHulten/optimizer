export const eur = (n: number | null | undefined, d = 0) =>
  n == null || !isFinite(n) ? '–' : '€ ' + n.toLocaleString('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d });
export const num = (n: number | null | undefined, d = 2) =>
  n == null || !isFinite(n) ? '–' : n.toLocaleString('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d });
export const pct = (n: number | null | undefined, d = 0) =>
  n == null || !isFinite(n) ? '–' : (n * 100).toLocaleString('nl-NL', { maximumFractionDigits: d }) + '%';
export const cleanCid = (s: string) => s.replace(/[^0-9]/g, '');
export const fmtCid = (s: string) => s.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
export const dateNl = (s: string | Date) =>
  new Date(s).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });
