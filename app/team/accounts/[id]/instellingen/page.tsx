import { supabaseServer } from '@/lib/supabase/server';
import { ACTION_INFO, autoOn, OPT_IN } from '@/lib/methodiek';
import { MAX_AUTO_PER_NIGHT } from '@/lib/automation';
import { saveGoals, saveAutomation } from '../../../actions';
import { Flash } from '../shared';
import { ProfileEditor } from '../write-ui';
import { DeleteAccount } from '../danger';
import { requireTeam } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function Instellingen({ params, searchParams }: { params: { id: string }; searchParams: { m?: string; e?: string } }) {
  const me = await requireTeam();
  const sb = supabaseServer();
  const [{ data: a }, { data: prefs }, { data: profile }] = await Promise.all([
    sb.from('accounts').select('*').eq('id', params.id).single(),
    sb.from('account_automation').select('action_key,enabled').eq('account_id', params.id),
    sb.from('account_profile').select('*').eq('account_id', params.id).maybeSingle()
  ]);
  if (!a) return null;
  const marge = a.marge != null ? Number(a.marge) : null;
  const autoKeys: [string, { label: string }][] = [
    ...Object.entries(ACTION_INFO).filter(([k, v]) => v.tier === 'auto' && !OPT_IN.includes(k)),
  ];
  const optIn: [string, string, string][] = [
    ['pacing', 'Budget pacing richting maandbudget', 'Dagbudgetten bijsturen zodat het maandbudget precies op gaat. Binnen 10% wordt niets aangepast, maximaal 15% per keer, campagnes in de leerfase of met een wijziging in de laatste 14 dagen blijven buiten schot. Vereist een maandbudget bij de doelstelling.'],
    ...(a.model === 'ecommerce' ? [['profit_budget', 'Budget naar winstgevende campagnes', 'Elke nacht hooguit één verschuiving van een campagne onder break-even naar een campagne die winst maakt en door budget wordt beperkt. Maximaal 25% van het donorbudget, de ontvanger hooguit x1,3, niet tijdens de leerfase of binnen 14 dagen na een eerdere wijziging. Vereist een ingevulde marge.'] as [string, string, string]] : []),
    ['term_exclude', 'Irrelevante zoektermen zelf uitsluiten', 'Na de dagelijkse beoordeling worden zoektermen die met hoge zekerheid niet bij het aanbod passen meteen uitgesloten in de lijst Irrelevant, maximaal 30 per keer. Twijfelgevallen blijven bij Te beoordelen staan. Alles staat in het logboek en is per woord terug te draaien bij Zoektermen, Uitgesloten.'],
    ['targets', 'Doel ROAS en doel CPA automatisch bijstellen', 'Alleen bij campagnes met 30 of meer conversies in 30 dagen, buiten de leerfase, in stappen van 10% en hooguit eens per 14 dagen. Raad ik alleen aan voor accounts met stabiel volume.']
  ];

  return (
    <>
      <Flash sp={searchParams} />
      <div className="page-head"><div><h1 className="page-title">Instellingen</h1><p className="page-sub">Bedrijfsprofiel, doelstelling en wat het systeem zelf mag doorvoeren.</p></div></div>
      <ProfileEditor accountId={a.id} initial={profile} />
      <section className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <form action={saveGoals} className="card" style={{ flex: '1 1 360px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2 style={{ fontSize: 18 }}>Doelstelling klant</h2>
            <input type="hidden" name="id" value={a.id} />
            <div className="field"><label htmlFor="naam">Naam</label><input id="naam" name="naam" defaultValue={a.naam} /></div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              <div className="field"><label htmlFor="model">Type</label><select id="model" name="model" defaultValue={a.model}><option value="ecommerce">E-commerce</option><option value="leadgen">Leadgen</option></select></div>
              <div className="field"><label htmlFor="bron">Bron</label><select id="bron" name="bron" defaultValue={a.bron}><option value="intern">Intern</option><option value="extern">Extern</option></select></div>
              <div className="field"><label htmlFor="marge">Marge (%)</label><input id="marge" name="marge" inputMode="decimal" defaultValue={marge != null ? String(Math.round(marge * 1000) / 10) : ''} /></div>
              <div className="field"><label htmlFor="budget_maand">Budget / maand (€)</label><input id="budget_maand" name="budget_maand" inputMode="decimal" defaultValue={a.budget_maand ?? ''} /></div>
              <div className="field"><label htmlFor="target_roas">Target ROAS (%)</label><input id="target_roas" name="target_roas" inputMode="decimal" defaultValue={a.target_roas != null ? String(Math.round(Number(a.target_roas) * 100)) : ''} /></div>
              <div className="field"><label htmlFor="target_cpa">Target CPA (€)</label><input id="target_cpa" name="target_cpa" inputMode="decimal" defaultValue={a.target_cpa ?? ''} /></div>
            </div>
            {a.model === 'ecommerce' && (
              <label className="row" style={{ gap: 8, fontSize: 14 }}>
                <input type="checkbox" name="value_incl_vat" defaultChecked={!!a.value_incl_vat} style={{ width: 18, height: 18 }} />
                Conversiewaarde in Google Ads is inclusief btw
              </label>
            )}
            {a.model === 'ecommerce' && <p className="small" style={{ margin: 0 }}>De marge is de brutomarge op de omzet exclusief btw. Daarmee rekent de Optimizer de break-even ROAS uit{marge ? `: nu ${Math.round(((a.value_incl_vat ? 1.21 : 1) / marge) * 100)}%` : ''}. Staat de waarde inclusief btw in Google Ads, vink dat dan aan, anders lijkt elke campagne winstgevender dan hij is.</p>}
            <div className="field"><label htmlFor="brand_terms">Merktermen (komma gescheiden)</label><input id="brand_terms" name="brand_terms" placeholder="merknaam, merknaam.nl, oude naam" defaultValue={a.brand_terms ?? ''} /></div>
            <button className="btn navy" type="submit" style={{ alignSelf: 'flex-start' }}>Opslaan</button>
          </form>

        <form action={saveAutomation} className="card" style={{ flex: '1 1 360px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input type="hidden" name="account_id" value={a.id} />
          <h2 style={{ fontSize: 18 }}>Automatisch doorvoeren</h2>
          <label className="row" style={{ gap: 8, fontWeight: 700 }}>
            <input type="checkbox" name="automation_enabled" defaultChecked={a.automation_enabled} style={{ width: 20, height: 20 }} /> Aan voor dit account
          </label>
          <p className="small" style={{ margin: 0 }}>Welke acties de Optimizer zelf mag doen. Bij opslaan wordt direct doorgevoerd wat al klaarstaat. Budget pacing en doelen alleen 's nachts. Maximaal {MAX_AUTO_PER_NIGHT} per dag, elke wijziging is terug te draaien.</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {autoKeys.map(([k, v]) => (
              <label key={k} className="row" style={{ gap: 10, fontSize: 14, border: '1px solid var(--line)', borderRadius: 10, padding: '10px 12px' }}>
                <input type="checkbox" name={`a_${k}`} defaultChecked={autoOn(k, prefs)} style={{ width: 18, height: 18 }} /> {v.label}
              </label>
            ))}
            <div className="stat-label" style={{ marginTop: 8 }}>Alleen als je ze zelf aanzet</div>
            {optIn.map(([k, label, uitleg]) => (
              <label key={k} className="row" style={{ gap: 10, fontSize: 14, border: '1px solid var(--orange)', borderRadius: 10, padding: '10px 12px', alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <input type="checkbox" name={`a_${k}`} defaultChecked={autoOn(k, prefs)} style={{ width: 18, height: 18, marginTop: 2 }} />
                <span><strong>{label}</strong><span className="small" style={{ display: 'block', marginTop: 2 }}>{uitleg}</span></span>
              </label>
            ))}
          </div>
          <button className="btn navy" type="submit" style={{ alignSelf: 'flex-start' }}>Opslaan</button>
        </form>
      </section>
      <DeleteAccount accountId={a.id} naam={a.naam} isAdmin={me.role === 'admin'} />
    </>
  );
}
