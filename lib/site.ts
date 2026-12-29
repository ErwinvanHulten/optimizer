// Website uitlezen voor de schrijflaag: homepage plus een handvol belangrijke pagina's, alleen zichtbare tekst.
const SKIP = /\/(cart|winkelwagen|checkout|afrekenen|account|mijn-account|login|inloggen|wp-admin|wp-json|feed|tag|author|page\/\d+)|\.(jpg|jpeg|png|gif|webp|svg|pdf|zip|xml|css|js)(\?|$)|[?&](add-to-cart|orderby|filter_|s=)/i;
const PREFER = /(over|about|contact|verzend|levering|retour|garantie|service|faq|veelgestelde|categorie|collectie|product-categorie|shop|winkel|diensten|aanbod)/i;

export type Page = { url: string; title: string; text: string };

function clean(html: string) {
  const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? '').trim();
  const body = html
    .replace(/<(script|style|noscript|svg|iframe|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&euro;/g, '€').replace(/&#8364;/g, '€').replace(/&quot;/g, '"').replace(/&#039;|&#8217;/g, "'").replace(/&[a-z]+;/gi, ' ');
  const seen = new Set<string>();
  const lines = body.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 2 && !seen.has(l) && (seen.add(l), true));
  return { title, text: lines.join('\n') };
}

async function get(url: string) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; BrandnessOptimizer/1.0)', accept: 'text/html' }, redirect: 'follow' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('text/html')) return null;
    return { html: await res.text(), finalUrl: res.url };
  } catch { return null; } finally { clearTimeout(t); }
}

export async function crawl(website: string, maxPages = 9): Promise<Page[]> {
  const start = website.startsWith('http') ? website : `https://${website}`;
  const home = await get(start);
  if (!home) throw new Error(`De website ${start} kon niet worden geladen`);
  const origin = new URL(home.finalUrl).origin;
  const links = [...home.html.matchAll(/href=["']([^"'#]+)["']/gi)].map((m) => { try { return new URL(m[1], origin).toString().split('#')[0]; } catch { return null; } })
    .filter((u): u is string => !!u && u.startsWith(origin) && !SKIP.test(u) && u.replace(/\/$/, '') !== origin);
  const uniq = [...new Set(links.map((u) => u.replace(/\/$/, '')))];
  const depth = (u: string) => new URL(u).pathname.split('/').filter(Boolean).length;
  const ranked = uniq.sort((a, b) => (PREFER.test(b) ? 1 : 0) - (PREFER.test(a) ? 1 : 0) || depth(a) - depth(b)).slice(0, maxPages - 1);
  const pages: Page[] = [{ url: home.finalUrl, ...clean(home.html) }];
  const rest = await Promise.all(ranked.map(async (u) => { const r = await get(u); return r ? { url: r.finalUrl, ...clean(r.html) } : null; }));
  for (const p of rest) if (p && p.text.length > 80) pages.push(p);
  return pages.map((p) => ({ ...p, text: p.text.slice(0, 7000) }));
}

export const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9€%]+/g, ' ').replace(/\s+/g, ' ').trim();

// Staat dit citaat echt op de site? Exact na normalisatie, of minstens 80% van de woorden in één pagina.
export function quoteFound(quote: string, pages: Page[]) {
  const q = norm(quote);
  if (q.length < 6) return false;
  const all = pages.map((p) => norm(p.text + ' ' + p.title));
  if (all.some((t) => t.includes(q))) return true;
  const words = q.split(' ').filter((w) => w.length > 2);
  if (words.length < 3) return false;
  return all.some((t) => words.filter((w) => t.includes(w)).length / words.length >= 0.8);
}
