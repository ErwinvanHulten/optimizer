import { requireTeam } from '@/lib/auth';
import { getStatus } from '@/lib/google-connection';
import { listMccAccounts, errorText } from '@/lib/gads';
import { redirectUri } from '@/lib/oauth';
import { dateNl } from '@/lib/format';
import { headers } from 'next/headers';
import { TeamHeader } from '../../components';

export const dynamic = 'force-dynamic';

export default async function Instellingen({ searchParams }: { searchParams: { m?: string; e?: string; test?: string } }) {
  const me = await requireTeam();
  const status = await getStatus();
  const h = headers();
  const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('x-forwarded-host') || h.get('host')}`;

  let test: { ok: boolean; text: string } | null = null;
  if (searchParams.test) {
    try { const list = await listMccAccounts(); test = { ok: true, text: `Verbinding werkt: ${list.length} actieve accounts onder het MCC.` }; }
    catch (e) { test = { ok: false, text: errorText(e) }; }
  }
  const isAdmin = me.role === 'admin';

  return (
    <>
      <TeamHeader active="instellingen" />
      <main className="wrap" style={{ maxWidth: 820 }}>
        <div><p className="eyebrow">Instellingen</p><h1 className="h1">Google Ads koppeling</h1></div>
        {searchParams.m === 'connected' && <div className="alert ok">Gekoppeld! De motor gebruikt vanaf nu deze verbinding.</div>}
        {searchParams.e && <div className="alert err">{searchParams.e}</div>}
        {test && <div className={`alert ${test.ok ? 'ok' : 'err'}`}>{test.text}</div>}

        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 28 }}>
          <div className="row between">
            <div>
              <div className="stat-label">Status</div>
              <div style={{ fontSize: 22, fontWeight: 700 }} className={status.connected ? 's-green' : 's-red'}>
                {status.connected ? 'Gekoppeld' : status.last_error ? 'Koppeling werkt niet meer' : 'Nog niet gekoppeld'}
              </div>
              <div className="small" style={{ marginTop: 4 }}>
                {status.source === 'app' && <>Via {status.email ?? 'onbekend account'}{status.connected_at && <>, sinds {dateNl(status.connected_at)}</>}</>}
                {status.source === 'env' && <>Via de refresh token in Vercel. Koppel via de knop om dat te vervangen.</>}
                {status.source === 'none' && <>Koppel met het Google account dat beheerder is op het MCC.</>}
              </div>
            </div>
            <div className="row">
              <a className="btn ghost" href="/team/instellingen?test=1">Test verbinding</a>
              {isAdmin
                ? <a className="btn navy" href="/api/google/connect">{status.source === 'app' ? 'Opnieuw koppelen' : 'Koppel Google Ads'}</a>
                : <span className="small">Alleen een admin kan koppelen</span>}
            </div>
          </div>
          {status.last_error && <div className="alert err">Laatste fout: {status.last_error}</div>}
        </section>

        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 28 }}>
          <h2 style={{ fontSize: 18 }}>Eenmalig instellen in Google Cloud</h2>
          <p className="small" style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
            Voeg bij je OAuth client (type Web application) onder <strong>Authorized redirect URIs</strong> precies deze URL toe:
          </p>
          <div className="change">{redirectUri(origin)}</div>
          <p className="small" style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
            Zet daarnaast het OAuth consent screen op <strong>In production</strong>, anders verloopt de koppeling na 7 dagen.
          </p>
        </section>
      </main>
    </>
  );
}
