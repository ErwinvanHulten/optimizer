import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { runAccount } from '@/lib/pipeline';
import { usableWorkspaceIds } from '@/lib/workspaces';
import { clientMismatch } from '@/lib/google-connection';
import { checkBudgets } from '@/lib/billing';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// Draait elke 20 minuten tussen 01:00 en 05:00 UTC en pakt telkens 5 accounts die vandaag nog niet zijn bijgewerkt.
export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  // Een deployment zonder Google sleutels (bijvoorbeeld een tweede Vercel project aan dezelfde repo) slaat de run over
  // in plaats van foutmeldingen in de database te schrijven.
  if (!process.env.GOOGLE_ADS_CLIENT_ID?.trim() || !process.env.GOOGLE_ADS_CLIENT_SECRET?.trim()) {
    return NextResponse.json({ skipped: true, reason: 'Google sleutels ontbreken in dit project', project: process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL ?? 'onbekend' });
  }
  // Een oude of extra deployment met een andere Google client doet niets, zodat hij de koppeling niet verstoort
  if (await clientMismatch()) {
    return NextResponse.json({ skipped: true, reason: 'Andere Google client dan de koppeling', project: process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL ?? 'onbekend' });
  }
  const sb = supabaseAdmin();
  const since = new Date(Date.now() - 20 * 3600 * 1000).toISOString();
  const { data: accounts } = await sb.from('accounts')
    .select('id,naam,last_synced_at')
    .in('status', ['active', 'pending'])
    .in('workspace_id', await usableWorkspaceIds())
    .or(`last_synced_at.is.null,last_synced_at.lt.${since}`)
    .order('last_synced_at', { ascending: true, nullsFirst: true })
    .limit(5);

  const { data: run } = await sb.from('runs').insert({}).select('id').single();
  const started = Date.now();
  const errors: { account: string; error: string }[] = [];
  let done = 0;
  for (const a of accounts ?? []) {
    if (Date.now() - started > 240_000) break; // ruimte houden binnen de limiet
    try { await runAccount(a.id); done++; }
    catch (e) { errors.push({ account: a.naam, error: (e as Error).message }); }
  }
  // Besteding per omgeving meten voor de budgetgrens van het pakket
  try { await checkBudgets(); } catch (e) { errors.push({ account: 'budgetcontrole', error: (e as Error).message }); }
  if (run) await sb.from('runs').update({ finished_at: new Date().toISOString(), accounts_done: done, errors }).eq('id', run.id);
  return NextResponse.json({ done, errors });
}
