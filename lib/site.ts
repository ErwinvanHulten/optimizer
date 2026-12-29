import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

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

const HEADERS: Record<string, string> = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'nl-NL,nl;q=0.9,en;q=0.7'
};

// Gewone HTTP/1.1 verbinding. Sommige servers breken HTTP/2 verzoeken van servers af (ERR_HTTP2_STREAM_ERROR).
function get11(url: string, timeoutMs: number, hops = 5): Promise<{ status: number; type: string; html: string; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request(u, { method: 'GET', headers: { ...HEADERS, 'accept-encoding': 'gzip, deflate, br', connection: 'close' }, timeout: timeoutMs }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location && hops > 0) {
        res.resume();
        resolve(get11(new URL(res.headers.location, u).toString(), timeoutMs, hops - 1));
        return;
      }
      const enc = String(res.headers['content-encoding'] ?? '');
      const stream = enc.includes('br') ? res.pipe(zlib.createBrotliDecompress()) : enc.includes('gzip') ? res.pipe(zlib.createGunzip()) : enc.includes('deflate') ? res.pipe(zlib.createInflate()) : res;
      const chunks: Buffer[] = []; let size = 0;
      stream.on('data', (c: Buffer) => { size += c.length; if (size < 4_000_000) chunks.push(c); });
      stream.on('end', () => resolve({ status, type: String(res.headers['content-type'] ?? ''), html: Buffer.concat(chunks).toString('utf8'), finalUrl: url }));
      stream.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { name: 'AbortError' })));
    req.on('error', reject);
    req.end();
  });
}

type Got = { html: string; finalUrl: string } | { error: string };

function judge(status: number, type: string, html: string, finalUrl: string): Got {
  if (status < 200 || status >= 300) return { error: `HTTP ${status}${status === 403 || status === 429 ? ' (de server blokkeert verzoeken van buitenaf, mogelijk een beveiligingsplugin of firewall)' : ''}` };
  if (type && !type.includes('html') && !html.trimStart().startsWith('<')) return { error: `Geen webpagina maar ${type}` };
  if (/cf-browser-verification|challenge-platform|Just a moment\.\.\./i.test(html)) return { error: 'De site toont een botcontrole (bijvoorbeeld Cloudflare)' };
  return { html, finalUrl };
}

async function get(url: string, timeoutMs = 20000): Promise<Got> {
  let first = '';
  try {
    const r = await get11(url, timeoutMs);
    const g = judge(r.status, r.type, r.html, r.finalUrl);
    if (!('error' in g)) return g;
    first = g.error;
  } catch (e) {
    const err = e as Error & { code?: string };
    first = err.name === 'AbortError' ? `Geen antwoord binnen ${timeoutMs / 1000} seconden` : (err.code ?? err.message);
  }
  // Tweede poging via fetch
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: HEADERS, redirect: 'follow', cache: 'no-store' });
    return judge(res.status, res.headers.get('content-type') ?? '', await res.text(), res.url || url);
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    return { error: `${first} / ${err.name === 'AbortError' ? 'geen antwoord' : (err.cause?.code ?? err.message)}` };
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

// Tweede route: Claude haalt de pagina's op via de servers van Anthropic. Werkt ook als een host verzoeken vanaf Vercel blokkeert.
export async function crawlViaClaude(website: string, maxPages = 8): Promise<Page[]> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY ontbreekt');
  const start = website.trim().startsWith('http') ? website.trim() : `https://${website.trim()}`;
  const host = new URL(start).host.replace(/^www\./, '');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'web-fetch-2025-09-10', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 1024,
      tools: [{ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: maxPages, allowed_domains: [host, `www.${host}`], max_content_tokens: 12000 }],
      messages: [{ role: 'user', content: `Haal ${start} op. Haal daarna, op basis van de links op die pagina, de belangrijkste andere pagina's van dezelfde site op: hoofdcategorieën of diensten, over ons, verzending of levering, retour, service of veelgestelde vragen. In totaal maximaal ${maxPages} pagina's. Antwoord daarna alleen met het woord klaar.` }]
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Ophalen via Claude mislukt: ${data?.error?.message ?? res.status}`);
  const pages: Page[] = [];
  for (const b of data.content ?? []) {
    if (b.type !== 'web_fetch_tool_result' || b.content?.type !== 'web_fetch_result') continue;
    const doc = b.content.content ?? {};
    const raw = doc.source?.type === 'text' ? String(doc.source.data ?? '') : '';
    if (!raw) continue;
    const text = raw.includes('<') && raw.includes('</') ? clean(raw).text : raw.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 2).join('\n');
    pages.push({ url: String(b.content.url ?? start), title: String(doc.title ?? ''), text: text.slice(0, 7000) });
  }
  if (!pages.length) {
    const errs = (data.content ?? []).filter((b: any) => b.content?.type === 'web_fetch_tool_error').map((b: any) => b.content.error_code);
    throw new Error(`Ook via Claude kwam er geen pagina binnen${errs.length ? ` (${[...new Set(errs)].join(', ')})` : ''}`);
  }
  return pages;
}
