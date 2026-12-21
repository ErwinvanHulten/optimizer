import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireTeam } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { eur, num, pct, fmtCid, dateNl } from '@/lib/format';
import { TeamHeader, scoreClass } from '../../../components';
import { saveGoals, analyseNow, checkLink, decideCard, toggleChecklist } from '../../actions';
import { CHECKLIST, currentPeriod } from '@/lib/checklist';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const PRIO: Record<string, number> = { kritiek: 0, hoog: 1, middel: 2, laag: 3 };
const MSG: Record<string, string> = {
  added: 'Account toegevoegd. Klik op Nu analyseren voor de eerste kaarten, of wacht op de nachtrun.',
  invite: 'Uitnodiging verstuurd. De klant accepteert hem in Google Ads bij Toegang en beveiliging, tabblad Beheerders.',
  saved: 'Doelstelling opgeslagen. Nieuwe berekeningen bij de volgende analyse.',
  analysed: 'Analyse klaar. De kaarten hieronder zijn bijgewerkt.',
  pending: 'De klant heeft de uitnodiging nog niet geaccepteerd.',
  linked: 'Gekoppeld! Het account doet nu mee in de motor.'
};

export default async function AccountPage({ params, searchParams }: { params: { id: string }; searchParams: { m?: string; e?: string } }) {
  await requireTeam();
  const sb = supabaseServer();
  const { data: a } = await sb.from('accounts').select('*').eq('id', params.id).single();
  if (!a) notFound();

  const period = currentPeriod();
  const [{ data: cards }, { data: camps }, { data: log }, { data: checks }] = await Promise.all([
    sb.from('action_cards').select('*').eq('account_id', a.id).eq('status', 'open'),
    sb.from('campaign_stats').select('*').eq('account_id', a.id).order('cost30', { ascending: false }),
    sb.from('changelog').select('*').eq('account_id', a.id).order('applied_at', { ascending: false }).limit(20),
    sb.from('checklist_checks').select('item_key,checked_at').eq('account_id', a.id).eq('period', period)
  ]);
  const rankOf = (c: { ai_notes?: { rank?: number } | null }) => c.ai_notes?.rank ?? 999;
  const open = (cards ?? []).sort((x, y) => rankOf(x) - rankOf(y) || PRIO[x.prio] - PRIO[y.prio] || Number(y.impact_value) - Number(x.impact_value));
  const done = new Set((checks ?? []).map((c) => c.item_key));
  const partial = a.last_error?.startsWith('Deel van');
  const cs = camps ?? [];
  const cost = cs.reduce((s, c) => s + Number(c.cost30), 0);
  const conv = cs.reduce((s, c) => s + Number(c.conv30), 0);
  const value = cs.reduce((s, c) => s + Number(c.value30), 0);
  const marge = a.marge != null ? Number(a.marge) : null;
  const be = marge ? 1 / marge : null;
  const ecom = a.model === 'ecommerce';

  return (
    <>
      <TeamHeader active="account" />
      <main className="wrap">
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <div>
            <Link href="/team" style={{ fontSize: 14, textDecoration: 'none' }}>← Alle klanten</Link>
            <h1 className="h1" style={{ margin: '8px 0 4px' }}>{a.naam}</h1>
            <p className="small" style={{ margin: 0 }}>
              {ecom ? 'E-commerce' : 'Leadgen'} · {a.bron} · Google Ads {fmtCid(a.customer_id)}
              {a.last_synced_at && <> · bijgewerkt {dateNl(a.last_synced_at)}</>}
            </p>
          </div>
          <div className="row">
            {a.status === 'pending' && (
              <form action={checkLink}><input type="hidden" name="id" value={a.id} /><button className="btn ghost" type="submit">Status uitnodiging controleren</button></form>
            )}
            <form action={analyseNow}><input type="hidden" name="id" value={a.id} /><button className="btn" type="submit">Nu analyseren</button></form>
            <div className="card" style={{ padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="small">Accountscore</span>
              <span className={scoreClass(a.score)} style={{ fontSize: 28, fontWeight: 700 }}>{a.score ?? '–'}</span>
            </div>
          </div>
        </div>

        {searchParams.m && MSG[searchParams.m] && <div className={`alert ${searchParams.m === 'pending' ? 'info' : 'ok'}`}>{MSG[searchParams.m]}</div>}
        {searchParams.e && <div className="alert err">{searchParams.e}</div>}
        {a.status === 'pending' && !searchParams.m && <div className="alert info">Wacht op akkoord van de klant. Zodra de uitnodiging is geaccepteerd, neemt de nachtrun het account mee.</div>}
        {a.last_error && !partial && <div className="alert err">Laatste sync gaf een fout: {a.last_error}</div>}
        {a.last_error && partial && <details className="alert info"><summary style={{ cursor: 'pointer' }}>Een paar checks konden niet draaien voor dit account</summary><p style={{ margin: '8px 0 0', fontSize: 13 }}>{a.last_error}</p></details>}

        {a.ai_summary && (
          <section className="card" style={{ borderLeft: 0, background: 'var(--cream)', display: 'flex', gap: 16, alignItems: 'flex-start' }}>
            <span className="pill hoog" style={{ marginTop: 2 }}>Vandaag eerst</span>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }}>{a.ai_summary}</p>
          </section>
        )}

        <section className="card dark grid g6" aria-label="Resultaat 30 dagen">
          <div><div className="stat-label">Kosten 30 dagen</div><div style={{ fontSize: 20, fontWeight: 700 }}>{eur(cost)}</div></div>
          <div><div className="stat-label">Conversies</div><div style={{ fontSize: 20, fontWeight: 700 }}>{num(conv, 0)}</div></div>
          {ecom ? (
            <>
              <div><div className="stat-label">ROAS 30 dagen</div><div style={{ fontSize: 20, fontWeight: 700, color: 'var(--orange)' }}>{num(cost ? value / cost : 0)}</div></div>
              <div><div className="stat-label">Break even ROAS</div><div style={{ fontSize: 20, fontWeight: 700 }}>{be ? num(be) : '–'}</div></div>
              <div><div className="stat-label">Target ROAS</div><div style={{ fontSize: 20, fontWeight: 700 }}>{a.target_roas ? pct(Number(a.target_roas)) : '–'}</div></div>
              <div><div className="stat-label">Brutowinst na ads</div><div style={{ fontSize: 20, fontWeight: 700 }}>{marge ? eur(value * marge - cost) : '–'}</div></div>
            </>
          ) : (
            <>
              <div><div className="stat-label">CPA 30 dagen</div><div style={{ fontSize: 20, fontWeight: 700, color: 'var(--orange)' }}>{conv ? eur(cost / conv) : '–'}</div></div>
              <div><div className="stat-label">Target CPA</div><div style={{ fontSize: 20, fontWeight: 700 }}>{a.target_cpa ? eur(Number(a.target_cpa)) : '–'}</div></div>
              <div><div className="stat-label">Budget per maand</div><div style={{ fontSize: 20, fontWeight: 700 }}>{a.budget_maand ? eur(Number(a.budget_maand)) : '–'}</div></div>
              <div />
            </>
          )}
        </section>

        <section id="kaarten" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="row between"><h2 style={{ fontSize: 22 }}>Actiekaarten</h2><span className="small">{open.length} open</span></div>
          {open.length === 0 && <div className="card small">Geen open acties. {a.last_synced_at ? 'Alles ziet er goed uit volgens de huidige regels.' : 'Draai de eerste analyse.'}</div>}
          {open.map((c) => (
            <article key={c.id} className="card" style={{ border: '1px solid var(--line)', padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="row" style={{ gap: 8 }}>
                <span className={`pill ${c.prio}`}>{c.prio}</span>
                <span className="pill">{c.module}</span>
                {c.campaign_name && <span className="small">Campagne: <strong style={{ color: 'var(--navy)' }}>{c.campaign_name}</strong></span>}
              </div>
              <div className="row" style={{ alignItems: 'flex-start', gap: 24 }}>
                <div style={{ flex: '999 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <h3 style={{ fontSize: 19, lineHeight: 1.3 }}>{c.title}</h3>
                  <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: '#3d4659' }}>{c.why_team}</p>
                  {c.ai_notes?.toelichting && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }}><strong>Toelichting:</strong> {c.ai_notes.toelichting}</p>}
                  {c.change_text && <div className="change">{c.change_text}</div>}
                  {c.ai_notes?.stappen?.length > 0 && (
                    <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14, lineHeight: 1.6 }}>
                      {c.ai_notes.stappen.map((st: string, i: number) => <li key={i}>{st}</li>)}
                    </ol>
                  )}
                  {c.ai_notes?.let_op && <div className="alert info" style={{ fontSize: 13 }}><strong>Let op:</strong> {c.ai_notes.let_op}</div>}
                  <span className="small">Methodiek: {c.sop_url
                    ? <a href={c.sop_url} target="_blank" rel="noreferrer" style={{ fontWeight: 700 }}>{c.sop_ref} ↗</a>
                    : <strong style={{ color: 'var(--navy)' }}>{c.sop_ref}</strong>}</span>
                </div>
                <div style={{ flex: '1 1 230px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px' }}>
                    <div className="small">Geschatte impact</div>
                    <div style={{ fontSize: 20, fontWeight: 700 }}>{c.impact_label}</div>
                    <div className="small" style={{ marginTop: 4 }}>Zekerheid: <strong style={{ color: 'var(--navy)' }}>{c.confidence}</strong></div>
                  </div>
                  <form action={decideCard} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <input type="hidden" name="card_id" value={c.id} />
                    <input type="hidden" name="account_id" value={a.id} />
                    <button className="btn" type="submit" name="decision" value="applied">Doorgevoerd</button>
                    <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                      <input name="reason" placeholder="Reden (optioneel)" aria-label="Reden van afwijzen" style={{ flex: 1, minWidth: 0, font: 'inherit', fontSize: 13, minHeight: 40, padding: '0 10px', border: '1px solid #cfd4de', borderRadius: 8 }} />
                      <button className="btn ghost" type="submit" name="decision" value="rejected">Afwijzen</button>
                    </div>
                  </form>
                </div>
              </div>
            </article>
          ))}
        </section>

        <section id="checklist" className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row between">
            <h2 style={{ fontSize: 18 }}>Maandelijkse checklist {period}</h2>
            <span className="small">{done.size} van {CHECKLIST.length} afgevinkt</span>
          </div>
          <p className="small" style={{ margin: 0 }}>Punten die de API niet volledig kan controleren. Vink af als je het hebt nagelopen.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 10 }}>
            {CHECKLIST.map((it) => {
              const on = done.has(it.key);
              return (
                <form key={it.key} action={toggleChecklist} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px', background: on ? 'var(--greenbg)' : '#fff' }}>
                  <input type="hidden" name="account_id" value={a.id} />
                  <input type="hidden" name="period" value={period} />
                  <input type="hidden" name="item_key" value={it.key} />
                  <input type="hidden" name="checked" value={on ? '1' : '0'} />
                  <button type="submit" aria-label={on ? `${it.label}: afvinken ongedaan maken` : `${it.label}: afvinken`} style={{ width: 28, height: 28, minWidth: 28, borderRadius: 8, border: on ? 0 : '2px solid #cfd4de', background: on ? 'var(--green)' : '#fff', color: '#fff', cursor: 'pointer', fontWeight: 700 }}>{on ? '✓' : ''}</button>
                  <div style={{ fontSize: 14, lineHeight: 1.45 }}><strong>{it.label}</strong><div className="small">{it.hint}</div></div>
                </form>
              );
            })}
          </div>
        </section>

        <section className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
          <form action={saveGoals} className="card" style={{ flex: '1 1 360px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2 style={{ fontSize: 18 }}>Doelstelling klant</h2>
            <input type="hidden" name="id" value={a.id} />
            <div className="field"><label htmlFor="naam">Naam</label><input id="naam" name="naam" defaultValue={a.naam} /></div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              <div className="field"><label htmlFor="model">Type</label><select id="model" name="model" defaultValue={a.model}><option value="ecommerce">E-commerce</option><option value="leadgen">Leadgen</option></select></div>
              <div className="field"><label htmlFor="bron">Bron</label><select id="bron" name="bron" defaultValue={a.bron}><option value="intern">Intern</option><option value="extern">Extern</option></select></div>
              <div className="field"><label htmlFor="marge">Marge (%)</label><input id="marge" name="marge" inputMode="decimal" defaultValue={marge != null ? String(Math.round(marge * 1000) / 10) : ''} /></div>
              <div className="field"><label htmlFor="budget_maand">Budget / maand (€)</label><input id="budget_maand" name="budget_maand" inputMode="decimal" defaultValue={a.budget_maand ?? ''} /></div>
              <div className="field"><label htmlFor="target_roas">Target ROAS (%)</label><input id="target_roas" name="target_roas" inputMode="decimal" defaultValue={a.target_roas != null ? String(Math.round(Number(a.target_roas) * 100)) : ''} /></div>
              <div className="field"><label htmlFor="target_cpa">Target CPA (€)</label><input id="target_cpa" name="target_cpa" inputMode="decimal" defaultValue={a.target_cpa ?? ''} /></div>
            </div>
            <div className="field"><label htmlFor="brand_terms">Merktermen (komma gescheiden)</label><input id="brand_terms" name="brand_terms" placeholder="merknaam, merknaam.nl, oude naam" defaultValue={a.brand_terms ?? ''} /></div>
            <button className="btn navy" type="submit" style={{ alignSelf: 'flex-start' }}>Opslaan</button>
          </form>

          <div style={{ flex: '999 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ fontSize: 18 }}>Logboek</h2>
            <div className="scroll">
              <table className="t">
                <thead><tr><th scope="col" style={{ width: '16%' }}>Datum</th><th scope="col" style={{ width: '60%' }}>Wijziging</th><th scope="col" style={{ width: '24%' }}>Meting</th></tr></thead>
                <tbody>
                  {(log ?? []).length === 0 && <tr><td colSpan={3} className="small">Nog niets doorgevoerd.</td></tr>}
                  {(log ?? []).map((l) => (
                    <tr key={l.id}>
                      <td>{dateNl(l.applied_at)}</td>
                      <td>{l.description}</td>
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
          </div>
        </section>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ fontSize: 18 }}>Campagnes, laatste 30 dagen</h2>
          <div className="scroll">
            <table className="t">
              <thead><tr>
                <th scope="col" style={{ width: '30%' }}>Campagne</th><th scope="col" style={{ width: '12%' }}>Kosten</th><th scope="col" style={{ width: '10%' }}>Conv.</th>
                <th scope="col" style={{ width: '12%' }}>{ecom ? 'ROAS' : 'CPA'}</th><th scope="col" style={{ width: '14%' }}>Target</th><th scope="col" style={{ width: '12%' }}>Budget / dag</th><th scope="col" style={{ width: '10%' }}>IS verloren budget</th>
              </tr></thead>
              <tbody>
                {cs.length === 0 && <tr><td colSpan={7} className="small">Nog geen data. Draai een analyse.</td></tr>}
                {cs.map((c) => (
                  <tr key={c.campaign_id}>
                    <th scope="row" style={{ fontWeight: 400 }}><strong>{c.name}</strong><div className="small">{String(c.channel).toLowerCase()} · {String(c.status).toLowerCase()}</div></th>
                    <td>{eur(Number(c.cost30))}</td>
                    <td>{num(Number(c.conv30), 0)}</td>
                    <td>{ecom ? num(Number(c.cost30) ? Number(c.value30) / Number(c.cost30) : 0) : (Number(c.conv30) ? eur(Number(c.cost30) / Number(c.conv30)) : '–')}</td>
                    <td>{c.target_roas ? `tROAS ${pct(Number(c.target_roas))}` : c.target_cpa ? `tCPA ${eur(Number(c.target_cpa))}` : String(c.bidding).toLowerCase().replace(/_/g, ' ')}</td>
                    <td>{eur(Number(c.budget_daily))}</td>
                    <td>{c.budget_lost_is != null ? pct(Number(c.budget_lost_is)) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  );
}
