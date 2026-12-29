// Aanbod in zes invalshoeken. Gedeeld door server en scherm, zonder afhankelijkheden.

export type AngleKey = 'probleem' | 'waarde' | 'usps' | 'extras' | 'bewijs' | 'risico';
export type AngleItem = { text: string; bron?: string; issues?: string[]; uniek?: boolean };
export type Angles = Record<AngleKey, AngleItem[]>;
export type HighlightCat = 'vertrouwen' | 'waarde' | 'snelheid' | 'kenmerk' | 'risico';
export type Highlight = { text: string; bron?: string; issues?: string[]; cat?: HighlightCat };

export const ANGLES: { key: AngleKey; label: string; vraag: string; hint: string }[] = [
  { key: 'probleem', label: 'Probleem', vraag: 'Snap je waar ik tegenaan loop?', hint: 'De zorg of ergernis van de klant, in zijn eigen woorden' },
  { key: 'waarde', label: 'Waardepropositie', vraag: 'Wat bieden jullie?', hint: 'Wat je krijgt en het belangrijkste resultaat, binnen 5 seconden te snappen' },
  { key: 'usps', label: 'Onderscheidend', vraag: 'Waarom jullie en niet een ander?', hint: 'Alleen wat een concurrent niet kan claimen, met bewijs' },
  { key: 'extras', label: 'Extra waarde', vraag: 'Wat krijg ik er nog bij?', hint: 'Wat inbegrepen is, met aantallen waar het kan' },
  { key: 'bewijs', label: 'Vertrouwen', vraag: 'Kan ik jullie vertrouwen?', hint: 'Reviewscore, aantal klanten, keurmerken, jaren ervaring, met cijfers' },
  { key: 'risico', label: 'Zonder risico', vraag: 'En als het tegenvalt?', hint: 'Retour, bedenktijd, garantie, veilig betalen, met de precieze voorwaarden' }
];

export const HL_CATS: [HighlightCat, string][] = [['vertrouwen', 'Vertrouwen'], ['waarde', 'Waarde'], ['snelheid', 'Snelheid'], ['kenmerk', 'Kenmerk'], ['risico', 'Zonder risico']];

export const emptyAngles = (): Angles => ({ probleem: [], waarde: [], usps: [], extras: [], bewijs: [], risico: [] });

// Wat bijna elke webshop kan zeggen: nooit onderscheidend
const STANDAARD = /gratis (verzend|bezorg|verzonden|bezorgd)|bedenktijd|retour|ruilen|veilig (betalen|bestellen)|achteraf betalen|ideal|klarna|klantenservice|breed assortiment|groot assortiment|snel(le)? (levering|geleverd|bezorgd)|voor \d+[:.]?\d* (uur )?besteld|morgen in huis|track.{0,3}trace|kopersbescherming|keurmerk|thuiswinkel|trusted shops/i;
// Gewone service: hoort helemaal niet in een advertentie
const BASIS = /bevestiging per (mail|e-?mail)|orderbevestiging|levertijd (staat|per product|vermeld)|laten (we|wij) (het )?(je|u) weten|contactformulier|account aanmaken|nieuwsbrief/i;

export function judgeAngles(a: Angles): Angles {
  const out = emptyAngles();
  (Object.keys(out) as AngleKey[]).forEach((k) => {
    out[k] = (a[k] ?? []).map((it) => {
      const issues = [...(it.issues ?? [])];
      const t = it.text ?? '';
      if (t.length > 30) issues.push(`${t.length} tekens, als kop maximaal 30`);
      if (BASIS.test(t)) issues.push('Gewone service, voegt niets toe in een advertentie');
      let uniek = it.uniek;
      if (k === 'usps') {
        if (BASIS.test(t)) uniek = false;
        else if (STANDAARD.test(t)) { uniek = false; issues.push('Standaardclaim: concurrenten kunnen dit ook. Zet het bij Zonder risico of Extra waarde'); }
        else if (uniek === undefined) uniek = true;
      }
      if (k === 'bewijs' && t && !/\d/.test(t)) issues.push('Zonder cijfer is vertrouwen zwak, voeg een score of aantal toe');
      return { ...it, issues: [...new Set(issues)], ...(k === 'usps' ? { uniek } : {}) };
    });
  });
  return out;
}

export function gapsFor(a: Angles, h: Highlight[]): string[] {
  const g: string[] = [];
  if (!a.waarde.length) g.push('Geen heldere waardepropositie gevonden. Omschrijf in één zin wat de klant krijgt en wat het oplevert.');
  if (!a.usps.some((u) => u.uniek && !(u.issues ?? []).length)) g.push('Geen echt onderscheidend voordeel gevonden. Wat kan deze klant zeggen dat een concurrent niet kan? Denk aan specialisatie, eigen productie, exclusieve merken, snelheid met cijfers.');
  if (!a.bewijs.some((b) => /\d/.test(b.text))) g.push('Geen vertrouwen met cijfers gevonden. Vul de reviewscore en het aantal reviews in, of het aantal klanten of jaren ervaring.');
  if (!a.risico.length) g.push('Niets gevonden dat het risico wegneemt. Vul de retourtermijn, garantie of betaalmogelijkheden in.');
  if (!a.probleem.length) g.push('Geen probleem of zorg van de klant gevonden. Optioneel, maar sterk voor zoekwoorden met een vraag.');
  const cats = new Set(h.map((x) => x.cat).filter(Boolean));
  if (h.length < 4) g.push(`Maar ${h.length} highlights. Zorg voor minimaal 4, elk met een ander voordeel.`);
  else if (cats.size < 3) g.push('De highlights zeggen bijna allemaal hetzelfde soort voordeel. Mix vertrouwen, waarde, snelheid, kenmerken en zonder risico.');
  return g;
}

// Tekst voor de schrijvers: per invalshoek de bruikbare zinnen
export function anglesText(a: Angles | null | undefined): string {
  if (!a) return '';
  return ANGLES.map(({ key, label }) => {
    const ok = (a[key] ?? []).filter((i) => i.text && !(i.issues ?? []).some((x) => x.startsWith('Gewone service')) && (key !== 'usps' || i.uniek));
    return ok.length ? `${label}: ${ok.map((i) => i.text).join('; ')}` : '';
  }).filter(Boolean).join('\n');
}
