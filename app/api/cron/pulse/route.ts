import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { pulseSafe } from '@/lib/pulse';
import { usableWorkspaceIds } from '@/lib/workspaces';
import { clientMismatch } from '@/lib/google-connection';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(req: Request) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  // Een deployment zonder Google sleutels (bijvoorbeeld een tweede Vercel project aan dezelfde repo) slaat de run over
  // in plaats van foutmeldingen in de database te schrijven.
  if (!process.env.GOOGLE_ADS_CLIENT_ID?.trim() || !process.env.GOOGLE_ADS_CLIENT_SECRET?.trim()) {
    return NextResponse.json({ skipped: true, reason: 'Google sleutels ontbreken in dit project', project: process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL ?? 'onbekend' });
  }
  // Een oude of extra deployment met een andere Google client doet niets, zodat hij de koppeling niet verstoort
  if (await clientMismatch()) {
    return NextResponse.json({ skipped: true, reason: 'Andere Google client dan de koppeling', project: process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL ?? 'onbekend' });
  }
  const { data: accs } = await supabaseAdmin().from('accounts').select('id,customer_id').eq('status', 'active').in('workspace_id', await usableWorkspaceIds());
  const list = accs ?? [];
  const started = Date.now();
  let done = 0;
  for (let i = 0; i < list.length; i += 5) {
    if (Date.now() - started > 240000) break;
    await Promise.all(list.slice(i, i + 5).map((a, j) => new Promise((r) => setTimeout(r, j * 400)).then(() => pulseSafe(a))));
    done += Math.min(5, list.length - i);
  }
  return NextResponse.json({ done, total: list.length });
}
