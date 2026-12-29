// Zoekwoordinvoeging in advertentieteksten: {Keyword:standaardtekst}. Zonder afhankelijkheden, ook voor het scherm.

export const KI_RE = /\{(keyword|Keyword|KeyWord|KEYWord|KeyWORD|KEYWORD):([^{}]*)\}/g;

// De tekst zoals Google hem toont als het zoekwoord niet past: de standaardtekst
export const shownText = (t: string) => String(t ?? '').replace(KI_RE, '$2');
export const shownLen = (t: string) => shownText(t).length;
export const hasKi = (t: string) => new RegExp(KI_RE.source).test(String(t ?? ''));

export function kiProblem(t: string): string | null {
  const s = String(t ?? '');
  if (!s.includes('{') && !s.includes('}')) return null;
  const rest = s.replace(KI_RE, '');
  if (rest.includes('{') || rest.includes('}')) return 'Zoekwoordinvoeging klopt niet, schrijf het als {Keyword:standaardtekst}';
  const m = [...s.matchAll(KI_RE)];
  if (m.length > 1) return 'Maximaal één zoekwoordinvoeging per tekst';
  if (m.some((x) => !x[2].trim())) return 'Zoekwoordinvoeging zonder standaardtekst';
  return null;
}
