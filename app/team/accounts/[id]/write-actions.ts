'use server';
// Schrijflaag en onboarding: website lezen, profiel, advertenties, extensies en nieuwe campagnes. Alles via concepten die een gebruiker goedkeurt.
import { revalidatePath } from 'next/cache';
import { requireAccount } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { crawl, crawlViaClaude, type Page } from '@/lib/site';
import { judgeAngles, gapsFor, emptyAngles, type Angles, type AngleKey, type Highlight } from '@/lib/angles';
import { suggestProfile, writeRsa, writeExtensions, planSearchCampaign, validateRsa, type Profile } from '@/lib/claude';
import { getAdGroups } from '@/lib/gads-ads';
import { applyChange } from '@/lib/automation';
import { errorText } from '@/lib/gads';
import { logEvent } from '@/lib/events';

export type WriteResult<T = unknown> = { ok: boolean; message: string; data?: T };
const fail = (e: unknown): WriteResult<any> => ({ ok: false, message: errorText(e) });
const refresh = (id: string) => revalidatePath(`/team/accounts/${id}`, 'layout');
const brand = (s: string | null | undefined) => String(s ?? '').split(/[,\n;]/).map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2);

async function loadProfile(accountId: string): Promise<Profile & { website: string }> {
  const sb = supabaseAdmin();
  const { data } = await sb.from('account_profile').select('*').eq('account_id', accountId).maybeSingle();
  if (!data?.website) throw new Error('Vul eerst de website in bij Instellingen, Bedrijfsprofiel');
  return { website: data.website, description: data.description, audience: data.audience, usps: data.usps ?? [], highlights: data.highlights ?? [], angles: data.angles ?? null, language: data.language ?? 'nl', countries: data.countries ?? ['NL'] };
}

// Website ophalen, hooguit eens per 7 dagen opnieuw (tenzij force)
async function pagesFor(accountId: string, website: string, force = false): Promise<Page[]> {
  const sb = supabaseAdmin();
  const { data } = await sb.from('site_snapshots').select('*').eq('account_id', accountId).maybeSingle();
  const textLen = Array.isArray(data?.pages) ? (data!.pages as Page[]).reduce((t, p) => t + (p.text?.length ?? 0), 0) : 0;
  const fresh = data && data.url === website && textLen >= 300 && Date.now() - new Date(data.fetched_at).getTime() < 7 * 86400000;
  if (fresh && !force && Array.isArray(data.pages) && data.pages.length) return data.pages as Page[];
  // Bewust geplakte tekst niet overschrijven
  if (data?.url === website && Array.isArray(data.pages) && data.pages.some((p: any) => p.url === 'handmatig') && !force) return data.pages as Page[];
  let pages: Page[];
  try { pages = await crawl(website); }
  catch (first) {
    try { pages = await crawlViaClaude(website); }
    catch (second) {
      if (data?.url === website && Array.isArray(data.pages) && data.pages.length) return data.pages as Page[];
      throw new Error(`${(first as Error).message}. ${(second as Error).message}. Plak de tekst van de belangrijkste pagina's bij Bedrijfsprofiel, onder "Website lukt niet?".`);
    }
  }
  await sb.from('site_snapshots').upsert({ account_id: accountId, url: website, pages, fetched_at: new Date().toISOString() });
  return pages;
}

// Laatste redmiddel: zelf tekst van de site plakken
export async function savePastedSiteInline(accountId: string, website: string, text: string): Promise<WriteResult> {
  await requireAccount(accountId);
  try {
    if (text.trim().length < 200) throw new Error('Plak wat meer tekst, minimaal een paar alinea\'s');
    await supabaseAdmin().from('site_snapshots').upsert({ account_id: accountId, url: website.trim(), pages: [{ url: 'handmatig', title: 'Geplakte tekst van de website', text: text.slice(0, 40000) }], fetched_at: new Date().toISOString() });
    return { ok: true, message: 'Tekst opgeslagen. Claude gebruikt deze tekst in plaats van de website.' };
  } catch (e) { return fail(e); }
}

// Profiel
export async function suggestProfileInline(accountId: string, website: string, language: string): Promise<WriteResult<any>> {
  await requireAccount(accountId);
  try {
    if (!website) throw new Error('Vul eerst de website in');
    const pages = await pagesFor(accountId, website, false);
    const s = await suggestProfile(pages, language || 'nl');
    return { ok: true, message: `Voorstel op basis van ${pages.length} pagina's van de website`, data: s };
  } catch (e) { return fail(e); }
}

export async function saveProfileInline(accountId: string, p: { website: string; description: string; audience: string; angles: Angles; highlights: Highlight[]; countries: string[]; language: string }): Promise<WriteResult<any>> {
  const me = await requireAccount(accountId);
  try {
    const clean = emptyAngles();
    (Object.keys(clean) as AngleKey[]).forEach((k) => { clean[k] = (p.angles?.[k] ?? []).filter((i) => i.text?.trim()).map((i) => ({ ...i, text: i.text.trim(), issues: [] })); });
    const angles = judgeAngles(clean);
    const highlights = p.highlights.filter((h) => h.text?.trim());
    const gaps = gapsFor(angles, highlights);
    await supabaseAdmin().from('account_profile').upsert({
      account_id: accountId, website: p.website.trim(), description: p.description, audience: p.audience,
      angles, gaps, usps: angles.usps.filter((u) => u.uniek), highlights,
      countries: p.countries.length ? p.countries : ['NL'], language: p.language || 'nl', updated_by: me.id, updated_at: new Date().toISOString()
    });
    refresh(accountId);
    return { ok: true, message: gaps.length ? `Opgeslagen. Nog ${gaps.length} ${gaps.length === 1 ? 'punt' : 'punten'} om aan te vullen.` : 'Bedrijfsprofiel opgeslagen, alle klantvragen zijn beantwoord', data: { angles, gaps } };
  } catch (e) { return fail(e); }
}

// Advertentie voor een bestaande advertentiegroep
export async function generateRsaInline(accountId: string, adGroupRn: string): Promise<WriteResult<any>> {
  const me = await requireAccount(accountId);
  const sb = supabaseAdmin();
  try {
    const profile = await loadProfile(accountId);
    const { data: acc } = await sb.from('accounts').select('customer_id').eq('id', accountId).single();
    const groups = await getAdGroups(acc!.customer_id);
    const g = groups.find((x) => x.rn === adGroupRn);
    if (!g) throw new Error('Advertentiegroep niet gevonden');
    const pages = await pagesFor(accountId, profile.website);
    const finalUrl = g.ads[0]?.finalUrl || pages[0].url;
    const rsa = await writeRsa(pages, profile, { name: g.name, keywords: g.keywords, finalUrl }, profile.language);
    const content = { ...rsa, adGroupRn: g.rn, adGroupName: g.name, campaignName: g.campaignName, pauseAds: g.ads.map((a) => a.rn) };
    const { data: draft } = await sb.from('ad_drafts').insert({ account_id: accountId, kind: 'rsa', target: { adGroupRn: g.rn, adGroupName: g.name, campaignName: g.campaignName }, content, created_by: me.id }).select('id').single();
    return { ok: true, message: 'Concept klaar', data: { id: draft?.id, ...content } };
  } catch (e) { return fail(e); }
}

export async function revalidateRsaInline(accountId: string, content: any): Promise<WriteResult<any>> {
  await requireAccount(accountId);
  try {
    const profile = await loadProfile(accountId);
    const pages = await pagesFor(accountId, profile.website);
    return { ok: true, message: 'Gecontroleerd', data: validateRsa(content, pages) };
  } catch (e) { return fail(e); }
}

export async function placeRsaInline(accountId: string, draftId: string, content: any): Promise<WriteResult> {
  const me = await requireAccount(accountId);
  const sb = supabaseAdmin();
  try {
    const r = await applyChange({ id: null, account_id: accountId, detector: 'rsa_weak', fingerprint: `rsa:${content.adGroupRn}`, campaign_id: null, change: content }, 'create_rsa', 'app', me.id, { skipSafety: true });
    await sb.from('ad_drafts').update({ status: 'geplaatst', content, placed_at: new Date().toISOString() }).eq('id', draftId);
    await sb.from('action_cards').update({ status: 'applied', decided_by: me.id, decided_at: new Date().toISOString() }).eq('account_id', accountId).eq('status', 'open').eq('detector', 'rsa_weak');
    refresh(accountId);
    return { ok: true, message: r.description };
  } catch (e) { return fail(e); }
}

// Extensies
export async function generateExtensionsInline(accountId: string): Promise<WriteResult<any>> {
  const me = await requireAccount(accountId);
  try {
    const profile = await loadProfile(accountId);
    const pages = await pagesFor(accountId, profile.website);
    const ext = await writeExtensions(pages, profile, profile.language);
    const { data: draft } = await supabaseAdmin().from('ad_drafts').insert({ account_id: accountId, kind: 'extensions', target: {}, content: ext, created_by: me.id }).select('id').single();
    return { ok: true, message: 'Concept klaar', data: { id: draft?.id, ...ext } };
  } catch (e) { return fail(e); }
}

export async function placeExtensionsInline(accountId: string, draftId: string, kind: 'sitelinks' | 'callouts', items: any[]): Promise<WriteResult> {
  const me = await requireAccount(accountId);
  try {
    if (items.some((i) => (i.text ?? '').length > 25)) throw new Error('Een tekst is langer dan 25 tekens');
    const r = await applyChange({ id: null, account_id: accountId, detector: 'extensions', fingerprint: `ext:${kind}`, campaign_id: null, change: { items } }, kind === 'sitelinks' ? 'create_sitelinks' : 'create_callouts', 'app', me.id, { skipSafety: true });
    refresh(accountId);
    return { ok: true, message: r.description };
  } catch (e) { return fail(e); }
}

// Onboarding: plan voor een nieuwe zoekcampagne
export async function planCampaignInline(accountId: string): Promise<WriteResult<any>> {
  const me = await requireAccount(accountId);
  const sb = supabaseAdmin();
  try {
    const profile = await loadProfile(accountId);
    const { data: acc } = await sb.from('accounts').select('brand_terms,model,budget_maand').eq('id', accountId).single();
    const pages = await pagesFor(accountId, profile.website, true);
    const plan = await planSearchCampaign(pages, profile, brand(acc?.brand_terms), profile.language);
    const content = {
      ...plan, model: acc?.model ?? 'ecommerce', countries: profile.countries ?? ['NL'], language: profile.language ?? 'nl',
      dailyBudget: acc?.budget_maand ? Math.max(5, Math.round(Number(acc.budget_maand) / 30.4)) : 20,
      adGroups: plan.adGroups.map((g: any) => ({ ...g, rsa: null }))
    };
    const { data: draft } = await sb.from('ad_drafts').insert({ account_id: accountId, kind: 'campaign', target: {}, content, created_by: me.id }).select('id').single();
    return { ok: true, message: `Plan met ${content.adGroups.length} advertentiegroepen op basis van ${pages.length} pagina's`, data: { id: draft?.id, ...content } };
  } catch (e) { return fail(e); }
}

export async function writePlanRsaInline(accountId: string, draftId: string, content: any, index: number): Promise<WriteResult<any>> {
  await requireAccount(accountId);
  const sb = supabaseAdmin();
  try {
    const profile = await loadProfile(accountId);
    const pages = await pagesFor(accountId, profile.website);
    const g = content.adGroups[index];
    const rsa = await writeRsa(pages, profile, { name: g.name, keywords: g.keywords, finalUrl: g.finalUrl }, profile.language);
    content.adGroups[index] = { ...g, rsa };
    await sb.from('ad_drafts').update({ content }).eq('id', draftId);
    return { ok: true, message: 'Teksten geschreven', data: rsa };
  } catch (e) { return fail(e); }
}

export async function placeCampaignInline(accountId: string, draftId: string, content: any): Promise<WriteResult> {
  const me = await requireAccount(accountId);
  const sb = supabaseAdmin();
  try {
    if (!content.adGroups?.length) throw new Error('Het plan heeft geen advertentiegroepen');
    if (content.adGroups.some((g: any) => !g.rsa?.headlines?.length)) throw new Error('Laat eerst voor elke advertentiegroep de teksten schrijven');
    if (!(Number(content.dailyBudget) > 0)) throw new Error('Vul een dagbudget in');
    await sb.from('ad_drafts').update({ content }).eq('id', draftId);
    const r = await applyChange({ id: null, account_id: accountId, detector: 'onboarding', fingerprint: `campaign:${draftId}`, campaign_id: null, change: content }, 'create_campaign', 'app', me.id, { skipSafety: true });
    await sb.from('ad_drafts').update({ status: 'geplaatst', placed_at: new Date().toISOString() }).eq('id', draftId);
    await logEvent(accountId, 'doorgevoerd', 'Nieuwe zoekcampagne staat gepauzeerd klaar', { detail: 'Controleer hem in Google Ads en zet hem daarna aan.' });
    refresh(accountId);
    return { ok: true, message: r.description };
  } catch (e) { return fail(e); }
}
