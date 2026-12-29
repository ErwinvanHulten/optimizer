import { requirePlatformAdmin, currentWorkspace } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { dateNl } from '@/lib/format';
import { switchWorkspace, setWorkspaceStatus } from './actions';

export const dynamic = 'force-dynamic';

const LABEL: Record<string, string> = { nieuw: 'Nieuw, nog geen abonnement', actief: 'Actief', achterstand: 'Betaling achter', opgezegd: 'Opgezegd', geblokkeerd: 'Geblokkeerd' };

export default async function Beheer({ searchParams }: { searchParams: { m?: string; e?: string } }) {
  await requirePlatformAdmin();
  const now = await currentWorkspace();
  const sb = supabaseAdmin();
  const [{ data: wss }, { data: accs }, { data: mems }, { data: profs }] = await Promise.all([
    sb.from('workspaces').select('*').order('kind').order('created_at', { ascending: false }),
    sb.from('accounts').select('workspace_id'),
    sb.from('workspace_members').select('workspace_id,user_id,role'),
    sb.from('profiles').select('id,email,naam')
  ]);
  const email = Object.fromEntries((profs ?? []).map((p) => [p.id, p.naam || p.email]));
  const count = (id: string) => (accs ?? []).filter((a) => a.workspace_id === id).length;
  const members = (id: string) => (mems ?? []).filter((m) => m.workspace_id === id);
  const list = wss ?? [];
  const klanten = list.filter((w) => w.kind === 'klant');

  return (
    <main className="page">
      <div className="page-head">
        <div><p className="eyebrow">Beheer</p><h1 className="h1">Werkomgevingen</h1></div>
      </div>
      {searchParams.m === 'saved' && <div className="alert ok">Opgeslagen</div>}
      {searchParams.e && <div className="alert err">{searchParams.e}</div>}

      <section className="kpis" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))', marginBottom: 20 }}>
        <div className="kpi"><span className="stat-label">Omgevingen van klanten</span><span className="stat">{klanten.length}</span></div>
        <div className="kpi"><span className="stat-label">Actief</span><span className="stat">{klanten.filter((w) => w.status === 'actief').length}</span></div>
        <div className="kpi"><span className="stat-label">Nieuw, nog niet betaald</span><span className="stat">{klanten.filter((w) => w.status === 'nieuw').length}</span></div>
      </section>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Omgeving</th><th>Leden</th><th>Accounts</th><th>Aangemaakt</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {list.map((w) => (
              <tr key={w.id}>
                <td><strong>{w.naam}</strong>{w.kind === 'brandness' && <span className="pill ok" style={{ marginLeft: 8 }}>Brandness</span>}{now?.id === w.id && <span className="pill" style={{ marginLeft: 8 }}>Je werkt hier nu</span>}</td>
                <td className="small">{members(w.id).map((m) => `${email[m.user_id] ?? 'onbekend'}${m.role === 'owner' ? ' (eigenaar)' : ''}`).join(', ') || 'Geen'}</td>
                <td>{count(w.id)}</td>
                <td className="small">{dateNl(w.created_at)}</td>
                <td>
                  {w.kind === 'brandness'
                    ? <span className="pill ok">Altijd actief</span>
                    : (
                      <form action={setWorkspaceStatus} className="row" style={{ gap: 6 }}>
                        <input type="hidden" name="id" value={w.id} />
                        <select name="status" defaultValue={w.status} aria-label={`Status van ${w.naam}`}>
                          {Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                        <button className="btn sm" type="submit">Opslaan</button>
                      </form>
                    )}
                </td>
                <td>
                  {now?.id !== w.id && (
                    <form action={switchWorkspace}><input type="hidden" name="id" value={w.id} /><button className="btn sm navy" type="submit">Hier werken</button></form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small" style={{ marginTop: 12 }}>Met "Hier werken" zie je de app zoals die klant hem ziet, met jouw rechten als beheerder. De status zet je nu nog met de hand. Na de koppeling met Stripe gaat dat vanzelf.</p>
    </main>
  );
}
