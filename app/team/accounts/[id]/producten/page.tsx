import Link from 'next/link';
import { headers } from 'next/headers';
import { supabaseServer } from '@/lib/supabase/server';
import { eur, num, dateNl } from '@/lib/format';
import { breakEvenRoas } from '@/lib/profit';
import { LABEL_INFO, PRODUCT_RULES, type ProductLabel } from '@/lib/products';
import { saveProductSettings } from '../../../actions';
import { Flash } from '../shared';
import { CopyField } from './copy';

export const dynamic = 'force-dynamic';

const ORDER: ProductLabel[] = ['zonder_verkoop', 'verlies', 'winnaar', 'neutraal'];

export default async function Producten({ params, searchParams }: { params: { id: string }; searchParams: { label?: string; m?: string; e?: string } }) {
  const sb = supabaseServer();
  const [{ data: a }, { data: rows }] = await Promise.all([
    sb.from('accounts').select('id,naam,model,marge,value_incl_vat,feed_token,feed_label,margin_label,feed_fetched_at,last_synced_at').eq('id', params.id).single(),
    sb.from('product_labels').select('*').eq('account_id', params.id).order('cost30', { ascending: false }).limit(5000)
  ]);
  if (!a) return null;
  const base = `/team/accounts/${a.id}`;
  if (a.model !== 'ecommerce') return (
    <div className="page-head"><div><h1 className="page-title">Producten</h1><p className="page-sub">Productlabels zijn er alleen voor e-commerce klanten.</p></div></div>
  );
  const h = headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
  const feedUrl = `${origin}/api/feed/${a.feed_token}`;
  const n = a.feed_label ?? 4;
  const list = rows ?? [];
  const by = (l: ProductLabel) => list.filter((r) => r.label === l);
  const filter = ORDER.includes(searchParams.label as ProductLabel) ? (searchParams.label as ProductLabel) : null;
  const shown = (filter ? by(filter) : list).slice(0, 300);
  const beAcc = breakEvenRoas(a);

  return (
    <>
      <Flash sp={searchParams} />
      <div className="page-head">
        <div>
          <h1 className="page-title">Producten</h1>
          <p className="page-sub">Elk product krijgt elke nacht een label op basis van 30 dagen data en zijn break-even. Via de feed hieronder komt dat label in Merchant Center, zodat je campagnes er automatisch op uitsluiten of splitsen.</p>
        </div>
      </div>

      {!a.marge && <div className="notice warn"><strong>Marge ontbreekt.</strong> Zonder marge worden producten niet ingedeeld. <Link href={`${base}/instellingen`} style={{ fontWeight: 700 }}>Vul de marge in</Link></div>}

      <section className="ready" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }} aria-label="Labels">
        {ORDER.map((l) => {
          const items = by(l);
          const cost = items.reduce((t, r) => t + Number(r.cost30 || 0), 0);
          return (
            <Link key={l} href={filter === l ? `${base}/producten` : `${base}/producten?label=${l}`} className={`ready-item ${filter === l ? 'sel' : ''}`}>
              <span className={`ready-n lab-${l}`}>{items.length}</span>
              <span><strong>{LABEL_INFO[l].naam}</strong><span className="small">{eur(cost)} in 30 dagen</span></span>
            </Link>
          );
        })}
      </section>

      <section className="two-col">
        <div className="col-main card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="row between">
            <h2 className="sec-title" style={{ margin: 0 }}>Feed voor Merchant Center</h2>
            {a.feed_fetched_at
              ? <span className="rend-mini winst">Opgehaald {dateNl(a.feed_fetched_at)}</span>
              : <span className="rend-mini rond">Nog niet opgehaald</span>}
          </div>
          <CopyField value={feedUrl} label="Adres van de productfeed" />
          <ol className="steps">
            <li>Merchant Center → <strong>Instellingen en tools</strong> → <strong>Gegevensbronnen</strong> → <strong>Aanvullende bron toevoegen</strong>.</li>
            <li>Kies <strong>Bestand op een URL</strong>, plak het adres hierboven en stel het ophalen in op <strong>dagelijks</strong>, na 07:00 (de labels worden 's nachts bijgewerkt).</li>
            <li>Koppel de bron aan je hoofdfeed. Merchant Center zet dan in <strong>custom label {n}</strong> de waarde winnaar, verlies, zonder_verkoop of neutraal.</li>
            <li>Shopping campagnes: verdeel de productgroep op custom label {n} en zet <strong>zonder_verkoop</strong> op uitgesloten. PMax: voeg aan de productfilter van elke assetgroep toe dat custom label {n} niet gelijk is aan <strong>zonder_verkoop</strong>.</li>
            <li>Optioneel: geef <strong>verlies</strong> een eigen campagne met een hoger doel ROAS, en <strong>winnaar</strong> een eigen campagne met meer budget.</li>
          </ol>
          <p className="small" style={{ margin: 0 }}>Gebruik je Channable? Voeg het adres dan toe als extra import en koppel op het product ID. Google Ads geeft product ID's in kleine letters door: hebben je ID's hoofdletters, controleer dan in Merchant Center of de labels goed aankomen.</p>
        </div>
        <aside className="col-side">
          <form action={saveProductSettings} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 className="sec-title" style={{ margin: 0 }}>Instellingen</h2>
            <input type="hidden" name="id" value={a.id} />
            <div className="field">
              <label htmlFor="feed_label">Label van de Optimizer in</label>
              <select id="feed_label" name="feed_label" defaultValue={String(n)}>{[0, 1, 2, 3, 4].map((i) => <option key={i} value={i}>custom label {i}</option>)}</select>
              <span className="small">Kies een custom label dat de klant nog niet gebruikt.</span>
            </div>
            <div className="field">
              <label htmlFor="margin_label">Marge per product uit</label>
              <select id="margin_label" name="margin_label" defaultValue={a.margin_label != null ? String(a.margin_label) : ''}>
                <option value="">Niet, gebruik de marge van de klant</option>
                {[0, 1, 2, 3, 4].map((i) => <option key={i} value={i}>custom label {i}</option>)}
              </select>
              <span className="small">Staat er in de feed per product een marge, bijvoorbeeld 35 of 35%, dan rekent de Optimizer per product met die marge.</span>
            </div>
            <button className="btn navy sm" type="submit" style={{ alignSelf: 'flex-start' }}>Opslaan</button>
          </form>
          <div className="card small" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <strong style={{ color: 'var(--navy)' }}>Zo wordt ingedeeld</strong>
            <span><strong>Zonder verkoop:</strong> {PRODUCT_RULES.zombieMinClicks}+ klikken en meer dan {PRODUCT_RULES.zombieAovMultiple}x de orderwaarde uitgegeven, geen verkoop.</span>
            <span><strong>Verlies:</strong> wel verkoop, meer dan {String(PRODUCT_RULES.lossMinCostAov).replace('.', ',')}x de orderwaarde uitgegeven en ROAS onder 80% van break-even.</span>
            <span><strong>Winnaar:</strong> {PRODUCT_RULES.winMinConv}+ verkopen en ROAS minstens 20% boven break-even.</span>
            <span>Uitgesloten producten blijven {PRODUCT_RULES.restDays} dagen uitgesloten en krijgen daarna een nieuwe kans.</span>
          </div>
        </aside>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row between">
          <h2 className="sec-title" style={{ margin: 0 }}>{filter ? LABEL_INFO[filter].naam : 'Alle producten'} <span className="small">{filter ? LABEL_INFO[filter].uitleg : 'gesorteerd op kosten'}</span></h2>
          {filter && <Link href={`${base}/producten`} className="small">Alle labels tonen</Link>}
        </div>
        <div className="scroll">
          <table className="t">
            <thead><tr>
              <th scope="col" style={{ width: '38%' }}>Product</th><th scope="col">Label</th><th scope="col">Sinds</th><th scope="col">Klikken</th><th scope="col">Kosten</th><th scope="col">Verkopen</th><th scope="col">ROAS</th><th scope="col">Break-even</th>
            </tr></thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={8} className="small">{a.last_synced_at ? 'Nog geen producten ingedeeld. Dat gebeurt bij de volgende analyse, als er Shopping of PMax campagnes actief zijn en de marge is ingevuld.' : 'Draai eerst een analyse.'}</td></tr>}
              {shown.map((r) => {
                const be = breakEvenRoas(a, r.margin != null ? Number(r.margin) : null) ?? beAcc;
                const ro = Number(r.cost30) > 0 ? Number(r.value30) / Number(r.cost30) : 0;
                return (
                  <tr key={r.item_id}>
                    <th scope="row" style={{ fontWeight: 400 }}><strong>{String(r.title || r.item_id).split(' | ')[0]}</strong><div className="small">ID {r.item_id}</div></th>
                    <td><span className={`lab lab-${r.label}`}>{LABEL_INFO[r.label as ProductLabel]?.naam ?? r.label}</span></td>
                    <td className="small">{dateNl(r.since)}</td>
                    <td>{num(Number(r.clicks30), 0)}</td>
                    <td>{eur(Number(r.cost30))}</td>
                    <td>{num(Number(r.conv30), 0)}</td>
                    <td className={be && Number(r.cost30) > 0 ? (ro < be ? 's-red' : ro >= be * 1.2 ? 's-green' : '') : ''}>{Number(r.cost30) > 0 ? num(ro) : '–'}</td>
                    <td className="small">{be ? num(be) : '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {(filter ? by(filter) : list).length > shown.length && <p className="small" style={{ margin: 0 }}>De eerste {shown.length} van {(filter ? by(filter) : list).length} producten, op kosten.</p>}
      </section>
    </>
  );
}
