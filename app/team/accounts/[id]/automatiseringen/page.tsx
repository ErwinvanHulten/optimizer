import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { actionKeyFor, ACTION_INFO, orderCards, autoOn, type ActionKey } from '@/lib/methodiek';
import { MAX_AUTO_PER_NIGHT, NIGHT_ONLY } from '@/lib/automation';
import { AutomationSwitch, QueueButtons, RevertButton } from '../ui';
import { dateNl } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const SOURCE: Record<string, string> = { auto: 'Automatisch', app: 'Via de app', manual: 'Handmatig' };

export default async function Automatiseringen({ params }: { params: { id: string } }) {
  const sb = supabaseServer();
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const [{ data: a }, { data: open }, { data: prefs }, { data: done }] = await Promise.all([
    sb.from('accounts').select('id,automation_enabled,last_synced_at').eq('id', params.id).single(),
    sb.from('action_cards').select('*').eq('account_id', params.id).eq('status', 'open'),
    sb.from('account_automation').select('action_key,enabled').eq('account_id', params.id),
    sb.from('changelog').select('*').eq('account_id', params.id).gte('applied_at', since).in('source', ['auto', 'app']).order('applied_at', { ascending: false }).limit(30)
  ]);
  if (!a) return null;
  const targetsOn = autoOn('targets', prefs);
  const budgetOn = autoOn('profit_budget', prefs);
  const autoCards = orderCards((open ?? []).filter((c) => { const k = actionKeyFor(c); return k && (ACTION_INFO[k].tier === 'auto' || (targetsOn && (k === 'troas' || k === 'tcpa') && !c.change?.set_new) || (budgetOn && k === 'budget_shift' && c.detector === 'budget_reallocation')); }));
  const on = (c: any) => { const k = actionKeyFor(c)!; return k === 'troas' || k === 'tcpa' ? targetsOn : k === 'budget_shift' ? budgetOn : autoOn(k, prefs); };
  const queued = autoCards.filter(on);
  const off = autoCards.filter((c) => !on(c));
  const base = `/team/accounts/${a.id}`;

  const Row = ({ c, state }: { c: any; state: 'gepland' | 'wacht' | 'uit' }) => {
    const k = actionKeyFor(c) as ActionKey;
    const failed = (c.warnings ?? []).find((w: string) => w.startsWith('Automatisch doorvoeren mislukt'));
    return (
      <li className="q-row">
        <span className={`q-dot ${failed ? 'err' : state}`} aria-hidden="true" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700 }}>{ACTION_INFO[k].label}</div>
          <div className="small">{c.title}{k === 'ngram' && <> · <Link href={`${base}/zoektermen`}>bekijk de woorden</Link></>}</div>
          {failed && <div className="small s-red">{failed}</div>}
        </div>
        <span className={`pill ${state === 'gepland' ? 'ok' : ''}`}>{state === 'gepland' ? (NIGHT_ONLY.includes(k) ? 'Bij de nachtanalyse' : 'Bij de volgende analyse') : state === 'wacht' ? 'Wacht op jou' : 'Uitgeschakeld'}</span>
        <QueueButtons cardId={c.id} accountId={a.id} />
      </li>
    );
  };

  return (
    <>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h1 className="page-title">Automatiseringen</h1>
          <p style={{ margin: '6px 0 0', color: 'var(--muted)', maxWidth: 720 }}>
            Wat de Optimizer zelf doet. Instellingen, uitsluitingslijsten en verspillende woordcombinaties voert hij direct door: na elke analyse en zodra je een actie aanzet. Budget pacing en doelen alleen in de nachtanalyse, met volledige data van gisteren. Maximaal {MAX_AUTO_PER_NIGHT} automatische wijzigingen per dag.
          </p>
        </div>
        <AutomationSwitch accountId={a.id} on={!!a.automation_enabled} />
      </div>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="row between"><h3 style={{ fontSize: 18 }}>Wachtrij</h3><span className="small">{queued.length} {queued.length === 1 ? 'actie' : 'acties'}</span></div>
        {!a.automation_enabled && queued.length > 0 && <p className="small" style={{ margin: 0 }}>Automatisch doorvoeren staat uit. Zet hem aan, of voer acties nu zelf door.</p>}
        {queued.length === 0 && <p className="small" style={{ margin: '6px 0' }}>{a.last_synced_at ? 'Niets in de wachtrij. Na de volgende analyse verschijnt hier wat er klaarstaat.' : 'Draai eerst een analyse.'}</p>}
        <ul className="q-list">{queued.map((c) => <Row key={c.id} c={c} state={a.automation_enabled ? 'gepland' : 'wacht'} />)}</ul>
      </section>

      {off.length > 0 && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="row between"><h3 style={{ fontSize: 18 }}>Uitgeschakeld voor dit account</h3><Link href={`${base}/instellingen`} className="small">Aanpassen bij Instellingen</Link></div>
          <ul className="q-list">{off.map((c) => <Row key={c.id} c={c} state="uit" />)}</ul>
        </section>
      )}

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="row between"><h3 style={{ fontSize: 18 }}>Afgerond, laatste 14 dagen</h3><Link href={`${base}/logboek`} className="small">Volledig logboek</Link></div>
        {(done ?? []).length === 0 && <p className="small" style={{ margin: '6px 0' }}>Nog niets doorgevoerd.</p>}
        <ul className="q-list">
          {(done ?? []).map((l) => (
            <li key={l.id} className="q-row">
              <span className={`q-dot ${l.reverted_at ? 'uit' : 'klaar'}`} aria-hidden="true" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, textDecoration: l.reverted_at ? 'line-through' : undefined }}>{l.description}</div>
                <div className="small">{SOURCE[l.source] ?? ''} · {dateNl(l.applied_at)}{l.verdict ? ` · ${l.verdict}` : ''}</div>
              </div>
              {l.undo && !l.reverted_at ? <RevertButton changelogId={l.id} accountId={a.id} /> : l.reverted_at ? <span className="small">Teruggedraaid</span> : null}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
