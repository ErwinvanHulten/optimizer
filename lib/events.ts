import { supabaseAdmin } from './supabase/admin';

export type EventKind = 'analyse' | 'gevonden' | 'auto' | 'doorgevoerd' | 'teruggedraaid' | 'meting' | 'check' | 'alert';

export async function logEvent(accountId: string, kind: EventKind, title: string, opts: { detail?: string; amount?: number; meta?: Record<string, unknown> } = {}) {
  try {
    await supabaseAdmin().from('events').insert({ account_id: accountId, kind, title: title.slice(0, 200), detail: opts.detail?.slice(0, 400) ?? null, amount: opts.amount ?? null, meta: opts.meta ?? null });
  } catch (e) { console.error('event', e); }
}

// Zelfde melding niet vaker dan eens per X uur
export async function recentlyLogged(accountId: string, key: string, hours: number) {
  const since = new Date(Date.now() - hours * 3600000).toISOString();
  const { data } = await supabaseAdmin().from('events').select('id').eq('account_id', accountId).gte('created_at', since).contains('meta', { key }).limit(1);
  return (data?.length ?? 0) > 0;
}
