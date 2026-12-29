import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { getAdGroups, weak, type AdGroupInfo } from '@/lib/gads-ads';
import { errorText } from '@/lib/gads';
import { RsaWriter, ExtensionsWriter } from '../write-ui';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const STRENGTH: Record<string, { label: string; cls: string }> = {
  EXCELLENT: { label: 'Uitstekend', cls: 'ok' }, GOOD: { label: 'Goed', cls: 'ok' }, AVERAGE: { label: 'Gemiddeld', cls: 'middel' },
  POOR: { label: 'Slecht', cls: 'kritiek' }, PENDING: { label: 'In behandeling', cls: '' }
};

export default async function Teksten({ params }: { params: { id: string } }) {
  const sb = supabaseServer();
  const [{ data: a }, { data: profile }] = await Promise.all([
    sb.from('accounts').select('id,customer_id,naam').eq('id', params.id).single(),
    sb.from('account_profile').select('website').eq('account_id', params.id).maybeSingle()
  ]);
  if (!a) return null;
  let groups: AdGroupInfo[] = []; let err: string | null = null;
  try { groups = await getAdGroups(a.customer_id); } catch (e) { err = errorText(e); }
  const weakOnes = groups.filter(weak);
  const base = `/team/accounts/${a.id}`;

  return (
    <>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h2 style={{ fontSize: 24 }}>Teksten</h2>
          <p style={{ margin: '6px 0 0', color: 'var(--muted)', maxWidth: 760 }}>
            Claude schrijft op basis van de website en het bedrijfsprofiel. Elke claim krijgt een citaat van de site, en de Optimizer controleert lengte, vorm en of dat citaat echt op de site staat. Niets komt in Google Ads zonder dat jij op Plaatsen klikt.
          </p>
        </div>
        <Link href={`${base}/opzetten`} className="btn ghost">Nieuwe zoekcampagne opzetten</Link>
      </div>
      {!profile?.website && <div className="alert info">Vul eerst het bedrijfsprofiel in bij <Link href={`${base}/instellingen`}>Instellingen</Link>, met in ieder geval de website.</div>}
      {err && <div className="alert err">Advertentiegroepen konden niet worden opgehaald: {err}</div>}

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="row between">
          <h3 style={{ fontSize: 18 }}>Advertenties per advertentiegroep</h3>
          <span className="small">{weakOnes.length ? `${weakOnes.length} met een zwakke of geen advertentie` : groups.length ? 'Alle advertenties minimaal goed' : ''}</span>
        </div>
        {!err && groups.length === 0 && <p className="small" style={{ margin: '6px 0' }}>Geen actieve zoekcampagnes. Gebruik "Nieuwe zoekcampagne opzetten".</p>}
        <ul className="q-list">
          {[...weakOnes, ...groups.filter((g) => !weak(g))].map((g) => {
            const best = g.ads.map((x) => x.strength).sort((x, y) => ['EXCELLENT', 'GOOD', 'AVERAGE', 'POOR'].indexOf(x) - ['EXCELLENT', 'GOOD', 'AVERAGE', 'POOR'].indexOf(y))[0];
            const s = STRENGTH[best ?? ''] ?? { label: g.ads.length ? best : 'Geen advertentie', cls: 'kritiek' };
            return (
              <li key={g.rn} className="q-row" style={{ alignItems: 'flex-start' }}>
                <span className={`q-dot ${weak(g) ? 'err' : 'klaar'}`} aria-hidden="true" style={{ marginTop: 6 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{g.name}</div>
                  <div className="small">{g.campaignName} · {g.ads.length} actieve RSA{g.ads.length === 1 ? '' : "'s"}{g.ads[0] ? ` · ${g.ads[0].headlines} koppen, ${g.ads[0].descriptions} beschrijvingen` : ''} · {g.keywords.length} zoekwoorden · € {Math.round(g.cost30)} in 30 dagen</div>
                </div>
                <span className={`pill ${s.cls}`}>{s.label}</span>
                {profile?.website && <RsaWriter accountId={a.id} adGroupRn={g.rn} label={weak(g) ? 'Nieuwe advertentie schrijven' : 'Herschrijven'} />}
              </li>
            );
          })}
        </ul>
      </section>

      {profile?.website && <ExtensionsWriter accountId={a.id} />}
    </>
  );
}
