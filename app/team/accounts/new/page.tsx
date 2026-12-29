import { requireStaff } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { listMccAccounts, errorText } from '@/lib/gads';
import { fmtCid } from '@/lib/format';
import { TeamHeader } from '../../../components';
import { addAccount } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function NewAccount({ searchParams }: { searchParams: { e?: string } }) {
  await requireStaff();
  const sb = supabaseServer();
  const { data: existing } = await sb.from('accounts').select('customer_id');
  const taken = new Set((existing ?? []).map((a) => a.customer_id));
  let mcc: { id: string; naam: string }[] = [];
  let mccError: string | null = null;
  try { mcc = (await listMccAccounts()).filter((a) => !taken.has(a.id)); } catch (e) { mccError = errorText(e); }

  return (
    <>
      <TeamHeader active="nieuw" />
      <main className="wrap" style={{ maxWidth: 820 }}>
        <div>
          <p className="eyebrow">Account toevoegen</p>
          <h1 className="h1">Nieuw account in de motor</h1>
        </div>
        {searchParams.e && <div className="alert err">{searchParams.e}</div>}

        <form action={addAccount} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: 28 }}>
          <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <legend style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Wat voor klant is het?</legend>
            <label className="row" style={{ gap: 10, fontSize: 15 }}><input type="radio" name="bron" value="intern" defaultChecked /> <span><strong>Intern:</strong> staat al onder ons MCC</span></label>
            <label className="row" style={{ gap: 10, fontSize: 15 }}><input type="radio" name="bron" value="extern" /> <span><strong>Extern:</strong> nieuwe klant, we sturen een uitnodiging die de klant in Google Ads accepteert</span></label>
          </fieldset>

          <div className="field">
            <label htmlFor="customer_id">Google Ads klant ID</label>
            <input id="customer_id" name="customer_id" list="mcc" placeholder="123-456-7890 of zoek op naam" required autoComplete="off" />
            <datalist id="mcc">
              {mcc.map((a) => <option key={a.id} value={fmtCid(a.id)}>{a.naam}</option>)}
            </datalist>
            <span className="small">{mccError ? <>MCC lijst kon niet laden: {mccError} <a href="/team/instellingen" style={{ fontWeight: 700 }}>Naar Instellingen</a></> : `${mcc.length} actieve MCC accounts nog niet toegevoegd. Begin te typen om te zoeken.`}</span>
          </div>
          <div className="field">
            <label htmlFor="naam">Naam (optioneel, anders de naam uit Google Ads)</label>
            <input id="naam" name="naam" />
          </div>

          <div className="grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            <div className="field">
              <label htmlFor="model">Type</label>
              <select id="model" name="model" defaultValue="ecommerce"><option value="ecommerce">E-commerce</option><option value="leadgen">Leadgen</option></select>
            </div>
            <div className="field"><label htmlFor="budget_maand">Budget per maand (€)</label><input id="budget_maand" name="budget_maand" inputMode="decimal" /></div>
            <div className="field"><label htmlFor="marge">Brutomarge (%)</label><input id="marge" name="marge" inputMode="decimal" placeholder="38" /></div>
            <div className="field"><label htmlFor="target_roas">Target ROAS (%)</label><input id="target_roas" name="target_roas" inputMode="decimal" placeholder="400" /></div>
            <div className="field"><label htmlFor="target_cpa">Target CPA (€, leadgen)</label><input id="target_cpa" name="target_cpa" inputMode="decimal" /></div>
            <div className="field"><label htmlFor="brand_terms">Merktermen (komma gescheiden)</label><input id="brand_terms" name="brand_terms" placeholder="merknaam, merknaam.nl" /></div>
          </div>
          <div className="alert info">Zonder marge kan de motor geen break even ROAS en winst berekenen. Vul hem in voor e-commerce klanten.</div>
          <button className="btn navy" type="submit" style={{ alignSelf: 'flex-start' }}>Account toevoegen</button>
        </form>
      </main>
    </>
  );
}
