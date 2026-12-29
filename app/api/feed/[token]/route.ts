import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

// Aanvullende productfeed voor Merchant Center: per product het label van de Optimizer in een custom label.
// Openbaar via een geheime token in de URL, zodat Merchant Center hem zonder inlog kan ophalen.
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  const token = String(params.token ?? '').replace(/\.(tsv|txt|csv)$/i, '');
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new NextResponse('Niet gevonden', { status: 404 });
  const sb = supabaseAdmin();
  const { data: acc } = await sb.from('accounts').select('id,model,feed_label').eq('feed_token', token).maybeSingle();
  if (!acc || acc.model !== 'ecommerce') return new NextResponse('Niet gevonden', { status: 404 });
  const n = acc.feed_label != null && acc.feed_label >= 0 && acc.feed_label <= 4 ? acc.feed_label : 4;
  const rows: { item_id: string; label: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await sb.from('product_labels').select('item_id,label').eq('account_id', acc.id).order('item_id').range(from, from + 999);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const clean = (s: string) => s.replace(/[\t\r\n]/g, ' ');
  const body = [`id\tcustom_label_${n}`, ...rows.map((r) => `${clean(r.item_id)}\t${r.label}`)].join('\n') + '\n';
  await sb.from('accounts').update({ feed_fetched_at: new Date().toISOString() }).eq('id', acc.id);
  return new NextResponse(body, { headers: { 'content-type': 'text/tab-separated-values; charset=utf-8', 'cache-control': 'no-store' } });
}
