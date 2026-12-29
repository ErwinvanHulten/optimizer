import Link from 'next/link';
import { requireStaff, currentWorkspace } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { ACTION_INFO, autoOn, OPT_IN, type ActionKey } from '@/lib/methodiek';
import { TeamHeader } from '../../components';
import { LiveFeed, Counter, StopSwitch, type FeedEvent } from '../../live';

export const dynamic = 'force-dynamic';

const UITLEG: Partial<Record<string, string>> = {
  apps: 'Sluit alle app categorieën uit op accountniveau.',
  display_off: 'Zet het Display Netwerk uit op zoekcampagnes.',
  ngram: 'Woordcombinaties die 2x de orderwaarde of target CPA kosten zonder conversie, in de lijst N-gram.',
  brand_negatives: 'Merktermen uitsluiten in niet merk zoekcampagnes.',
  geo: 'Locatieoptie op Aanwezigheid.',
  pmax_automation: 'Laat Google geen eigen teksten en beelden genereren in PMax.',
  rotation: 'Advertentierotatie op Optimaliseren.',
  link_lists: 'Nieuwe campagnes direct aan de lijsten Irrelevant, N-gram en Merk.',
  pacing: 'Dagbudgetten richting het maandbudget, maximaal 15% per keer.',
  targets: 'Doel ROAS of CPA in stappen van 10%, alleen bij 30+ conversies.',
  budget_shift: 'Budget van campagnes onder break-even naar campagnes erboven.',
  term_exclude: 'Zoektermen die bij de dagelijkse beoordeling met hoge zekerheid niet relevant zijn, in de lijst Irrelevant.',
  profit_budget: 'Elke nacht hooguit één budgetverschuiving naar een winstgevende campagne, alleen e-commerce met marge.',
  partners_off: 'Zoekpartners uit als ze slechter presteren.',
  conversions: 'Tussenstappen of dubbele metingen naar secundair.',
  irrelevant: 'Startlijst en vroeg signaal, na controle door een gebruiker.',
  add_keywords: 'Zoektermen met 2+ conversies als exact zoekwoord.',
  pause_keywords: 'Zoekwoorden met 100+ klikken en 2x target zonder conversie.',
  remove_conflicts: 'Uitsluitingen die eigen zoekwoorden blokkeren.'
};

export default async function TeamAutomatiseringen() {
  await requireStaff();
  const ws = await currentWorkspace();
  const sb = supabaseServer();
  const { data: wsAccs } = await sb.from('accounts').select('id').eq('workspace_id', ws?.id ?? '');
  const inWs = (wsAccs ?? []).map((a) => a.id).concat('00000000-0000-0000-0000-000000000000');
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const since90 = new Date(Date.now() - 90 * 86400000).toISOString();
  const [{ data: stop }, { data: accounts }, { data: prefs }, { data: log }, { data: feed }, { data: measured }] = await Promise.all([
    sb.from('app_settings').select('value').eq('key', 'automation_stop').maybeSingle(),
    sb.from('accounts').select('id,naam,automation_enabled,status').eq('status', 'active').eq('workspace_id', ws?.id ?? ''),
    sb.from('account_automation').select('account_id,action_key,enabled').in('account_id', inWs),
    sb.from('changelog').select('action_type,source,account_id,applied_at').in('account_id', inWs).gte('applied_at', monthStart.toISOString()).is('reverted_at', null).limit(10000),
    sb.from('events').select('*').in('account_id', inWs).in('kind', ['auto', 'doorgevoerd', 'teruggedraaid']).order('created_at', { ascending: false }).limit(25),
    sb.from('changelog').select('action_type,source,verdict,result').in('account_id', inWs).gte('applied_at', since90).not('verdict', 'is', null).limit(10000)
  ]);
  // Wat elke regel oplevert: oordelen na 14 dagen, laatste 90 dagen
  const effect = new Map<string, { n: number; werkt: number; gelijk: number; slechter: number; weinig: number; winst: number }>();
  for (const m of measured ?? []) {
    const k = String(m.action_type ?? 'overig');
    const e = effect.get(k) ?? { n: 0, werkt: 0, gelijk: 0, slechter: 0, weinig: 0, winst: 0 };
    const v = String(m.verdict);
    e.n++;
    if (v.startsWith('Werkt')) e.werkt++; else if (v.startsWith('Slechter')) e.slechter++; else if (v.startsWith('Te weinig') || v.startsWith('Geen baseline')) e.weinig++; else e.gelijk++;
    const d = Number((m.result as any)?.diff);
    if (isFinite(d)) e.winst += d;
    effect.set(k, e);
  }
  const effectRows = [...effect.entries()].sort((a, b) => b[1].n - a[1].n);
  const stopped = stop?.value === true;
  const accs = accounts ?? [];
  const names = Object.fromEntries(accs.map((a) => [a.id, a.naam]));
  const prefsBy = new Map<string, { action_key: string; enabled: boolean }[]>();
  (prefs ?? []).forEach((p) => prefsBy.set(p.account_id, [...(prefsBy.get(p.account_id) ?? []), p]));
  const autoAccs = accs.filter((a) => a.automation_enabled);
  const rules: { key: string; label: string; tier: string }[] = [
    ...Object.entries(ACTION_INFO).filter(([, v]) => v.tier === 'auto').map(([k, v]) => ({ key: k, label: v.label, tier: OPT_IN.includes(k) ? 'optin' : 'auto' })),
    { key: 'targets', label: 'Doel ROAS en CPA automatisch bijstellen', tier: 'optin' },
    { key: 'profit_budget', label: 'Budget naar winstgevende campagnes', tier: 'optin' },
    ...Object.entries(ACTION_INFO).filter(([, v]) => v.tier === 'akkoord').map(([k, v]) => ({ key: k, label: v.label, tier: 'akkoord' }))
  ];
  const doneMonth = (key: string) => (log ?? []).filter((l) => (key === 'targets' ? ['troas', 'tcpa'].includes(String(l.action_type)) && l.source === 'auto' : key === 'profit_budget' ? l.action_type === 'budget_shift' && l.source === 'auto' : l.action_type === key));
  const totalMonth = (log ?? []).filter((l) => l.source === 'auto' || l.source === 'app').length;

  return (
    <>
      <TeamHeader active="automatiseringen" />
      <main className="wrap">
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <div>
            <p className="eyebrow">Over al je klanten</p>
            <h1 className="h1">Automatiseringen</h1>
            <p className="small" style={{ margin: '6px 0 0', maxWidth: 720 }}>Veilige wijzigingen gaan elke nacht vanzelf en zijn terug te draaien. Budget, targets en structuur wachten op akkoord, tenzij je ze per klant zelf aanzet.</p>
          </div>
          <StopSwitch on={stopped} />
        </div>
        {stopped && <div className="alert err">De noodstop staat aan. Er wordt bij geen enkele klant iets automatisch doorgevoerd. Analyses en de uurcheck lopen gewoon door.</div>}

        <section className="card dark live-band">
          <div className="grid g4">
            <div><div className="stat-label">Wijzigingen deze maand</div><div className="stat"><Counter value={totalMonth} liveKinds={['auto', 'doorgevoerd']} /></div></div>
            <div><div className="stat-label">Daarvan automatisch</div><div className="stat"><Counter value={(log ?? []).filter((l) => l.source === 'auto').length} liveKinds={['auto']} /></div></div>
            <div><div className="stat-label">Klanten met automatisering aan</div><div className="stat">{autoAccs.length} <span style={{ fontSize: 16, color: '#c9cfdb' }}>van {accs.length}</span></div></div>
            <div><div className="stat-label">Status</div><div className="stat" style={{ color: stopped ? 'var(--orange)' : '#4cc38a', fontSize: 24 }}>{stopped ? 'Gestopt' : 'Draait'}</div></div>
          </div>
        </section>

        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="row between">
            <h2 style={{ fontSize: 18 }}>Wat het oplevert</h2>
            <span className="small">Gemeten 14 dagen na elke wijziging, laatste 90 dagen</span>
          </div>
          {effectRows.length === 0 ? (
            <p className="small" style={{ margin: 0 }}>Nog niets gemeten. Elke wijziging wordt 14 dagen na het doorvoeren vergeleken met de 14 dagen ervoor.</p>
          ) : (
            <div className="scroll">
              <table className="t">
                <thead><tr><th scope="col" style={{ width: '34%' }}>Actie</th><th scope="col">Gemeten</th><th scope="col">Werkt</th><th scope="col">Geen effect</th><th scope="col">Slechter</th><th scope="col">Te weinig data</th><th scope="col">Winst verschil</th></tr></thead>
                <tbody>
                  {effectRows.map(([k, e]) => (
                    <tr key={k}>
                      <th scope="row" style={{ fontWeight: 700 }}>{ACTION_INFO[k as ActionKey]?.label ?? k}</th>
                      <td>{e.n}</td>
                      <td className="s-green"><strong>{e.werkt}</strong></td>
                      <td>{e.gelijk}</td>
                      <td className={e.slechter ? 's-red' : ''}><strong>{e.slechter}</strong></td>
                      <td className="small">{e.weinig}</td>
                      <td><strong className={e.winst < 0 ? 's-red' : e.winst > 0 ? 's-green' : ''}>{e.winst ? `${e.winst > 0 ? '+ ' : ''}€ ${Math.round(e.winst).toLocaleString('nl-NL')}` : '–'}</strong><div className="small">per 14 dagen, e-commerce</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="small" style={{ margin: 0 }}>Drie keer op rij slechter voor dezelfde automatische actie op één account? Dan zet de Optimizer die actie voor dat account zelf uit en meldt dat in het logboek. De meting corrigeert niet voor seizoen of acties van de klant: lees het als richting, niet als bewijs.</p>
        </section>

        <section className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
          <div style={{ flex: '999 1 560px', minWidth: 0 }} className="card">
            <h2 style={{ fontSize: 18, marginBottom: 10 }}>Regels</h2>
            <ul className="q-list">
              {rules.map((r) => {
                const on = r.tier === 'akkoord' ? [] : autoAccs.filter((a) => autoOn(r.key, prefsBy.get(a.id)));
                const done = doneMonth(r.key);
                const last = done.map((d) => d.applied_at as string).sort().pop();
                return (
                  <li key={r.key} className="q-row" style={{ alignItems: 'flex-start' }}>
                    <span className={`q-dot ${stopped ? 'err' : r.tier === 'akkoord' ? 'wacht' : on.length ? 'gepland' : ''}`} aria-hidden="true" style={{ marginTop: 6 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>{r.label}</div>
                      <div className="small">{UITLEG[r.key]}</div>
                      {r.tier !== 'akkoord' && on.length > 0 && <div className="small" style={{ marginTop: 2 }}>Aan bij: {on.slice(0, 6).map((a) => a.naam).join(', ')}{on.length > 6 ? ` en ${on.length - 6} meer` : ''}</div>}
                    </div>
                    <div style={{ textAlign: 'right', minWidth: 150 }}>
                      <span className={`pill ${r.tier === 'auto' ? 'ok' : r.tier === 'optin' ? 'ext' : ''}`}>{r.tier === 'auto' ? 'Automatisch' : r.tier === 'optin' ? 'Per klant aan te zetten' : 'Na akkoord'}</span>
                      <div className="small" style={{ marginTop: 4 }}>{done.length}x deze maand{last ? ` · laatst ${new Date(last).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}` : ''}</div>
                      {r.tier !== 'akkoord' && <div className="small">{on.length} van {autoAccs.length} klanten</div>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="small" style={{ margin: '10px 0 0' }}>Per klant aan of uit zetten doe je bij de klant onder Instellingen. Klanten waarbij automatisering helemaal uit staat: {accs.filter((a) => !a.automation_enabled).map((a) => <Link key={a.id} href={`/team/accounts/${a.id}/instellingen`} style={{ marginRight: 6 }}>{a.naam}</Link>)}</p>
          </div>
          <div style={{ flex: '1 1 340px', minWidth: 0 }}>
            <LiveFeed initial={(feed ?? []) as FeedEvent[]} names={names} kinds={['auto', 'doorgevoerd', 'teruggedraaid']} title="Automatiseringslogboek" max={25} />
          </div>
        </section>
      </main>
    </>
  );
}
