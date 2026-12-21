import { supabaseServer } from '@/lib/supabase/server';
import { orderCards } from '@/lib/methodiek';
import { CHECKLIST, currentPeriod } from '@/lib/checklist';
import { toggleChecklist } from '../../../actions';
import { ActionCard, bucketOf, Flash } from '../shared';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export default async function Todos({ params, searchParams }: { params: { id: string }; searchParams: { m?: string; e?: string } }) {
  const sb = supabaseServer();
  const period = currentPeriod();
  const [{ data: a }, { data: open }, { data: checks }] = await Promise.all([
    sb.from('accounts').select('id,last_synced_at').eq('id', params.id).single(),
    sb.from('action_cards').select('*').eq('account_id', params.id).eq('status', 'open'),
    sb.from('checklist_checks').select('item_key').eq('account_id', params.id).eq('period', period)
  ]);
  if (!a) return null;
  const list = orderCards((open ?? []).filter((c) => bucketOf(c) === 'todos'));
  const done = new Set((checks ?? []).map((c) => c.item_key));

  return (
    <>
      <Flash sp={searchParams} />
      <div className="row between">
        <div>
          <h2 style={{ fontSize: 24 }}>To-do's</h2>
          <p style={{ margin: '6px 0 0', color: 'var(--muted)' }}>Wat jouw akkoord of een handmatige actie nodig heeft. Belangrijkste bovenaan.</p>
        </div>
        <span className="small">{list.length} open</span>
      </div>
      <section id="kaarten" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {list.length === 0 && <div className="card done-card"><div className="big-check" aria-hidden="true">✓</div><strong>Niets dat op je wacht</strong><span className="small">{a.last_synced_at ? 'Alles is afgehandeld volgens de huidige regels.' : 'Draai eerst een analyse.'}</span></div>}
        {list.map((c) => <ActionCard key={c.id} c={c} accountId={a.id} />)}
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
    </>
  );
}
