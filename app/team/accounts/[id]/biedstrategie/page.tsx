import { breakEvenRoas } from '@/lib/profit';
import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { eur, num, pct } from '@/lib/format';
import { autoOn } from '@/lib/methodiek';

export const dynamic = 'force-dynamic';

// PPC OS: werkelijk binnen 20% van het target is gezond, 30 conversies nodig voor tROAS, stappen van 5 tot 10%, niet tijdens de leerfase
const MARGIN = 0.2, MIN_CONV = 30;

export default async function Biedstrategie({ params }: { params: { id: string } }) {
  const sb = supabaseServer();
  const [{ data: a }, { data: camps }, { data: cards }, { data: prefs }, { data: log }] = await Promise.all([
    sb.from('accounts').select('id,model,marge,value_incl_vat,target_cpa,target_roas').eq('id', params.id).single(),
    sb.from('campaign_stats').select('*').eq('account_id', params.id).eq('status', 'ENABLED').order('cost30', { ascending: false }),
    sb.from('action_cards').select('id,campaign_id,title,change').eq('account_id', params.id).eq('status', 'open').eq('detector', 'target_gap'),
    sb.from('account_automation').select('action_key,enabled').eq('account_id', params.id),
    sb.from('changelog').select('applied_at,description,details,baseline,action_type,source').eq('account_id', params.id).in('action_type', ['troas', 'tcpa']).is('reverted_at', null).order('applied_at', { ascending: false }).limit(30)
  ]);
  if (!a) return null;
  const ecom = a.model === 'ecommerce';
  const be = breakEvenRoas(a);
  const auto = autoOn('targets', prefs);
  const cardBy = new Map((cards ?? []).map((c) => [String(c.campaign_id), c]));
  const lastChange = (id: string) => (log ?? []).find((l: any) => [...(l.details?.ids ?? []), l.baseline?.campaign_id].map(String).includes(id));
  const base = `/team/accounts/${a.id}`;

  const rows = (camps ?? []).map((c) => {
    const tRoas = c.target_roas ? Number(c.target_roas) : null;
    const tCpa = c.target_cpa ? Number(c.target_cpa) : null;
    const roas14 = Number(c.cost14) ? Number(c.value14) / Number(c.cost14) : null;
    const cpa14 = Number(c.conv14) ? Number(c.cost14) / Number(c.conv14) : null;
    const learning = String(c.bidding_status ?? '').includes('LEARNING');
    const card = cardBy.get(String(c.campaign_id));
    const change = lastChange(String(c.campaign_id));
    let status = '', tone = '';
    let dev: number | null = null;
    if (tRoas && roas14 != null) dev = roas14 / tRoas - 1;
    else if (tCpa && cpa14 != null) dev = tCpa / cpa14 - 1;
    if (learning) { status = 'Leerfase, niet aanpassen'; tone = 'wacht'; }
    else if (!tRoas && !tCpa) { status = 'Geen target ingesteld'; tone = ''; }
    else if (Number(c.conv30) < MIN_CONV) { status = `Te weinig data (${Math.round(Number(c.conv30))} conv, minimaal ${MIN_CONV})`; tone = ''; }
    else if (card) { status = 'Bijstellen voorgesteld'; tone = 'err'; }
    else if (dev != null && Math.abs(dev) <= MARGIN) { status = 'Binnen marge'; tone = 'klaar'; }
    else { status = dev != null && dev > 0 ? 'Beter dan target' : 'Onder target, wordt gevolgd'; tone = 'wacht'; }
    return { c, tRoas, tCpa, roas14, cpa14, learning, card, change, status, tone, dev };
  });

  return (
    <>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h1 className="page-title">Biedstrategie</h1>
          <p style={{ margin: '6px 0 0', color: 'var(--muted)', maxWidth: 760 }}>
            Elke analyse vergelijkt per campagne het resultaat van de laatste 14 dagen met het target{ecom && be ? ` en met je break even ROAS van ${num(be)}` : ''}. Binnen 20% is gezond. Daarbuiten stelt de Optimizer een stap van 10% voor, nooit tijdens de leerfase en niet binnen 14 dagen na een vorige wijziging.
          </p>
        </div>
        <Link href={`${base}/instellingen`} className={`pill ${auto ? 'ok' : ''}`} style={{ textDecoration: 'none', padding: '8px 14px' }}>
          {auto ? 'Automatisch bijstellen staat aan' : 'Bijstellen na jouw akkoord'}
        </Link>
      </div>

      <div className="scroll">
        <table className="t">
          <thead><tr>
            <th scope="col" style={{ width: '24%' }}>Campagne</th><th scope="col">Strategie</th><th scope="col">Target</th>
            <th scope="col">Resultaat 14 dagen</th><th scope="col">Conv. 30 dagen</th><th scope="col" style={{ width: '24%' }}>Status</th>
          </tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="small">Geen actieve campagnes. Klik op Nu analyseren.</td></tr>}
            {rows.map(({ c, tRoas, tCpa, roas14, cpa14, card, change, status, tone, dev }) => (
              <tr key={c.campaign_id}>
                <th scope="row" style={{ fontWeight: 400 }}><strong>{c.name}</strong><div className="small">{String(c.channel).toLowerCase()}</div></th>
                <td className="small">{String(c.bidding).toLowerCase().replace(/_/g, ' ')}</td>
                <td>{tRoas ? `tROAS ${pct(tRoas)}` : tCpa ? `tCPA ${eur(tCpa)}` : '–'}</td>
                <td>
                  {tCpa && !tRoas ? (cpa14 != null ? `CPA ${eur(cpa14)}` : '–') : (roas14 != null ? `ROAS ${pct(roas14)}` : '–')}
                  {dev != null && <div className={`small ${Math.abs(dev) <= MARGIN ? 's-green' : dev > 0 ? 's-green' : 's-red'}`}>{dev >= 0 ? '+' : ''}{Math.round(dev * 100)}% t.o.v. target</div>}
                  {ecom && be && roas14 != null && roas14 < be && <div className="small s-red">onder break even</div>}
                </td>
                <td>{num(Number(c.conv30), 0)}</td>
                <td>
                  <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}><span className={`q-dot ${tone}`} aria-hidden="true" />{status}</span>
                  {card && <div className="small" style={{ marginTop: 4 }}><Link href={`${base}/${auto ? 'automatiseringen' : 'todos'}`}>{card.title}</Link></div>}
                  {change && <div className="small" style={{ marginTop: 4 }}>Laatst aangepast {new Date(change.applied_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}{change.source === 'auto' ? ', automatisch' : ''}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
