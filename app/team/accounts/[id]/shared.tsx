import { methodiekFor, actionKeyFor, ACTION_INFO, basisKind } from '@/lib/methodiek';
import { CardActions } from './ui';

export const MSG: Record<string, string> = {
  added: 'Account toegevoegd. Start bij Basis op orde, of klik op Nu analyseren voor de eerste kaarten.',
  invite: 'Uitnodiging verstuurd. De klant accepteert hem in Google Ads bij Toegang en beveiliging, tabblad Beheerders.',
  saved: 'Doelstelling opgeslagen. Nieuwe berekeningen bij de volgende analyse.',
  analysed: 'Analyse klaar. Alles is bijgewerkt.',
  pending: 'De klant heeft de uitnodiging nog niet geaccepteerd.',
  linked: 'Gekoppeld! Het account doet nu mee in de motor.',
  automation: 'Instellingen voor automatisch doorvoeren opgeslagen.'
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
          {c.change_text && <div className="change">{c.change_text}</div>}
          {(c.warnings ?? []).map((w: string, i: number) => <div key={i} className={`alert ${w.startsWith('Automatisch doorvoeren mislukt') ? 'err' : 'info'}`} style={{ fontSize: 13 }}><strong>Let op:</strong> {w}</div>)}
          {(m?.stappen?.length ?? 0) > 0 && (
            <details>
              <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 700 }}>Vervolgstappen volgens de methodiek</summary>
              <ol style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 14, lineHeight: 1.6 }}>{m!.stappen.map((st, i) => <li key={i}>{st}</li>)}</ol>
            </details>
          )}
          <span className="small">Methodiek: {c.sop_url ? <a href={c.sop_url} target="_blank" rel="noreferrer" style={{ fontWeight: 700 }}>{c.sop_ref} ↗</a> : <strong style={{ color: 'var(--navy)' }}>{c.sop_ref}</strong>}</span>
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
