import { supabaseServer } from '@/lib/supabase/server';
import { eur } from '@/lib/format';
import { NgramReview, SignalList } from '../ui';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export default async function Zoektermen({ params }: { params: { id: string } }) {
  const sb = supabaseServer();
  const [{ data: a }, { data: card }, { data: decisions }] = await Promise.all([
    sb.from('accounts').select('id,last_synced_at,model,early_signals').eq('id', params.id).single(),
    sb.from('action_cards').select('*').eq('account_id', params.id).eq('status', 'open').eq('detector', 'ngram_waste').maybeSingle(),
    sb.from('ngram_decisions').select('ngram,decision,decided_at').eq('account_id', params.id).order('decided_at', { ascending: false }).limit(60)
  ]);
  if (!a) return null;
  const grams = (card?.change?.ngrams ?? []) as any[];
  const total = grams.reduce((t, g) => t + Number(g.cost || 0), 0);
  const threshold = card?.why_team ? String(card.why_team).match(/Drempel:[^.]*\./)?.[0] ?? null : null;
  const excluded = (decisions ?? []).filter((d) => d.decision === 'exclude');
  const kept = (decisions ?? []).filter((d) => d.decision === 'keep');

  return (
    <>
      <div>
        <h2 style={{ fontSize: 24 }}>Zoektermen</h2>
        <p style={{ margin: '6px 0 0', color: 'var(--muted)', maxWidth: 780 }}>
          {grams.length
            ? <>De Optimizer vond <strong style={{ color: 'var(--navy)' }}>{grams.length} woordcombinaties</strong> die de afgelopen 30 dagen samen <strong style={{ color: 'var(--navy)' }}>{eur(total)}</strong> kostten zonder één conversie. Klap een woord open om de echte zoektermen te zien. Vink uit wat je wilt houden.</>
            : a.last_synced_at ? 'Geen woordcombinaties boven de drempel. Je kunt hieronder wel zelf woorden uitsluiten.' : 'Draai eerst een analyse.'}
        </p>
      </div>

      <SignalList accountId={a.id} signals={((a.early_signals as any[]) ?? [])} />

      <NgramReview accountId={a.id} cardId={card?.id ?? null} grams={grams} threshold={threshold} />

      {(excluded.length > 0 || kept.length > 0) && (
        <section className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
          <div className="card" style={{ flex: '1 1 320px' }}>
            <h3 style={{ fontSize: 16, marginBottom: 10 }}>Eerder uitgesloten</h3>
            <div className="row" style={{ gap: 6 }}>{excluded.map((d) => <span key={d.ngram} className="chip muted">"{d.ngram}"</span>)}</div>
          </div>
          <div className="card" style={{ flex: '1 1 320px' }}>
            <h3 style={{ fontSize: 16, marginBottom: 4 }}>Bewust gehouden</h3>
            <p className="small" style={{ margin: '0 0 10px' }}>Worden 90 dagen niet opnieuw voorgesteld.</p>
            <div className="row" style={{ gap: 6 }}>{kept.map((d) => <span key={d.ngram} className="chip muted">"{d.ngram}"</span>)}</div>
          </div>
        </section>
      )}
    </>
  );
}
