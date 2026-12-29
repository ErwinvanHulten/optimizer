import { shownText, hasKi, kiProblem } from './adtext';
import { judgeAngles, gapsFor, anglesText, emptyAngles, normCat, type Angles, type AngleKey, type Highlight } from './angles';
// Schrijflaag met Claude. Claude schrijft, de code controleert: lengtes, vorm, en of elke claim echt op de website staat.
// Regels: alleen claims die op de site staan, wij vorm, vanuit de klant geschreven, geen bronvermelding, geen streepjes.
import { quoteFound, type Page } from './site';

const MODEL = () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

async function call(system: string, messages: { role: string; content: string }[], maxTokens: number) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY ontbreekt in Vercel. Zonder sleutel kan Claude geen teksten schrijven.');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL(), max_tokens: maxTokens, system, messages })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Claude gaf een fout: ${data?.error?.message ?? res.status}`);
  return { text: (data.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text ?? '').join(''), stop: String(data.stop_reason ?? '') };
}

function extractJson(text: string): any | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const s = body.indexOf('{'), e = body.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try { return JSON.parse(body.slice(s, e + 1)); } catch { return null; }
}

async function ask(system: string, user: string, maxTokens = 4000): Promise<any> {
  const first = await call(system, [{ role: 'user', content: user }], maxTokens);
  const parsed = extractJson(first.text);
  if (parsed) return parsed;
  // Tweede poging: vraag uitsluitend om de JSON, met meer ruimte als het antwoord werd afgekapt
  const second = await call(system, [
    { role: 'user', content: user },
    { role: 'assistant', content: first.text || '(geen tekst)' },
    { role: 'user', content: 'Geef nu uitsluitend de gevraagde JSON terug, zonder uitleg ervoor of erna. Ontbreekt informatie, laat dat veld dan leeg.' }
  ], first.stop === 'max_tokens' ? maxTokens * 2 : maxTokens);
  const again = extractJson(second.text);
  if (again) return again;
  const said = (second.text || first.text).replace(/\s+/g, ' ').trim().slice(0, 240);
  throw new Error(`Claude gaf geen bruikbaar antwoord terug${first.stop === 'max_tokens' ? ' (antwoord afgekapt)' : ''}. Claude zei: "${said || 'niets'}"`);
}

// De website moet genoeg tekst hebben, anders heeft Claude niets om op te bouwen
function needText(pages: Page[]) {
  const total = pages.reduce((t, p) => t + (p.text?.length ?? 0), 0);
  if (total < 300) throw new Error(`De website leverde vrijwel geen tekst op (${pages.length} pagina's, ${total} tekens). Waarschijnlijk wordt de inhoud met JavaScript geladen. Plak de tekst zelf bij Bedrijfsprofiel, onder "Website lukt niet?".`);
}

const RULES = `Schrijfregels, zonder uitzondering:
1. Gebruik alleen feiten en claims die letterlijk op de website staan. Verzin niets: geen levertijden, prijzen, kortingen, aantallen klanten, garanties of keurmerken die niet op de site staan.
2. Geef bij elke tekst in "bron" een kort citaat (4 tot 15 woorden) dat letterlijk van de website komt en de claim onderbouwt. Een algemene call to action zonder claim (zoals "Bekijk het assortiment") krijgt bron "cta".
3. Schrijf vanuit de klant, niet als "kijk ons". Spreek de zoeker aan met je of jouw. Over het bedrijf zelf schrijf je in de wij vorm, nooit ik.
4. Geen streepjes of gedachtestreepjes, geen uitroeptekens in koppen, geen hoofdletters voor nadruk, geen bronvermelding in de tekst.
5. Geen spreekwoorden of clichés. Concreet en specifiek, geen loze woorden als beste, kwaliteit of toonaangevend zonder onderbouwing.
6. Schrijf in de opgegeven taal. Antwoord uitsluitend met geldige JSON, zonder uitleg en zonder codeblok.`;

const site = (pages: Page[], max = 26000) => {
  let out = '', i = 0;
  for (const p of pages) { const block = `\n### ${p.title || p.url}\nURL: ${p.url}\n${p.text}\n`; if (out.length + block.length > max) break; out += block; i++; }
  return out;
};

export type Item = { text: string; bron: string; issues?: string[] };

const BAD_CHARS = /[\u2013\u2014]|(\s-\s)/;
function check(item: Item, max: number, pages: Page[], opts: { headline?: boolean } = {}): Item {
  const issues: string[] = [];
  const t = (item.text ?? '').trim();
  const shown = shownText(t);
  if (!t) issues.push('Leeg');
  if (shown.length > max) issues.push(`${shown.length} tekens, maximaal ${max}`);
  const ki = kiProblem(t);
  if (ki) issues.push(ki);
  if (BAD_CHARS.test(shown) || shown.includes('-')) issues.push('Bevat een streepje');
  if (opts.headline && shown.includes('!')) issues.push('Uitroepteken in kop mag niet');
  if (/\bik\b|\bmijn\b/i.test(shown)) issues.push('Ik vorm');
  if (/[A-Z]{4,}/.test(shown.replace(/\b[A-Z]{2,5}\b/g, ''))) issues.push('Hoofdletters voor nadruk');
  const free = ['cta', 'team', 'zoekwoord'];
  if (item.bron && !free.includes(item.bron) && !quoteFound(item.bron, pages)) issues.push('Bron niet gevonden op de website, controleer de claim');
  if (!item.bron) issues.push('Geen bron opgegeven');
  return { text: t, bron: item.bron ?? '', issues };
}

function dedupe(items: Item[]) {
  const seen = new Set<string>();
  return items.map((i) => { const k = shownText(i.text).toLowerCase(); if (seen.has(k)) return { ...i, issues: [...(i.issues ?? []), 'Dubbel'] }; seen.add(k); return i; });
}

export type Profile = { website: string; description?: string | null; audience?: string | null; usps?: Item[]; highlights?: Highlight[]; angles?: Angles | null; language?: string; countries?: string[] };
const profileText = (p: Profile) => {
  const ang = anglesText(p.angles);
  return `Website: ${p.website}\nOmschrijving: ${p.description ?? ''}\nDoelgroep: ${p.audience ?? ''}\n` +
    (ang ? `Klantvragen (gecontroleerd, gebruik deze zinnen bij voorkeur):\n${ang}` : `USP's: ${(p.usps ?? []).map((u) => u.text).join('; ')}`) +
    `\nHighlights: ${(p.highlights ?? []).map((h) => h.text).join('; ')}`;
};

// 1. Profiel voorstellen uit de website, opgebouwd langs de Brandness klantvragen
export async function suggestProfile(pages: Page[], language = 'nl') {
  needText(pages);
  const r = await ask(`Je bent een senior Google Ads strateeg bij een Nederlands bureau dat eerlijk advies geeft. ${RULES}`,
`Lees de website en beantwoord de zes vragen die een klant zich stelt voordat hij koopt of contact opneemt. Taal: ${language}.
Elke zin moet direct bruikbaar zijn als advertentiekop: maximaal 30 tekens, concreet, vanuit de klant geschreven.

1. probleem (Zoekvraag: hebben ze wat ik zoek?): waar de klant naar zoekt of wat hij wil oplossen, in woorden die hij zelf zou intypen. Alleen als de site daar iets over zegt.
2. waarde (Opbrengst: wat heb ik eraan?): het resultaat voor de klant, niet wat het bedrijf doet. Kort genoeg om in één keer te snappen.
3. usps (Waarom hier: waarom hier en niet elders?): alleen wat dit bedrijf kan zeggen en de meeste concurrenten niet, en wat de site aantoont. Gratis verzending, bedenktijd, retour, veilig betalen, een breed assortiment, snelle levering zonder getal en keurmerken horen hier nooit. Denk aan specialisatie, eigen productie, exclusieve merken, herkomst, aantallen of een levertijd met een concreet getal. Niets sterks gevonden? Geef een lege lijst.
4. extras (Gemak: hoe makkelijk is het?): levering, advies, persoonlijk contact, montage, service, met getallen waar de site die noemt.
5. bewijs (Bewijs: klopt wat ze beloven?): reviewscore en aantal reviews, aantal klanten, jaren ervaring, keurmerken.
6. risico (Zekerheid: wat als het niet bevalt?): retourtermijn, garantie, bedenktijd, betaalmogelijkheden of gratis verzending vanaf een bedrag, met de precieze voorwaarde.

Gewone service hoort nergens: orderbevestiging per mail, levertijd vermeld, bericht bij vertraging, contactformulier.
Per vraag 0 tot 3 zinnen, elk met een letterlijk citaat van de site als bron.

Daarnaast 8 highlights (callouts) van maximaal 25 tekens, elk een ander voordeel, verspreid over de soorten levering, zekerheid, service, aanbod, prijs en bewijs. Geen herhaling van de opbrengst.

Geef JSON: {"description": "2 zinnen wat het bedrijf verkoopt", "audience": "1 tot 2 zinnen wie de klanten zijn, alleen als dat uit de site blijkt", "angles": {"probleem": [{"text": "...", "bron": "..."}], "waarde": [], "usps": [], "extras": [], "bewijs": [], "risico": []}, "highlights": [{"text": "...", "cat": "levering|zekerheid|service|aanbod|prijs|bewijs", "bron": "..."}]}

WEBSITE:${site(pages)}`, 3500);
  const raw = r.angles ?? {};
  const pre = emptyAngles();
  (Object.keys(pre) as AngleKey[]).forEach((k) => { pre[k] = dedupe((raw[k] ?? []).slice(0, 3).map((it: Item) => check(it, 30, pages, { headline: true }))); });
  const angles = judgeAngles(pre);
  const highlights: Highlight[] = dedupe((r.highlights ?? []).slice(0, 8).map((h: any) => check(h, 25, pages))).map((h: Item, i: number) => ({ ...h, cat: normCat(r.highlights?.[i]?.cat) }));
  return {
    description: String(r.description ?? ''), audience: String(r.audience ?? ''),
    angles, highlights, gaps: gapsFor(angles, highlights),
    usps: angles.usps.filter((u) => u.uniek)
  };
}

// Zoekwoordinvoeging hoort in één kop, niet in meerdere
function kiOnce(items: Item[]) {
  let n = 0;
  return items.map((i) => (hasKi(i.text) && ++n > 1 ? { ...i, issues: [...(i.issues ?? []), 'Zoekwoordinvoeging staat al in een andere kop'] } : i));
}

// 2. Responsive search ad: 12 koppen, 4 beschrijvingen, paden
export async function writeRsa(pages: Page[], profile: Profile, adGroup: { name: string; keywords: string[]; finalUrl: string }, language = 'nl') {
  needText(pages);
  const landing = pages.find((p) => p.url.replace(/\/$/, '') === adGroup.finalUrl.replace(/\/$/, ''));
  // Zoekwoordinvoeging alleen als de groep zoekwoorden heeft die als kop kunnen staan
  const useKi = adGroup.keywords.length > 0 && adGroup.keywords.every((k) => k.length <= 30 && !/\d{3,}/.test(k));
  const r = await ask(`Je bent een ervaren Google Ads copywriter bij een Nederlands bureau. ${RULES}`,
`Schrijf één responsive search ad voor deze advertentiegroep. Taal: ${language}.
Advertentiegroep: ${adGroup.name}
Zoekwoorden: ${adGroup.keywords.slice(0, 25).join(', ') || 'onbekend, leid af uit de naam'}
Landingspagina: ${adGroup.finalUrl}

Opbouw van de 12 koppen (elk maximaal 30 tekens, liefst 25 tot 30), langs de Brandness klantvragen:
${useKi ? 'kop 1 met zoekwoordinvoeging: {Keyword:standaardtekst}. De standaardtekst is de productgroep of dienst van deze advertentiegroep in maximaal 30 tekens, en de kop moet ook kloppen als Google het zoekwoord invult. Bron "zoekwoord". Gebruik zoekwoordinvoeging alleen in deze ene kop.' : 'kop 1 het belangrijkste zoekwoord of de productgroep. Geen zoekwoordinvoeging.'}
koppen 2 en 3 de zoekvraag: het zoekwoord of de productgroep met een kenmerk of toepassing erbij,
koppen 4 en 5 de opbrengst voor de klant,
koppen 6 en 7 waarom hier,
kop 8 gemak (levering, advies, service),
kop 9 bewijs met een cijfer,
kop 10 zekerheid (retour, garantie, betalen),
koppen 11 en 12 een concrete actie.
Neem voor koppen 4 tot en met 10 bij voorkeur de zinnen uit de klantvragen hieronder, passend gemaakt voor deze advertentiegroep. Staat iets niet op de site, vul die plek dan met een ander voordeel dat er wel staat.
Geen twee koppen met dezelfde boodschap. Urgentie in hoogstens 2 koppen, en alleen als de site dat onderbouwt.
4 beschrijvingen van maximaal 90 tekens: de eerste met het zoekwoord en een voordeel, de rest voegt nieuwe informatie toe (geen herhaling van koppen), minstens één met een duidelijke call to action.
Twee paden van maximaal 15 tekens, zonder spaties, passend bij de landingspagina.

Geef JSON: {"headlines": [{"text": "...", "bron": "..."}], "descriptions": [{"text": "...", "bron": "..."}], "path1": "...", "path2": "..."}

BEDRIJFSPROFIEL:
${profileText(profile)}

LANDINGSPAGINA:${landing ? site([landing], 6000) : ' (niet in de opgehaalde pagina\'s, gebruik de rest van de site)'}

REST VAN DE WEBSITE:${site(pages.filter((p) => p !== landing), 18000)}`, 3500);
  const headlines = kiOnce(dedupe((r.headlines ?? []).slice(0, 12).map((h: Item) => check(h, 30, pages, { headline: true }))));
  const descriptions = dedupe((r.descriptions ?? []).slice(0, 4).map((d: Item) => check(d, 90, pages)));
  const path = (s: unknown) => String(s ?? '').replace(/\s+/g, '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 15).toLowerCase();
  return { headlines, descriptions, path1: path(r.path1), path2: path(r.path2), finalUrl: adGroup.finalUrl };
}

// 3. Sitelinks en callouts
export async function writeExtensions(pages: Page[], profile: Profile, language = 'nl') {
  needText(pages);
  const urls = pages.map((p) => `${p.url} (${p.title})`).join('\n');
  const r = await ask(`Je bent een ervaren Google Ads specialist bij een Nederlands bureau. ${RULES}`,
`Schrijf extensies voor het hele account. Taal: ${language}.
Sitelinks: 6 stuks. "text" maximaal 25 tekens, "d1" en "d2" elk maximaal 35 tekens, "url" kies uitsluitend uit deze lijst:
${urls}
Callouts: 8 stuks van maximaal 25 tekens, elk een ander voordeel, verspreid over levering, zekerheid, service en advies, aanbod, prijs en voordeel, en bewijs. Gebruik de highlights uit het profiel als basis. Een callout voegt iets toe en herhaalt niet de waardepropositie of de sitelinks.\nSitelinks: elk naar een andere pagina met een ander doel (aanbod bekijken, kiezen of vergelijken, over het bedrijf, service), met beschrijvingen die iets toevoegen aan de linktekst.
Geef JSON: {"sitelinks": [{"text": "...", "d1": "...", "d2": "...", "url": "...", "bron": "..."}], "callouts": [{"text": "...", "bron": "..."}]}

BEDRIJFSPROFIEL:
${profileText(profile)}

WEBSITE:${site(pages)}`, 3000);
  const allowed = new Set(pages.map((p) => p.url.replace(/\/$/, '')));
  const sitelinks = (r.sitelinks ?? []).slice(0, 6).map((s: any) => {
    const base = check({ text: s.text, bron: s.bron }, 25, pages);
    const d1 = check({ text: s.d1, bron: 'cta' }, 35, pages), d2 = check({ text: s.d2, bron: 'cta' }, 35, pages);
    const issues = [...(base.issues ?? []), ...(d1.issues ?? []).map((i) => `Regel 1: ${i}`), ...(d2.issues ?? []).map((i) => `Regel 2: ${i}`)];
    if (!allowed.has(String(s.url ?? '').replace(/\/$/, ''))) issues.push('URL niet gevonden op de website');
    return { text: base.text, d1: d1.text, d2: d2.text, url: String(s.url ?? ''), bron: base.bron, issues };
  });
  const callouts = dedupe((r.callouts ?? []).slice(0, 8).map((c: Item) => check(c, 25, pages)));
  return { sitelinks, callouts };
}

// 4. Plan voor een nieuwe zoekcampagne: advertentiegroepen op thema, zoekwoorden, landingspagina
export async function planSearchCampaign(pages: Page[], profile: Profile, brandTerms: string[], language = 'nl') {
  needText(pages);
  const urls = pages.map((p) => `${p.url} (${p.title})`).join('\n');
  const r = await ask(`Je bent een ervaren Google Ads specialist bij een Nederlands bureau. ${RULES}`,
`Stel een structuur voor voor één nieuwe zoekcampagne zonder merktermen (merk: ${brandTerms.join(', ') || 'onbekend'}). Taal: ${language}.
Groepeer zoekwoorden die dezelfde advertentietekst en dezelfde landingspagina verdienen. Past één tekst niet meer goed bij alle zoekwoorden in een groep, splits dan. Maak 3 tot 8 advertentiegroepen, gebaseerd op wat de website echt aanbiedt (categorieën, diensten).
Per groep 5 tot 15 zoekwoorden met koopintentie of duidelijke vraag, zoals mensen zoeken, in kleine letters, zonder merknamen van het bedrijf zelf. Geen informatieve zoekwoorden (wat is, betekenis, zelf maken).
De landingspagina kies je uitsluitend uit deze lijst:
${urls}
Geef JSON: {"campaignName": "...", "adGroups": [{"name": "...", "finalUrl": "...", "keywords": ["..."], "why": "1 zin waarom dit een thema is, met verwijzing naar de site"}]}

BEDRIJFSPROFIEL:
${profileText(profile)}

WEBSITE:${site(pages)}`, 3500);
  const allowed = new Set(pages.map((p) => p.url.replace(/\/$/, '')));
  const brand = (k: string) => brandTerms.some((b) => b && k.includes(b));
  return {
    campaignName: String(r.campaignName ?? 'Search generiek'),
    adGroups: (r.adGroups ?? []).slice(0, 8).map((g: any) => ({
      name: String(g.name ?? '').slice(0, 80),
      finalUrl: String(g.finalUrl ?? pages[0]?.url ?? ''),
      urlOk: allowed.has(String(g.finalUrl ?? '').replace(/\/$/, '')),
      keywords: [...new Set<string>((g.keywords ?? []).map((k: string) => String(k).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()).filter((k: string) => k.length > 2 && k.split(' ').length <= 6 && !brand(k)))].slice(0, 15),
      why: String(g.why ?? '')
    })).filter((g: any) => g.name && g.keywords.length)
  };
}

// Losse controle voor bewerkte teksten in de editor
export function validateRsa(d: { headlines: Item[]; descriptions: Item[]; path1?: string; path2?: string }, pages: Page[]) {
  return {
    ...d,
    headlines: kiOnce(dedupe(d.headlines.map((h) => check(h, 30, pages, { headline: true })))),
    descriptions: dedupe(d.descriptions.map((x) => check(x, 90, pages)))
  };
}

// 5. Zoektermen beoordelen op relevantie voor het aanbod. Alleen een oordeel, de controle gebeurt in code.
export type TermVerdict = { term: string; relevant: boolean; word: string; reason: string; zeker: 'hoog' | 'middel' | 'laag' };
export async function classifyTerms(ctx: { naam: string; profile: string; keywords: string[]; converting: string[] }, terms: string[]): Promise<TermVerdict[]> {
  if (!terms.length) return [];
  const r = await ask(`Je bent een ervaren Google Ads specialist die zoektermenrapporten beoordeelt. Je oordeelt streng maar eerlijk: een zoekterm is alleen irrelevant als iemand die zo zoekt vrijwel zeker niet koopt of aanvraagt wat dit bedrijf aanbiedt. Twijfel je, dan is hij relevant. Antwoord uitsluitend met geldige JSON, zonder uitleg en zonder codeblok.`,
`Bedrijf: ${ctx.naam}
${ctx.profile || '(geen bedrijfsprofiel ingevuld, leid het aanbod af uit de zoekwoorden)'}

Eigen zoekwoorden (voorbeeld): ${ctx.keywords.slice(0, 60).join(', ') || 'onbekend'}
Zoektermen die converteren (voorbeeld): ${ctx.converting.slice(0, 30).join(', ') || 'geen'}

Beoordeel elke zoekterm hieronder. Geef alleen de zoektermen terug die niet relevant zijn. Per zoekterm:
- word: het kortste woord of de kortste woordgroep uit de zoekterm zelf die hem irrelevant maakt (bijvoorbeeld "vacature", "gratis", "zelf maken", "tweedehands", een ander merk of product). Letterlijk zoals het in de zoekterm staat.
- reason: één van informatief, vacature, gratis, zelf maken, tweedehands, ander product, ander merk, locatie, zakelijk of particulier, overig
- zeker: hoog of middel. Ben je minder zeker, laat de zoekterm dan weg.

Geef JSON: {"irrelevant": [{"term": "...", "word": "...", "reason": "...", "zeker": "hoog"}]}. Zijn alle zoektermen relevant, geef dan {"irrelevant": []}.

ZOEKTERMEN:
${terms.map((t) => `- ${t}`).join('\n')}`, 4000);
  return (r.irrelevant ?? []).map((t: any) => ({
    term: String(t.term ?? '').toLowerCase().trim(), relevant: false, word: String(t.word ?? '').toLowerCase().trim(),
    reason: String(t.reason ?? 'overig'), zeker: (['hoog', 'middel', 'laag'].includes(t.zeker) ? t.zeker : 'laag') as TermVerdict['zeker']
  })).filter((t: TermVerdict) => t.term);
}
