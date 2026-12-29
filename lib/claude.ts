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
  if (!t) issues.push('Leeg');
  if (t.length > max) issues.push(`${t.length} tekens, maximaal ${max}`);
  if (BAD_CHARS.test(t) || t.includes('-')) issues.push('Bevat een streepje');
  if (opts.headline && t.includes('!')) issues.push('Uitroepteken in kop mag niet');
  if (/\bik\b|\bmijn\b/i.test(t)) issues.push('Ik vorm');
  if (/[A-Z]{4,}/.test(t.replace(/\b[A-Z]{2,5}\b/g, ''))) issues.push('Hoofdletters voor nadruk');
  if (item.bron && item.bron !== 'cta' && !quoteFound(item.bron, pages)) issues.push('Bron niet gevonden op de website, controleer de claim');
  if (!item.bron) issues.push('Geen bron opgegeven');
  return { text: t, bron: item.bron ?? '', issues };
}

function dedupe(items: Item[]) {
  const seen = new Set<string>();
  return items.map((i) => { const k = i.text.toLowerCase(); if (seen.has(k)) return { ...i, issues: [...(i.issues ?? []), 'Dubbel'] }; seen.add(k); return i; });
}

export type Profile = { website: string; description?: string | null; audience?: string | null; usps?: Item[]; highlights?: Item[]; language?: string; countries?: string[] };
const profileText = (p: Profile) => `Website: ${p.website}\nOmschrijving: ${p.description ?? ''}\nDoelgroep: ${p.audience ?? ''}\nUSP's: ${(p.usps ?? []).map((u) => u.text).join('; ')}`;

// 1. Profiel voorstellen uit de website
export async function suggestProfile(pages: Page[], language = 'nl') {
  needText(pages);
  const r = await ask(`Je bent een ervaren Google Ads specialist bij een Nederlands bureau. ${RULES}`,
`Lees de website en stel een bedrijfsprofiel voor. Taal: ${language}.
Geef JSON: {"description": "2 zinnen wat het bedrijf verkoopt of aanbiedt", "audience": "1 tot 2 zinnen wie de klanten zijn, alleen als dat uit de site blijkt", "usps": [{"text": "korte USP", "bron": "letterlijk citaat"}], "highlights": [{"text": "max 25 tekens, bijvoorbeeld Gratis verzending vanaf 50 euro", "bron": "letterlijk citaat"}]}
Geef maximaal 6 USP's en 8 highlights, alleen wat echt op de site staat.

WEBSITE:${site(pages)}`, 2500);
  return {
    description: String(r.description ?? ''), audience: String(r.audience ?? ''),
    usps: dedupe((r.usps ?? []).map((u: Item) => check(u, 90, pages))),
    highlights: dedupe((r.highlights ?? []).map((h: Item) => check(h, 25, pages)))
  };
}

// 2. Responsive search ad: 12 koppen, 4 beschrijvingen, paden
export async function writeRsa(pages: Page[], profile: Profile, adGroup: { name: string; keywords: string[]; finalUrl: string }, language = 'nl') {
  needText(pages);
  const landing = pages.find((p) => p.url.replace(/\/$/, '') === adGroup.finalUrl.replace(/\/$/, ''));
  const r = await ask(`Je bent een ervaren Google Ads copywriter bij een Nederlands bureau. ${RULES}`,
`Schrijf één responsive search ad voor deze advertentiegroep. Taal: ${language}.
Advertentiegroep: ${adGroup.name}
Zoekwoorden: ${adGroup.keywords.slice(0, 25).join(', ') || 'onbekend, leid af uit de naam'}
Landingspagina: ${adGroup.finalUrl}

Opbouw van de 12 koppen (elk maximaal 30 tekens, liefst 25 tot 30):
koppen 1 en 2 relevantie (het zoekwoord of de productgroep), 3 en 4 waardepropositie, 5 en 6 onderscheidend voordeel, 7 en 8 vertrouwen of zekerheid (alleen als de site dat onderbouwt, anders nog een voordeel), 9 en 10 risico wegnemen (retour, verzending, service, alleen als het op de site staat), 11 en 12 call to action.
Geen twee koppen met dezelfde boodschap. Urgentie in hoogstens 2 koppen, en alleen als de site dat onderbouwt.
4 beschrijvingen van maximaal 90 tekens: de eerste met het zoekwoord en een voordeel, de rest voegt nieuwe informatie toe (geen herhaling van koppen), minstens één met een duidelijke call to action.
Twee paden van maximaal 15 tekens, zonder spaties, passend bij de landingspagina.

Geef JSON: {"headlines": [{"text": "...", "bron": "..."}], "descriptions": [{"text": "...", "bron": "..."}], "path1": "...", "path2": "..."}

BEDRIJFSPROFIEL:
${profileText(profile)}

LANDINGSPAGINA:${landing ? site([landing], 6000) : ' (niet in de opgehaalde pagina\'s, gebruik de rest van de site)'}

REST VAN DE WEBSITE:${site(pages.filter((p) => p !== landing), 18000)}`, 3500);
  const headlines = dedupe((r.headlines ?? []).slice(0, 12).map((h: Item) => check(h, 30, pages, { headline: true })));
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
Callouts: 8 stuks van maximaal 25 tekens, korte voordelen die op de site staan.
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
  const r = await ask(`Je bent een ervaren Google Ads specialist die werkt volgens een vaste methodiek. ${RULES}`,
`Stel een structuur voor voor één nieuwe zoekcampagne zonder merktermen (merk: ${brandTerms.join(', ') || 'onbekend'}). Taal: ${language}.
Methode: groepeer op creatief thema. Een advertentiegroep is goed als één advertentie alle zoekwoorden erin geloofwaardig kan bedienen. Maak 3 tot 8 advertentiegroepen, gebaseerd op wat de website echt aanbiedt (categorieën, diensten).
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
    headlines: dedupe(d.headlines.map((h) => check(h, 30, pages, { headline: true }))),
    descriptions: dedupe(d.descriptions.map((x) => check(x, 90, pages)))
  };
}
