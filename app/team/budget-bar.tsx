import Link from 'next/link';
import type { BudgetState } from '@/lib/billing';

const eur = (n: number) => `€ ${Math.round(n).toLocaleString('nl-NL')}`;

// Melding bovenin als de omgeving boven de budgetgrens van haar pakket zit
export function BudgetBar({ st, owner }: { st: BudgetState; owner: boolean }) {
  if (!st.over || st.limit == null) return null;
  return (
    <div className={`budget-bar ${st.blocked ? 'stop' : ''}`} role="status">
      {!st.blocked && <span className="bb-count" aria-hidden="true">{st.daysLeft}</span>}
      <span className="bb-text">
        {st.blocked
          ? <><strong>De automatiseringen staan stil.</strong> Je advertentiebudget van {eur(st.spend)} in 30 dagen is hoger dan de {eur(st.limit)} van je pakket. Analyses en taken lopen door. Upgrade om weer automatisch te optimaliseren.</>
          : <><strong>Nog {st.daysLeft} {st.daysLeft === 1 ? 'dag' : 'dagen'}, dan stoppen de automatiseringen.</strong> Je advertentiebudget van {eur(st.spend)} in 30 dagen is hoger dan de {eur(st.limit)} van je pakket.</>}
      </span>
      {owner && <Link className="btn navy sm" href="/team/abonnement">Upgraden</Link>}
    </div>
  );
}
