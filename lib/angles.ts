// De Brandness klantvragen: zes vragen die een klant stelt voor hij koopt. Gedeeld door server en scherm, zonder afhankelijkheden.

export type AngleKey = 'probleem' | 'waarde' | 'usps' | 'extras' | 'bewijs' | 'risico';
export type AngleItem = { text: string; bron?: string; issues?: string[]; uniek?: boolean };
export type Angles = Record<AngleKey, AngleItem[]>;
export type HighlightCat = 'levering' | 'zekerheid' | 'service' | 'aanbod' | 'prijs' | 'bewijs';
export type Highlight = { text: string; bron?: string; issues?: string[]; cat?: HighlightCat };

// De Brandness klantvragen: zes vragen die een klant zich stelt voordat hij koopt of contact opneemt.
// De sleutels blijven gelijk zodat opgeslagen profielen blijven werken.
export const ANGLES: { key: AngleKey; label: string; vraag: string; hint: string }[] = [
  { key: 'probleem', label: 'Zoekvraag', vraag: 'Hebben ze wat ik zoek?', hint: 'Waar de klant naar zoekt of wat hij wil oplossen, in de woorden die hij zelf intypt' },
  { key: 'waarde', label: 'Opbrengst', vraag: 'Wat heb ik eraan?', hint: 'Het resultaat voor de klant in één korte zin, niet wat het bedrijf doet' },
  { key: 'usps', label: 'Waarom hier', vraag: 'Waarom hier en niet elders?', hint: 'Wat alleen dit bedrijf kan zeggen, met iets op de site dat het aantoont' },
  { key: 'extras', label: 'Gemak', vraag: 'Hoe makkelijk is het?', hint: 'Levering, advies, persoonlijk contact of service, met cijfers waar het kan' },
  { key: 'bewijs', label: 'Bewijs', vraag: 'Klopt wat ze beloven?', hint: 'Reviewscore en aantal reviews, aantal klanten, jaren ervaring, keurmerken' },
  { key: 'risico', label: 'Zekerheid', vraag: 'Wat als het niet bevalt?', hint: 'Retour, garantie, bedenktijd of betalen, met de precieze voorwaarde' }
];

export const HL_CATS: [HighlightCat, string][] = [['levering', 'Levering'], ['zekerheid', 'Zekerheid'], ['service', 'Service en advies'], ['aanbod', 'Aanbod'], ['prijs', 'Prijs en voordeel'], ['bewijs', 'Bewijs']];
const LEGACY: Record<string, HighlightCat> = { vertrouwen: 'bewijs', waarde: 'prijs', snelheid: 'levering', kenmerk: 'aanbod', risico: 'zekerheid' };
export const normCat = (c: unknown): HighlightCat => {
  const k = String(c ?? '');
  return (HL_CATS.some(([x]) => x === k) ? k : LEGACY[k] ?? 'aanbod') as HighlightCat;
};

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
        else if (STANDAARD.test(t)) { uniek = false; issues.push('Standaardclaim: concurrenten kunnen dit ook. Zet het bij Zekerheid of Gemak'); }
        else if (uniek === undefined) uniek = true;
      }
      if (k === 'bewijs' && t && !/\d/.test(t)) issues.push('Bewijs zonder cijfer overtuigt weinig, voeg een score of aantal toe');
      return { ...it, issues: [...new Set(issues)], ...(k === 'usps' ? { uniek } : {}) };
    });
  });
  return out;
}

export function gapsFor(a: Angles, h: Highlight[]): string[] {
  const g: string[] = [];
  if (!a.waarde.length) g.push('Geen opbrengst gevonden. Wat heeft de klant eraan? Eén korte zin met het resultaat.');
  if (!a.usps.some((u) => u.uniek && !(u.issues ?? []).length)) g.push('Nog niets gevonden waarom de klant juist hier moet kopen. Denk aan specialisatie, eigen productie, exclusieve merken of een levertijd met een concreet getal.');
  if (!a.bewijs.some((b) => /\d/.test(b.text))) g.push('Geen bewijs met cijfers gevonden. Vul de reviewscore en het aantal reviews in, of het aantal klanten of jaren ervaring.');
  if (!a.risico.length) g.push('Geen zekerheid gevonden. Vul de retourtermijn, garantie of betaalmogelijkheden in.');
  if (!a.probleem.length) g.push('Geen zoekvraag gevonden. Optioneel, maar sterk voor zoekwoorden die een vraag of probleem bevatten.');
  const cats = new Set(h.map((x) => normCat(x.cat)));
  if (h.length < 4) g.push(`Maar ${h.length} highlights. Zorg voor minimaal 4, elk met een ander voordeel.`);
  else if (cats.size < 3) g.push('De highlights zeggen bijna allemaal hetzelfde. Mix levering, zekerheid, service, aanbod, prijs en bewijs.');
  return g;
}

// Tekst voor de schrijvers: per klantvraag de bruikbare zinnen
export function anglesText(a: Angles | null | undefined): string {
  if (!a) return '';
  return ANGLES.map(({ key, label }) => {
    const ok = (a[key] ?? []).filter((i) => i.text && !(i.issues ?? []).some((x) => x.startsWith('Gewone service')) && (key !== 'usps' || i.uniek));
    return ok.length ? `${label}: ${ok.map((i) => i.text).join('; ')}` : '';
  }).filter(Boolean).join('\n');
}
