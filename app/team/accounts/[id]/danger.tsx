'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteAccountInline } from '../../actions';

export function DeleteAccount({ accountId, naam, isAdmin }: { accountId: string; naam: string; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const match = typed.trim().toLowerCase() === naam.trim().toLowerCase();
  const go = () => { setErr(null); start(async () => {
    const r = await deleteAccountInline(accountId, typed);
    if (r.ok) { router.push('/team'); router.refresh(); } else setErr(r.message);
  }); };
  return (
    <section className="card danger">
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div style={{ maxWidth: 640 }}>
          <h2 style={{ fontSize: 18 }}>Klant verwijderen</h2>
          <p className="small" style={{ margin: '4px 0 0' }}>Verwijdert {naam} met alle analyses, taken, het logboek en het bedrijfsprofiel uit de Optimizer. Het Google Ads account zelf en de koppeling in je MCC blijven bestaan. Dit is niet terug te draaien.</p>
        </div>
        {!open && <button className="btn danger-btn sm" onClick={() => setOpen(true)} disabled={!isAdmin} title={isAdmin ? undefined : 'Alleen een beheerder kan klanten verwijderen'}>Klant verwijderen</button>}
      </div>
      {!isAdmin && <p className="small" style={{ margin: 0 }}>Alleen een beheerder kan klanten verwijderen.</p>}
      {open && (
        <div className="danger-confirm">
          <label htmlFor="del-naam" className="small">Typ <strong style={{ color: 'var(--navy)' }}>{naam}</strong> om te bevestigen</label>
          <div className="row" style={{ gap: 8 }}>
            <input id="del-naam" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
            <button className="btn danger-btn sm" onClick={go} disabled={!match || pending}>{pending ? <><span className="spinner light" aria-hidden="true" /> Verwijderen…</> : 'Definitief verwijderen'}</button>
            <button className="btn ghost sm" onClick={() => { setOpen(false); setTyped(''); setErr(null); }} disabled={pending}>Annuleren</button>
          </div>
          {err && <div className="alert err" role="status" style={{ fontSize: 13 }}>{err}</div>}
        </div>
      )}
    </section>
  );
}
