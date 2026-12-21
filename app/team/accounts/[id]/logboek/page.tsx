import { supabaseServer } from '@/lib/supabase/server';
import { dateNl } from '@/lib/format';
import { RevertButton } from '../ui';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;
const SOURCE: Record<string, string> = { auto: 'Automatisch', app: 'Via de app', manual: 'Handmatig' };

export default async function Logboek({ params }: { params: { id: string } }) {
  const sb = supabaseServer();
  const { data: log } = await sb.from('changelog').select('*').eq('account_id', params.id).order('applied_at', { ascending: false }).limit(100);
  return (
    <>
      <div>
        <h2 style={{ fontSize: 24 }}>Logboek</h2>
        <p style={{ margin: '6px 0 0', color: 'var(--muted)' }}>Alles wat er in Google Ads is veranderd, en na 14 dagen het gemeten effect.</p>
      </div>
      <div className="scroll">
        <table className="t">
          <thead><tr><th scope="col" style={{ width: '18%' }}>Datum</th><th scope="col" style={{ width: '56%' }}>Wijziging</th><th scope="col" style={{ width: '26%' }}>Meting</th></tr></thead>
          <tbody>
            {(log ?? []).length === 0 && <tr><td colSpan={3} className="small">Nog niets doorgevoerd.</td></tr>}
            {(log ?? []).map((l) => (
              <tr key={l.id}>
                <td>{dateNl(l.applied_at)}<div className="small">{SOURCE[l.source ?? 'manual'] ?? 'Handmatig'}</div></td>
                <td>
                  <span style={{ textDecoration: l.reverted_at ? 'line-through' : undefined }}>{l.description}</span>
                  {l.undo && !l.reverted_at && <div style={{ marginTop: 6 }}><RevertButton changelogId={l.id} accountId={params.id} /></div>}
                </td>
                <td>
                  {l.verdict
                    ? <strong className={String(l.verdict).startsWith('Werkt') ? 's-green' : String(l.verdict).startsWith('Slechter') ? 's-red' : 's-amber'}>{l.verdict}</strong>
                    : (l.measure_at ? `op ${dateNl(l.measure_at)}` : '–')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
