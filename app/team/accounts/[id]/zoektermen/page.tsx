import { supabaseServer } from '@/lib/supabase/server';
import { eur } from '@/lib/format';
import Link from 'next/link';
import { NgramReview, SignalList, RevertWord } from '../ui';
import { TermReview } from './review';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export default async function Zoektermen({ params, searchParams }: { params: { id: string }; searchParams: { v?: string } }) {
  const sb = supabaseServer();
  const [{ data: a }, { data: card }, { data: decisions }, { data: review }] = await Promise.all([
    sb.from('accounts').select('id,last_synced_at,model,early_signals').eq('id', params.id).single(),
    sb.from('action_cards').select('*').eq('account_id', params.id).eq('status', 'open').eq('detector', 'ngram_waste').maybeSingle(),
    sb.from('ngram_decisions').select('ngram,decision,decided_at').eq('account_id', params.id).order('decided_at', { ascending: false }).limit(60),
    sb.from('search_term_reviews').select('term,word,exact,reason,zeker,source,campaign_name,clicks,cost,first_seen').eq('account_id', params.id).eq('status', 'open').order('cost', { ascending: false }).limit(300)
  ]);
  if (!a) return null;
  const view = searchParams.v === 'uitgesloten' ? 'uitgesloten' : searchParams.v === 'combinaties' ? 'voorstellen' : 'beoordelen';
  const openReview = (review ?? []).map((r) => ({ ...r, clicks: Number(r.clicks || 0), cost: Number(r.cost || 0) }));
  const base = `/team/accounts/${a.id}/zoektermen`;
  const SOURCE: Record<string, string> = { auto: 'Automatisch', app: 'Via de app', manual: 'Handmatig' };
  const LIST: Record<string, string> = { ngram: 'Niet converterend (N-gram)', irrelevant: 'Irrelevant', brand_negatives: 'Merk uitsluitingen' };
  let excludedRows: { id: string; word: string; list: string; source: string; at: string; cost: number | null; removed: boolean; canRevert: boolean }[] = [];
  if (view === 'uitgesloten') {
    const { data: ex } = await sb.from('changelog').select('id,applied_at,source,action_type,details,reverted_at')
      .eq('account_id', a.id).in('action_type', ['ngram', 'irrelevant', 'brand_negatives']).order('applied_at', { ascending: false }).limit(200);
    for (const r of ex ?? []) {
      const d: any = r.details ?? {};
      for (const w of (d.added ?? []) as string[]) {
        excludedRows.push({
          id: r.id, word: w, list: d.list ?? LIST[r.action_type as string] ?? '', source: SOURCE[r.source as string] ?? 'Handmatig', at: r.applied_at as string,
          cost: d.costs?.[w] != null ? Number(d.costs[w]) : null,
          removed: !!r.reverted_at || ((d.removed ?? []) as string[]).includes(w), canRevert: !r.reverted_at && !!d.criteria?.[w]
        });
      }
    }
  }
  const activeEx = excludedRows.filter((r) => !r.removed);
  const savedCost = activeEx.reduce((t, r) => t + (r.cost ?? 0), 0);
  const grams = (card?.change?.ngrams ?? []) as any[];
  const total = grams.reduce((t, g) => t + Number(g.cost || 0), 0);
  const threshold = card?.why_team ? String(card.why_team).match(/Drempel:[^.]*\./)?.[0] ?? null : null;
  const excluded = (decisions ?? []).filter((d) => d.decision === 'exclude');
  const kept = (decisions ?? []).filter((d) => d.decision === 'keep');

  return (
    <>
      <div>
        <h1 className="page-title">Zoektermen</h1>
        {view === 'voorstellen' ? (
          <p style={{ margin: '6px 0 0', color: 'var(--muted)', maxWidth: 780 }}>
          {grams.length
            ? <>De Optimizer vond <strong style={{ color: 'var(--navy)' }}>{grams.length} woordcombinaties</strong> die de afgelopen 30 dagen samen <strong style={{ color: 'var(--navy)' }}>{eur(total)}</strong> kostten zonder één conversie. Klap een woord open om de echte zoektermen te zien. Vink uit wat je wilt houden.</>
            : a.last_synced_at ? 'Geen woordcombinaties boven de drempel. Je kunt hieronder wel zelf woorden uitsluiten.' : 'Draai eerst een analyse.'}
        </p>
        ) : <p className="page-sub">{view === 'beoordelen' ? `${openReview.length ? `${openReview.length} zoektermen passen niet bij het aanbod.` : 'Geen nieuwe zoektermen die niet passen.'} Woordcombinaties die geld kosten zonder conversie staan bij Woordcombinaties.` : 'Alles wat via de Optimizer is uitgesloten, met de kosten ervan in de 30 dagen ervoor.'}</p>}
      </div>

      <nav className="seg" aria-label="Weergave">
        <Link href={base} className={view === 'beoordelen' ? 'on' : ''}>Te beoordelen{openReview.length ? ` (${openReview.length})` : ''}</Link>
        <Link href={`${base}?v=combinaties`} className={view === 'voorstellen' ? 'on' : ''}>Woordcombinaties{grams.length ? ` (${grams.length})` : ''}</Link>
        <Link href={`${base}?v=uitgesloten`} className={view === 'uitgesloten' ? 'on' : ''}>Uitgesloten</Link>
      </nav>

      {view === 'beoordelen' ? (
        <>
          <p className="small" style={{ margin: 0, maxWidth: 780 }}>Elke nacht bekijkt de Optimizer de nieuwe zoektermen zonder conversie: eerst met de woordenlijst van Brandness, daarna tegen het bedrijfsprofiel en de eigen zoekwoorden. Wat niet past bij het aanbod staat hier, met het woord dat je kunt uitsluiten. Raakt dat woord een eigen zoekwoord, dan wordt alleen de zoekterm zelf exact uitgesloten.</p>
          <TermReview accountId={a.id} rows={openReview as any} />
        </>
      ) : view === 'uitgesloten' ? (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row between">
            <h3 style={{ fontSize: 18 }}>Uitgesloten door de Optimizer</h3>
            <span className="small">{activeEx.length} woorden actief{savedCost > 0 ? ` · kostten samen € ${Math.round(savedCost)} in 30 dagen voor uitsluiting` : ''}</span>
          </div>
          {excludedRows.length === 0 && <p className="small" style={{ margin: 0 }}>Nog niets uitgesloten via de Optimizer.</p>}
          {excludedRows.length > 0 && (
            <div className="scroll">
              <table className="t">
                <thead><tr><th scope="col">Woord</th><th scope="col">Lijst</th><th scope="col">Hoe</th><th scope="col">Datum</th><th scope="col">Kosten 30 dagen ervoor</th><th scope="col"></th></tr></thead>
                <tbody>
                  {excludedRows.map((r, i) => (
                    <tr key={r.id + r.word + i} style={{ opacity: r.removed ? 0.5 : 1 }}>
                      <th scope="row" style={{ fontWeight: 700, textDecoration: r.removed ? 'line-through' : undefined }}>"{r.word}"</th>
                      <td className="small">{r.list}</td><td className="small">{r.source}</td>
                      <td className="small">{new Date(r.at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}</td>
                      <td>{r.cost != null ? `€ ${Math.round(r.cost)}` : '–'}</td>
                      <td>{r.removed ? <span className="small">Teruggedraaid</span> : r.canRevert ? <RevertWord changelogId={r.id} word={r.word} accountId={a.id} /> : <span className="small">via logboek</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (<>
      <SignalList accountId={a.id} signals={((a.early_signals as any[]) ?? [])} />

      <NgramReview accountId={a.id} cardId={card?.id ?? null} grams={grams} threshold={threshold} />
      </>)}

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
