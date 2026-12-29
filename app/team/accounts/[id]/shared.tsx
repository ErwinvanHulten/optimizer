import { methodiekFor, actionKeyFor, ACTION_INFO, basisKind } from '@/lib/methodiek';
import { CardActions } from './ui';
import { ChangeView } from './change-view';

export const MSG: Record<string, string> = {
  added: 'Account toegevoegd. Start bij Basis op orde, of klik op Nu analyseren voor de eerste kaarten.',
  invite: 'Uitnodiging verstuurd. De klant accepteert hem in Google Ads bij Toegang en beveiliging, tabblad Beheerders.',
  saved: 'Doelstelling opgeslagen. Nieuwe berekeningen bij de volgende analyse.',
  analysed: 'Analyse klaar. Alles is bijgewerkt.',
  pending: 'De klant heeft de uitnodiging nog niet geaccepteerd.',
  linked: 'Gekoppeld! Het account doet nu mee in de motor.',
  automation: 'Instellingen voor automatisch doorvoeren opgeslagen.',
  products_saved: 'Instellingen voor productlabels opgeslagen. De labels worden bij de volgende analyse bijgewerkt.',
  automation_run: 'Opgeslagen. Wat direct mocht, is meteen doorgevoerd. Je ziet het in het logboek.'
};

export function Flash({ sp }: { sp: { m?: string; e?: string } }) {
  return (
    <>
      {sp.m && MSG[sp.m] && <div className={`alert ${sp.m === 'pending' ? 'info' : 'ok'}`}>{MSG[sp.m]}</div>}
      {sp.e && <div className="alert err">{sp.e}</div>}
    </>
  );
}

// Welke tab hoort bij een open kaart
export function bucketOf(c: { detector: string; fingerprint: string; change?: any }): 'basis' | 'zoektermen' | 'todos' | 'auto' {
  if (basisKind(c)) return 'basis';
  if (c.detector === 'ngram_waste') return 'zoektermen';
  const k = actionKeyFor(c);
  if (k && ACTION_INFO[k].tier === 'auto') return 'auto';
  return 'todos';
}

export function ActionCard({ c, accountId, hint }: { c: any; accountId: string; hint?: string }) {
  const m = methodiekFor(c.detector);
  const key = actionKeyFor(c);
  return (
    <article className="card" style={{ border: '1px solid var(--line)', padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="row" style={{ gap: 8 }}>
        <span className={`pill ${c.prio}`}>{c.prio}</span>
        <span className="pill">{c.module}</span>
        {key && <span className="pill ext">{ACTION_INFO[key].tier === 'akkoord' ? 'Na jouw akkoord' : 'Kan automatisch'}</span>}
        {c.campaign_name && <span className="small">Campagne: <strong style={{ color: 'var(--navy)' }}>{c.campaign_name}</strong></span>}
      </div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 24 }}>
        <div style={{ flex: '999 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ fontSize: 19, lineHeight: 1.3 }}>{c.title}</h3>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: '#3d4659' }}>{c.why_team}</p>
          {c.change_text && <ChangeView text={c.change_text} />}
          {(c.warnings ?? []).map((w: string, i: number) => <div key={i} className={`alert ${w.startsWith('Automatisch doorvoeren mislukt') ? 'err' : 'info'}`} style={{ fontSize: 13 }}><strong>Let op:</strong> {w}</div>)}
          {(m?.stappen?.length ?? 0) > 0 && (
            <details>
              <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 700 }}>Vervolgstappen</summary>
              <ol style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 14, lineHeight: 1.6 }}>{m!.stappen.map((st, i) => <li key={i}>{st}</li>)}</ol>
            </details>
          )}
        </div>
        <div style={{ flex: '1 1 230px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px' }}>
            <div className="small">Geschatte impact</div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{c.impact_label}</div>
            <div className="small" style={{ marginTop: 4 }}>Zekerheid: <strong style={{ color: 'var(--navy)' }}>{c.confidence}</strong></div>
          </div>
          <CardActions cardId={c.id} accountId={accountId} canApply={!!key} hint={hint ?? (key ? 'Terugdraaien kan via het logboek.' : undefined)} />
        </div>
      </div>
    </article>
  );
}

const n0 = (n: number) => Math.round(n).toLocaleString('nl-NL');
const p0 = (n: number) => Math.round(n * 100) + '%';

export function FunnelView({ f }: { f: any }) {
  if (!f) return null;
  const measured = f.measured?.cart && f.measured?.checkout;
  const stages = [
    { label: 'Klikken', v: f.clicks },
    { label: 'Winkelwagen', v: f.cart },
    { label: 'Checkout', v: f.checkout },
    { label: 'Aankoop', v: f.purchase }
  ];
  const max = Math.max(1, f.clicks);
  const cartAb = f.cart ? 1 - f.purchase / f.cart : 0;
  const coAb = f.checkout ? 1 - f.purchase / f.checkout : 0;
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="row between">
        <h2 style={{ fontSize: 18 }}>Funnel, laatste 30 dagen</h2>
        <span className="small">advertentieverkeer van actieve campagnes</span>
      </div>
      {!measured && <div className="alert info" style={{ fontSize: 13 }}>Winkelwagen of checkout wordt niet gemeten. Voeg add_to_cart en begin_checkout toe als secundaire conversies, dan zie je waar bezoekers afhaken.</div>}
      <div className="funnel">
        {stages.map((s, i) => (
          <div key={s.label}>
            <div className="f-row">
              <span>{s.label}</span>
              <div className="f-bar"><span style={{ width: `${Math.max(1.5, (s.v / max) * 100)}%` }} /></div>
              <strong style={{ textAlign: 'right' }}>{n0(s.v)}</strong>
            </div>
            {i > 0 && stages[i - 1].v > 0 && measured && (
              <div className={`f-drop ${(i === 3 && coAb > 0.5) || (i === 2 && f.cart && 1 - f.checkout / f.cart > 0.6) ? 'bad' : ''}`}>
                {p0(s.v / stages[i - 1].v)} gaat door{i === 3 ? ` · ${p0(coAb)} van de checkouts haakt af (grens 50%)` : i === 2 ? ` · ${p0(cartAb)} van de winkelwagens wordt geen aankoop (gebruikelijk 65 tot 75%)` : ''}
              </div>
            )}
          </div>
        ))}
      </div>
      {measured && (f.perCampaign ?? []).length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 700 }}>Per campagne</summary>
          <div className="scroll" style={{ marginTop: 10 }}>
            <table className="t">
              <thead><tr><th scope="col">Campagne</th><th scope="col">Kosten</th><th scope="col">Klikken</th><th scope="col">Winkelwagen</th><th scope="col">Checkout</th><th scope="col">Aankoop</th><th scope="col">Winkelwagen verlaten</th></tr></thead>
              <tbody>
                {f.perCampaign.slice(0, 15).map((c: any) => {
                  const ab = c.cart ? 1 - c.purchase / c.cart : null;
                  return (
                    <tr key={c.id}>
                      <th scope="row" style={{ fontWeight: 400 }}>{c.name}</th><td>€ {n0(c.cost)}</td><td>{n0(c.clicks)}</td><td>{n0(c.cart)}</td><td>{n0(c.checkout)}</td><td>{n0(c.purchase)}</td>
                      <td className={ab != null && ab >= 0.85 && c.cart >= 10 ? 's-red' : ''} style={{ fontWeight: 700 }}>{ab != null ? p0(ab) : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
