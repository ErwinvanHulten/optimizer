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

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'nl-NL,nl;q=0.9,en;q=0.7',
  'cache-control': 'no-cache'
};

type Got = { html: string; finalUrl: string } | { error: string };

async function get(url: string, timeoutMs = 20000): Promise<Got> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: HEADERS, redirect: 'follow', cache: 'no-store' });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok) return { error: `HTTP ${res.status}${res.status === 403 || res.status === 429 ? ' (de server blokkeert verzoeken van buitenaf, mogelijk een beveiligingsplugin of firewall)' : ''}` };
    const html = await res.text();
    if (type && !type.includes('html') && !html.trimStart().startsWith('<')) return { error: `Geen webpagina maar ${type}` };
    if (/cf-browser-verification|challenge-platform|Just a moment\.\.\./i.test(html)) return { error: 'De site toont een botcontrole (bijvoorbeeld Cloudflare)' };
    return { html, finalUrl: res.url || url };
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    return { error: err.name === 'AbortError' ? `Geen antwoord binnen ${timeoutMs / 1000} seconden` : `${err.cause?.code ?? err.message}` };
  } finally { clearTimeout(t); }
}

export async function crawl(website: string, maxPages = 9): Promise<Page[]> {
  const start = (website.trim().startsWith('http') ? website.trim() : `https://${website.trim()}`).replace(/\/$/, '');
  // Eerst zoals ingevuld, dan met of zonder www
  const host = new URL(start).host;
  const alt = start.replace(host, host.startsWith('www.') ? host.slice(4) : `www.${host}`);
  let home = await get(start);
  if ('error' in home) { const second = await get(alt); if (!('error' in second)) home = second; }
  if ('error' in home) throw new Error(`De website ${start} kon niet worden geladen: ${home.error}`);
  const origin = new URL(home.finalUrl).origin;
  const links = [...home.html.matchAll(/href=["']([^"'#]+)["']/gi)].map((m) => { try { return new URL(m[1], origin).toString().split('#')[0]; } catch { return null; } })
    .filter((u): u is string => !!u && u.startsWith(origin) && !SKIP.test(u) && u.replace(/\/$/, '') !== origin);
  const uniq = [...new Set(links.map((u) => u.replace(/\/$/, '')))];
  const depth = (u: string) => new URL(u).pathname.split('/').filter(Boolean).length;
  const ranked = uniq.sort((a, b) => (PREFER.test(b) ? 1 : 0) - (PREFER.test(a) ? 1 : 0) || depth(a) - depth(b)).slice(0, maxPages - 1);
  const pages: Page[] = [{ url: home.finalUrl, ...clean(home.html) }];
  const rest = await Promise.all(ranked.map(async (u) => { const r = await get(u, 12000); return 'error' in r ? null : { url: r.finalUrl, ...clean(r.html) }; }));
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
