// Startlijst irrelevante woorden. Eigen Nederlandse lijst van Brandness, geen kopie van een externe catalogus.
// Nooit blind toepassen: elk woord wordt getoetst aan de data van het account en door een gebruiker goedgekeurd.
export type StarterWord = { word: string; category: string; model: 'all' | 'ecommerce' | 'leadgen' };

export const STARTER: StarterWord[] = [
  // Werk en vacatures
  ...['vacature', 'vacatures', 'werken bij', 'baan', 'banen', 'sollicitatie', 'solliciteren', 'stage', 'stageplek', 'bijbaan', 'salaris', 'cao'].map((w) => ({ word: w, category: 'Werk en vacatures', model: 'all' as const })),
  // Gratis en zelf doen
  ...['gratis', 'zelf maken', 'zelf doen', 'diy', 'hoe maak je', 'zelfbouw', 'bouwtekening'].map((w) => ({ word: w, category: 'Gratis en zelf doen', model: 'all' as const })),
  // Informatie zoeken
  ...['betekenis', 'wikipedia', 'wat is', 'definitie', 'synoniem', 'vertaling', 'uitleg'].map((w) => ({ word: w, category: 'Informatie zoeken', model: 'all' as const })),
  // Leren en opleiding
  ...['cursus', 'opleiding', 'training', 'certificaat', 'examen', 'studie', 'mbo', 'hbo'].map((w) => ({ word: w, category: 'Leren en opleiding', model: 'leadgen' as const })),
  // Voorbeelden en sjablonen
  ...['voorbeeld', 'voorbeelden', 'sjabloon', 'template', 'format', 'pdf'].map((w) => ({ word: w, category: 'Voorbeelden en sjablonen', model: 'leadgen' as const })),
  // Tweedehands
  ...['tweedehands', '2e hands', 'gebruikt', 'gebruikte', 'occasion', 'refurbished', 'marktplaats', '2dehands'].map((w) => ({ word: w, category: 'Tweedehands', model: 'ecommerce' as const })),
  // Huren en lenen
  ...['huren', 'verhuur', 'te huur', 'lease', 'leasen', 'lenen'].map((w) => ({ word: w, category: 'Huren en lenen', model: 'ecommerce' as const })),
  // Reparatie en handleiding
  ...['reparatie', 'repareren', 'kapot', 'storing', 'handleiding', 'onderdelen', 'reserveonderdelen'].map((w) => ({ word: w, category: 'Reparatie en handleiding', model: 'ecommerce' as const })),
  // Zakelijke inkoop
  ...['groothandel', 'wholesale', 'bulk', 'partij', 'inkoop', 'b2b'].map((w) => ({ word: w, category: 'Zakelijke inkoop', model: 'ecommerce' as const }))
];

export type StarterEvidence = {
  word: string; category: string;
  cost: number; clicks: number; conv: number;           // zoektermen met dit woord, 30 dagen
  convTerms: string[];                                  // zoektermen met dit woord die converteerden
  keyword: boolean;                                     // komt voor in een actief zoekwoord
  examples: { term: string; cost: number; clicks: number }[];
};

const has = (text: string, word: string) => (' ' + text.toLowerCase() + ' ').includes(' ' + word + ' ');

// Toets elk woord aan de zoektermen en zoekwoorden van het account
export function starterEvidence(
  words: StarterWord[],
  model: 'ecommerce' | 'leadgen',
  terms: { term: string; cost: number; clicks: number; conv: number }[],
  keywords: Set<string>,
  negatives: Set<string>
): StarterEvidence[] {
  const kw = [...keywords];
  return words
    .filter((w) => w.model === 'all' || w.model === model)
    .filter((w) => !negatives.has(w.word))
    .map((w) => {
      const hits = terms.filter((t) => has(t.term, w.word));
      const conv = hits.filter((t) => t.conv > 0);
      return {
        word: w.word, category: w.category,
        cost: Math.round(hits.reduce((s, t) => s + t.cost, 0) * 100) / 100,
        clicks: hits.reduce((s, t) => s + t.clicks, 0),
        conv: Math.round(conv.reduce((s, t) => s + t.conv, 0) * 10) / 10,
        convTerms: conv.slice(0, 5).map((t) => t.term),
        keyword: kw.some((k) => has(k, w.word)),
        examples: hits.sort((a, b) => b.cost - a.cost).slice(0, 5).map((t) => ({ term: t.term, cost: Math.round(t.cost * 100) / 100, clicks: t.clicks }))
      };
    });
}

// Vroeg signaal: zoektermen met een woord uit de bibliotheek, al vanaf de eerste klik, zonder conversie
export function earlySignals(
  words: string[],
  terms: { term: string; cost: number; clicks: number; conv: number }[],
  skip: Set<string>
) {
  return words.filter((w) => !skip.has(w)).map((w) => {
    const hits = terms.filter((t) => t.clicks > 0 && has(t.term, w));
    if (!hits.length || hits.some((t) => t.conv > 0)) return null;
    return {
      word: w, cost: Math.round(hits.reduce((s, t) => s + t.cost, 0) * 100) / 100, clicks: hits.reduce((s, t) => s + t.clicks, 0),
      terms: hits.sort((a, b) => b.cost - a.cost).slice(0, 10).map((t) => ({ term: t.term, cost: Math.round(t.cost * 100) / 100, clicks: t.clicks }))
    };
  }).filter(Boolean).sort((a, b) => b!.cost - a!.cost) as { word: string; cost: number; clicks: number; terms: { term: string; cost: number; clicks: number }[] }[];
}
