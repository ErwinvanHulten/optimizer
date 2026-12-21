// Claude laag: prioriteit, toelichting en vervolgstappen per kaart, met de PPC OS methodiek.
// De diagnose zelf komt uit de detectoren. Claude verandert geen cijfers en geen wijzigingen.
import { supabaseAdmin } from './supabase/admin';
import { methodiekFor } from './methodiek';

type AiCard = { id: string; rank: number; toelichting: string; stappen: string[]; let_op?: string };
type AiResult = { samenvatting: string; kaarten: AiCard[] };

const SYSTEM = `Je bent een senior Google Ads specialist bij Brandness, een performance marketing bureau dat stuurt op winst in plaats van alleen ROAS.
Je krijgt de open actiekaarten van één account. Elke kaart is al berekend door vaste regels. Jouw taak:
1. Zet de kaarten in volgorde: wat moet het team vandaag als eerste doen. Kritiek eerst, daarna de grootste winst met de hoogste zekerheid. Houd rekening met afhankelijkheden (eerst tracking, dan biedingen).
2. Schrijf per kaart een korte toelichting (maximaal 2 zinnen) voor een collega specialist.
3. Geef per kaart 2 tot 4 concrete vervolgstappen in de Google Ads interface, gebaseerd op de meegegeven methodiek.
4. Noem bij "let_op" alleen een echt risico (bijvoorbeeld leerfase, conversievertraging, seizoen), anders leeg.
5. Schrijf een samenvatting van maximaal 2 zinnen: "Vandaag eerst ..." voor het hele account.
Regels: verzin geen cijfers, targets of campagnenamen die niet in de input staan. Verander de voorgestelde wijziging niet. Schrijf in het Nederlands, in volle zinnen, zonder gedachtestreepjes.
Antwoord uitsluitend met JSON in dit formaat: {"samenvatting":"...","kaarten":[{"id":"...","rank":1,"toelichting":"...","stappen":["..."],"let_op":"..."}]}`;

function extractJson(text: string): AiResult | null {
  const start = text.indexOf('{'); const end = text.lastIndexOf('}');
  if (start < 0 || end < 0) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

async function callClaude(prompt: string, useMcp: boolean): Promise<string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-api-key': process.env.ANTHROPIC_API_KEY || '',
    'anthropic-version': '2023-06-01'
  };
  const body: Record<string, unknown> = {
    model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    max_tokens: 4000,
    system: SYSTEM + (useMcp ? '\nJe hebt toegang tot de PPC OS knowledge base. Zoek waar nodig de methodiek op voor de vervolgstappen.' : ''),
    messages: [{ role: 'user', content: prompt }]
  };
  if (useMcp) {
    headers['anthropic-beta'] = process.env.ANTHROPIC_MCP_BETA || 'mcp-client-2025-04-04';
    body.mcp_servers = [{ type: 'url', url: process.env.PPCOS_MCP_URL, name: 'ppcos', ...(process.env.PPCOS_MCP_TOKEN ? { authorization_token: process.env.PPCOS_MCP_TOKEN } : {}) }];
  }
  const res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `Claude API ${res.status}`);
  const texts = (data.content ?? []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text);
  return texts[texts.length - 1] ?? '';
}

export async function enrichAccount(accountId: string) {
  if (!process.env.ANTHROPIC_API_KEY) return { skipped: 'Geen ANTHROPIC_API_KEY' };
  const sb = supabaseAdmin();
  const { data: acc } = await sb.from('accounts').select('id,naam,model,marge,target_roas,target_cpa,budget_maand').eq('id', accountId).single();
  const { data: cards } = await sb.from('action_cards').select('id,detector,module,prio,campaign_name,title,why_team,change_text,impact_label,confidence').eq('account_id', accountId).eq('status', 'open');
  if (!acc || !cards?.length) {
    if (acc) await sb.from('accounts').update({ ai_summary: null, ai_updated_at: new Date().toISOString() }).eq('id', accountId);
    return { cards: 0 };
  }
  const input = {
    account: { naam: acc.naam, type: acc.model, marge: acc.marge, target_roas: acc.target_roas, target_cpa: acc.target_cpa, budget_maand: acc.budget_maand },
    kaarten: cards.map((c) => ({ ...c, methodiek: methodiekFor(c.detector)?.kern ?? null }))
  };
  const prompt = `Account en open kaarten (JSON):\n${JSON.stringify(input)}`;

  let text = '';
  const mcp = Boolean(process.env.PPCOS_MCP_URL);
  try { text = await callClaude(prompt, mcp); }
  catch (e) { if (!mcp) throw e; text = await callClaude(prompt, false); }
  const result = extractJson(text);
  if (!result) throw new Error('Claude gaf geen bruikbare JSON terug');

  const ids = new Set(cards.map((c) => c.id));
  for (const k of result.kaarten ?? []) {
    if (!ids.has(k.id)) continue;
    await sb.from('action_cards').update({
      ai_notes: { rank: k.rank, toelichting: String(k.toelichting ?? '').slice(0, 600), stappen: (k.stappen ?? []).slice(0, 4).map((x) => String(x).slice(0, 300)), let_op: k.let_op ? String(k.let_op).slice(0, 300) : null }
    }).eq('id', k.id);
  }
  await sb.from('accounts').update({ ai_summary: String(result.samenvatting ?? '').slice(0, 500), ai_updated_at: new Date().toISOString() }).eq('id', accountId);
  return { cards: result.kaarten?.length ?? 0 };
}
