import { supabaseServer } from '@/lib/supabase/server';
import { actionKeyFor, basisKind, BASIS_AUTO, BASIS_LABELS, methodiekFor } from '@/lib/methodiek';
import { BasisRunner, ManualDone, StarterReview } from '../ui';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export default async function Basis({ params }: { params: { id: string } }) {
  const sb = supabaseServer();
  const [{ data: a }, { data: open }, { data: decided }] = await Promise.all([
    sb.from('accounts').select('id,last_synced_at,basis_done_at,brand_terms,starter_review,starter_done_at').eq('id', params.id).single(),
    sb.from('action_cards').select('*').eq('account_id', params.id).eq('status', 'open'),
    sb.from('ngram_decisions').select('ngram').eq('account_id', params.id)
  ]);
  if (!a) return null;
  const cards = (open ?? []).filter((c) => basisKind(c));
  const byKey = new Map(cards.filter((c) => basisKind(c) === 'auto').map((c) => [actionKeyFor(c)!, c]));
  const items = BASIS_AUTO.map((k) => {
    const c = byKey.get(k);
    return { key: k, cardId: c?.id ?? null, label: BASIS_LABELS[k].label, uitleg: BASIS_LABELS[k].uitleg, detail: c ? c.title : null };
  });
  const manual = cards.filter((c) => basisKind(c) === 'manual');
  const done = new Set((decided ?? []).map((d) => String(d.ngram)));
  const evidence = ((a.starter_review as any[]) ?? []).filter((e) => !done.has(e.word));

  return (
    <>
      <div>
        <h2 style={{ fontSize: 24 }}>Basis op orde</h2>
        <p style={{ margin: '6px 0 0', color: 'var(--muted)', maxWidth: 760 }}>
          Instellingen die vanaf dag 1 goed moeten staan, volgens de PPC OS methodiek. De automatische punten zet de Optimizer in één keer goed. Elke wijziging komt in het logboek en is terug te draaien.
        </p>
      </div>
      {!a.brand_terms && <div className="alert info">Vul bij Instellingen de merktermen in. Zonder merktermen kan de Optimizer geen merkuitsluitingen instellen.</div>}

      <BasisRunner accountId={a.id} items={items} analysed={!!a.last_synced_at} />

      {a.last_synced_at && <StarterReview accountId={a.id} evidence={evidence} done={!!a.starter_done_at} />}

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <h2 style={{ fontSize: 20 }}>Even handmatig nalopen</h2>
          <p className="small" style={{ margin: '4px 0 0' }}>Deze punten kan de API niet veilig zelf instellen. Volg de stappen en klik op Gedaan.</p>
        </div>
        {manual.length === 0 && <p className="small" style={{ margin: 0 }}>{a.last_synced_at ? 'Niets meer te doen. Alles staat goed.' : 'Verschijnt na de eerste analyse.'}</p>}
        <ul className="basis-list">
          {manual.map((c) => {
            const m = methodiekFor(c.detector);
            return (
              <li key={c.id} className="b-todo" style={{ alignItems: 'flex-start' }}>
                <span className="b-icon" aria-hidden="true" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{c.title}</div>
                  <div className="small">{c.why_team}</div>
                  {(m?.stappen?.length ?? 0) > 0 && (
                    <details style={{ marginTop: 6 }}>
                      <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>Stappen</summary>
                      <ol style={{ margin: '6px 0 0', paddingLeft: 20, fontSize: 13, lineHeight: 1.6 }}>{m!.stappen.map((s, i) => <li key={i}>{s}</li>)}</ol>
                    </details>
                  )}
                </div>
                <ManualDone cardId={c.id} accountId={a.id} />
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
