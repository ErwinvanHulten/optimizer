'use client';

import { useState } from 'react';
import { startCheckout } from './billing-actions';

export type PricePlan = {
  id: string; naam: string; ondertitel: string | null; budget_limit: number | null;
  price_month: number | null; price_year_month: number | null; features: string[]; highlight: boolean; op_maat: boolean;
};

const eur = (n: number) => `€ ${n.toLocaleString('nl-NL', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export function Pricing({ plans, contact }: { plans: PricePlan[]; contact: string }) {
  const hasYear = plans.some((p) => p.price_year_month);
  const [year, setYear] = useState(false);
  const best = plans.reduce((m, p) => (p.price_month && p.price_year_month ? Math.max(m, Math.round((1 - p.price_year_month / p.price_month) * 100)) : m), 0);
  return (
    <div className="prc">
      {hasYear && (
        <div className="prc-toggle" role="group" aria-label="Looptijd">
          <button type="button" className={!year ? 'on' : ''} onClick={() => setYear(false)} aria-pressed={!year}>Maandelijks</button>
          <button type="button" className={year ? 'on' : ''} onClick={() => setYear(true)} aria-pressed={year}>Jaarlijks{best > 0 && <span className="prc-save">-{best}%</span>}</button>
        </div>
      )}
      <p className="prc-note">{year ? 'Per maand, jaarlijks gefactureerd. Prijzen excl. btw.' : 'Per maand, maandelijks opzegbaar. Prijzen excl. btw.'}</p>
      <div className="prc-grid" style={{ gridTemplateColumns: `repeat(${Math.min(plans.length, 4)}, minmax(0, 1fr))` }}>
        {plans.map((p) => {
          const price = year ? p.price_year_month : p.price_month;
          const available = !p.op_maat && !!price;
          return (
            <div key={p.id} className={`prc-card ${p.highlight ? 'hl' : ''}`}>
              <div className="prc-name">{p.naam}</div>
              <div className="prc-tag" aria-hidden={!p.highlight} style={p.highlight ? undefined : { visibility: 'hidden' }}>Meest gekozen</div>
              {p.ondertitel && <div className="prc-sub">{p.ondertitel}</div>}
              <div className="prc-price">
                {p.op_maat ? <span className="prc-amount">Op maat</span> : price ? <>
                  {year && p.price_month && p.price_month > price && <span className="prc-old">{eur(p.price_month)}</span>}
                  <span className="prc-amount">{eur(price)}</span><span className="prc-per">/ maand</span>
                </> : <span className="prc-per">Niet beschikbaar {year ? 'per jaar' : 'per maand'}</span>}
              </div>
              <div className="prc-budget">{p.budget_limit ? <>Advertentiebudget tot <strong>{eur(p.budget_limit)}</strong> per maand</> : <><strong>Onbeperkt</strong> advertentiebudget</>}</div>
              {p.op_maat
                ? <a className="btn prc-btn" href={`mailto:${contact}?subject=${encodeURIComponent('Optimizer op maat')}`}>Vraag een prijs op maat</a>
                : (
                  <form action={startCheckout}>
                    <input type="hidden" name="plan" value={p.id} />
                    <input type="hidden" name="interval" value={year ? 'year' : 'month'} />
                    <button className={`btn prc-btn ${p.highlight ? 'navy' : ''}`} type="submit" disabled={!available}>Start met {p.naam}</button>
                  </form>
                )}
              {p.features.length > 0 && (
                <ul className="prc-feat">{p.features.map((f, i) => <li key={i}>{f}</li>)}</ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
