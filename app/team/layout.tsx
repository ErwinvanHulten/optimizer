import { requireTeam } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { Sidebar, type ShellAccount } from '../shell';
import { APP_NAME } from '../components';
import { bucketOf } from './accounts/[id]/shared';
import { actionKeyFor, ACTION_INFO, autoOn } from '@/lib/methodiek';

export const dynamic = 'force-dynamic';

export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  const me = await requireTeam();
  const sb = supabaseServer();
  const [{ data: accs }, { data: cards }, { data: prefs }, { data: reviews }] = await Promise.all([
    sb.from('accounts').select('id,naam,model,score,status,pulse_status,last_error,last_synced_at,starter_done_at,starter_review').order('naam'),
    sb.from('action_cards').select('account_id,detector,fingerprint,change').eq('status', 'open').limit(5000),
    sb.from('account_automation').select('account_id,action_key,enabled').limit(5000),
    sb.from('search_term_reviews').select('account_id').eq('status', 'open').limit(20000)
  ]);
  const accounts: ShellAccount[] = (accs ?? []).map((a) => {
    const own = (cards ?? []).filter((c) => c.account_id === a.id);
    const p = (prefs ?? []).filter((x) => x.account_id === a.id);
    const starter = a.last_synced_at && !a.starter_done_at && ((a.starter_review as any[]) ?? []).length ? 1 : 0;
    const ng = own.find((c) => c.detector === 'ngram_waste');
    return {
      id: a.id, naam: a.naam, model: a.model, score: a.score, status: a.status, letOp: a.pulse_status === 'let_op',
      fout: !!a.last_error && !String(a.last_error).startsWith('Deel van'),
      taken: own.filter((c) => ['basis', 'todos'].includes(bucketOf(c))).length + starter,
      zoektermen: (ng ? (ng.change?.ngrams?.length ?? 0) : 0) + (reviews ?? []).filter((r) => r.account_id === a.id).length,
      auto: own.filter((c) => { const k = actionKeyFor(c); return !!k && ACTION_INFO[k].tier === 'auto' && autoOn(k, p); }).length
    };
  });
  return (
    <div className="shell">
      <Sidebar accounts={accounts} appName={APP_NAME} userName={me.naam || me.email || ''} />
      <div className="shell-main">{children}</div>
    </div>
  );
}
