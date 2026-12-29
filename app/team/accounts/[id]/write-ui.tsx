'use client';
import { useState, useTransition } from 'react';
import {
  suggestProfileInline, saveProfileInline, generateRsaInline, revalidateRsaInline, placeRsaInline,
  generateExtensionsInline, placeExtensionsInline, planCampaignInline, writePlanRsaInline, placeCampaignInline, savePastedSiteInline, type WriteResult
} from './write-actions';
import { shownLen } from '@/lib/adtext';
import { ANGLES, HL_CATS, normCat, emptyAngles, type Angles, type AngleKey, type AngleItem, type Highlight, type HighlightCat } from '@/lib/angles';

type Item = { text: string; bron?: string; issues?: string[] };
const COUNTRIES: [string, string][] = [['NL', 'Nederland'], ['BE', 'België'], ['DE', 'Duitsland'], ['FR', 'Frankrijk'], ['GB', 'Verenigd Koninkrijk'], ['AT', 'Oostenrijk'], ['LU', 'Luxemburg']];
const LANGS: [string, string][] = [['nl', 'Nederlands'], ['de', 'Duits'], ['en', 'Engels'], ['fr', 'Frans']];

function Note({ r }: { r: WriteResult<any> | null }) {
  if (!r) return null;
  return <div className={`alert ${r.ok ? 'ok' : 'err'}`} role="status" style={{ fontSize: 13 }}>{r.message}</div>;
}
function Busy({ text }: { text: string }) { return <><span className="spinner" aria-hidden="true" /> {text}</>; }

function ItemRow({ item, max, onChange, onRemove, label }: { item: Item; max: number; onChange: (t: string) => void; onRemove?: () => void; label: string }) {
  const len = shownLen(item.text ?? '');
  const bad = (item.issues ?? []).length > 0;
  return (
    <div className={`w-item ${bad ? 'bad' : ''}`}>
      <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
        <input aria-label={label} value={item.text} onChange={(e) => onChange(e.target.value)} maxLength={max + 10} />
        <span className={`w-count ${len > max ? 's-red' : ''}`}>{len}/{max}</span>
        {onRemove && <button className="linkbtn" onClick={onRemove} aria-label={`${label} weghalen`}>×</button>}
      </div>
      {item.bron === 'team' ? <div className="w-bron">Door het team ingevuld</div> : item.bron && item.bron !== 'cta' && <div className="w-bron">Bron op de site: "{item.bron}"</div>}
      {bad && <div className="w-issues">{item.issues!.join(' · ')}</div>}
    </div>
  );
}

/* Bedrijfsprofiel langs de zes klantvragen */
function initAngles(initial: any): Angles {
  const a = emptyAngles();
  const src = initial?.angles && Object.keys(initial.angles).length ? initial.angles : null;
  if (src) (Object.keys(a) as AngleKey[]).forEach((k) => { a[k] = src[k] ?? []; });
  else a.usps = (initial?.usps ?? []).map((u: any) => ({ ...u }));
  return a;
}

function AngleBlock({ meta, items, onChange }: { meta: typeof ANGLES[number]; items: AngleItem[]; onChange: (v: AngleItem[]) => void }) {
  const isUsp = meta.key === 'usps';
  return (
    <div className={`angle ${items.length ? '' : 'empty'}`}>
      <div className="angle-head">
        <strong>{meta.label}</strong>
        <span className="small">{meta.vraag}</span>
      </div>
      {items.length === 0 && <p className="angle-hint">{meta.hint}</p>}
      {items.map((it, i) => (
        <div key={i} className="angle-row">
          <ItemRow item={it} max={30} label={`${meta.label} ${i + 1}`} onChange={(t) => onChange(items.map((x, j) => j === i ? { ...x, text: t, issues: [] } : x))} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
          {isUsp && (
            <button type="button" className={`uniek ${it.uniek === false ? 'std' : ''}`} aria-pressed={it.uniek !== false}
              onClick={() => onChange(items.map((x, j) => j === i ? { ...x, uniek: x.uniek === false } : x))}
              title="Uniek: een concurrent kan dit niet zeggen. Standaard: telt niet mee als onderscheidend.">
              {it.uniek === false ? 'Standaard' : 'Uniek'}
            </button>
          )}
        </div>
      ))}
      {items.length < 4 && <button className="linkbtn" onClick={() => onChange([...items, { text: '', bron: 'team', ...(isUsp ? { uniek: true } : {}) }])}>+ Toevoegen</button>}
    </div>
  );
}

export function ProfileEditor({ accountId, initial }: { accountId: string; initial: any }) {
  const [p, setP] = useState({
    website: initial?.website ?? '', description: initial?.description ?? '', audience: initial?.audience ?? '',
    angles: initAngles(initial), highlights: (initial?.highlights ?? []) as Highlight[],
    countries: (initial?.countries ?? ['NL']) as string[], language: initial?.language ?? 'nl'
  });
  const [gaps, setGaps] = useState<string[]>((initial?.gaps ?? []) as string[]);
  const [res, setRes] = useState<WriteResult<any> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const set = (k: string, v: any) => setP((x) => ({ ...x, [k]: v }));
  const setAngle = (k: AngleKey, v: AngleItem[]) => setP((x) => ({ ...x, angles: { ...x.angles, [k]: v } }));
  const suggest = () => { setBusy('suggest'); setRes(null); start(async () => {
    const r = await suggestProfileInline(accountId, p.website, p.language); setRes(r); setBusy(null);
    if (r.ok && r.data) {
      setP((x) => ({ ...x, description: r.data.description || x.description, audience: r.data.audience || x.audience, angles: r.data.angles ?? x.angles, highlights: r.data.highlights?.length ? r.data.highlights : x.highlights }));
      setGaps(r.data.gaps ?? []);
    }
  }); };
  const save = () => { setBusy('save'); start(async () => { const r = await saveProfileInline(accountId, p); setRes(r); setBusy(null); if (r.ok && r.data) { setGaps(r.data.gaps); setP((x) => ({ ...x, angles: r.data.angles })); } }); };
  const [paste, setPaste] = useState('');
  const savePaste = () => { setBusy('paste'); start(async () => { setRes(await savePastedSiteInline(accountId, p.website, paste)); setBusy(null); }); };
  const filled = ANGLES.filter((m) => p.angles[m.key].length).length;

  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="row between">
        <div>
          <h2 style={{ fontSize: 18 }}>Bedrijfsprofiel</h2>
          <p className="small" style={{ margin: '4px 0 0', maxWidth: 680 }}>De basis voor alle teksten die Claude schrijft. Alleen wat hier en op de website staat, mag in een advertentie terechtkomen.</p>
        </div>
        <button className="btn ghost" onClick={suggest} disabled={!!busy || !p.website}>{busy === 'suggest' ? <Busy text="Website lezen…" /> : 'Voorstel van de website'}</button>
      </div>
      <div className="field"><label htmlFor="pw">Website</label><input id="pw" value={p.website} onChange={(e) => set('website', e.target.value)} placeholder="https://www.voorbeeld.nl" /></div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 16 }}>
        <div className="field" style={{ flex: '1 1 320px' }}><label htmlFor="pd">Wat verkoopt of biedt het bedrijf aan</label><textarea id="pd" rows={3} value={p.description} onChange={(e) => set('description', e.target.value)} /></div>
        <div className="field" style={{ flex: '1 1 320px' }}><label htmlFor="pa">Doelgroep</label><textarea id="pa" rows={3} value={p.audience} onChange={(e) => set('audience', e.target.value)} /></div>
      </div>

      <div>
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 style={{ fontSize: 16 }}>De zes klantvragen</h3>
          <span className="small">{filled} van 6 gevuld · elke zin is bruikbaar als kop, maximaal 30 tekens</span>
        </div>
        {gaps.length > 0 && (
          <div className="notice info" style={{ marginBottom: 12 }}>
            <strong>Om aan te vullen</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{gaps.map((g, i) => <li key={i}>{g}</li>)}</ul>
          </div>
        )}
        <div className="angles">
          {ANGLES.map((m) => <AngleBlock key={m.key} meta={m} items={p.angles[m.key]} onChange={(v) => setAngle(m.key, v)} />)}
        </div>
        <p className="small" style={{ margin: '8px 0 0' }}>Wat je zelf toevoegt, zoals een reviewscore, telt als door het team ingevuld. Zorg dat het klopt: het komt letterlijk in advertenties.</p>
      </div>

      <div>
        <h3 style={{ fontSize: 16, marginBottom: 8 }}>Highlights <span className="small">callouts, maximaal 25 tekens, elk een ander voordeel</span></h3>
        <div className="hl-grid">
          {p.highlights.map((h, i) => (
            <div key={i} className="hl-row">
              <ItemRow item={h} max={25} label={`Highlight ${i + 1}`} onChange={(t) => set('highlights', p.highlights.map((x, j) => j === i ? { ...x, text: t, issues: [] } : x))} onRemove={() => set('highlights', p.highlights.filter((_, j) => j !== i))} />
              <select aria-label={`Soort highlight ${i + 1}`} value={normCat(h.cat)} onChange={(e) => set('highlights', p.highlights.map((x, j) => j === i ? { ...x, cat: e.target.value as HighlightCat } : x))}>
                {HL_CATS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </select>
            </div>
          ))}
        </div>
        {p.highlights.length < 10 && <button className="linkbtn" onClick={() => set('highlights', [...p.highlights, { text: '', bron: 'team', cat: 'aanbod' }])}>+ Highlight toevoegen</button>}
      </div>

      <div className="row" style={{ gap: 20, alignItems: 'flex-start' }}>
        <div className="field" style={{ flex: '2 1 320px' }}>
          <span className="stat-label">Landen</span>
          <div className="row" style={{ gap: 6 }}>
            {COUNTRIES.map(([c, n]) => (
              <button key={c} type="button" className={`chip ${p.countries.includes(c) ? '' : 'muted'}`} style={{ border: 0, cursor: 'pointer' }} aria-pressed={p.countries.includes(c)}
                onClick={() => set('countries', p.countries.includes(c) ? p.countries.filter((x) => x !== c) : [...p.countries, c])}>{p.countries.includes(c) ? '✓ ' : ''}{n}</button>
            ))}
          </div>
        </div>
        <div className="field" style={{ flex: '1 1 160px' }}><label htmlFor="pl">Taal van de advertenties</label><select id="pl" value={p.language} onChange={(e) => set('language', e.target.value)}>{LANGS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
      </div>
      <details>
        <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 700 }}>Website lukt niet? Plak de tekst zelf</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
          <p className="small" style={{ margin: 0 }}>Kopieer de tekst van de homepage en van pagina's als verzending, retour en over ons, en plak die hier. Claude gebruikt dan alleen deze tekst, en citaten worden hiertegen gecontroleerd.</p>
          <textarea rows={6} value={paste} onChange={(e) => setPaste(e.target.value)} aria-label="Tekst van de website" />
          <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={savePaste} disabled={!!busy || !p.website}>{busy === 'paste' ? <Busy text="Opslaan…" /> : 'Tekst gebruiken'}</button>
        </div>
      </details>
      <div className="row" style={{ gap: 10 }}>
        <button className="btn navy" onClick={save} disabled={!!busy}>{busy === 'save' ? <Busy text="Opslaan…" /> : 'Profiel opslaan'}</button>
        <Note r={res} />
      </div>
    </section>
  );
}

/* Advertentie editor, gedeeld door Teksten en de onboarding */
export function RsaEditor({ accountId, value, onChange }: { accountId: string; value: any; onChange: (v: any) => void }) {
  const [busy, setBusy] = useState(false);
  const [, start] = useTransition();
  const setH = (i: number, t: string) => onChange({ ...value, headlines: value.headlines.map((h: Item, j: number) => j === i ? { ...h, text: t, issues: [] } : h) });
  const setD = (i: number, t: string) => onChange({ ...value, descriptions: value.descriptions.map((h: Item, j: number) => j === i ? { ...h, text: t, issues: [] } : h) });
  const check = () => { setBusy(true); start(async () => { const r = await revalidateRsaInline(accountId, value); if (r.ok) onChange({ ...value, ...r.data }); setBusy(false); }); };
  const problems = [...value.headlines, ...value.descriptions].filter((x: Item) => (x.issues ?? []).length).length;
  return (
    <div className="w-editor">
      <div className="row between">
        <span className="small">Landingspagina: <a href={value.finalUrl} target="_blank" rel="noreferrer">{value.finalUrl}</a> · pad /{value.path1}{value.path2 ? `/${value.path2}` : ''}</span>
        <button className="linkbtn" onClick={check} disabled={busy}>{busy ? 'Controleren…' : 'Opnieuw controleren'}</button>
      </div>
      {problems > 0 && <div className="alert info" style={{ fontSize: 13 }}>{problems} tekst{problems === 1 ? '' : 'en'} met een aandachtspunt. Pas aan of haal weg voordat je plaatst.</div>}
      <div className="w-grid">
        <div>
          <span className="stat-label">Koppen ({value.headlines.length})</span>
          {value.headlines.map((h: Item, i: number) => <ItemRow key={i} item={h} max={30} label={`Kop ${i + 1}`} onChange={(t) => setH(i, t)} onRemove={() => onChange({ ...value, headlines: value.headlines.filter((_: Item, j: number) => j !== i) })} />)}
        </div>
        <div>
          <span className="stat-label">Beschrijvingen ({value.descriptions.length})</span>
          {value.descriptions.map((h: Item, i: number) => <ItemRow key={i} item={h} max={90} label={`Beschrijving ${i + 1}`} onChange={(t) => setD(i, t)} onRemove={() => onChange({ ...value, descriptions: value.descriptions.filter((_: Item, j: number) => j !== i) })} />)}
          <div className="w-preview" aria-label="Voorbeeld">
            <div className="small">Gesponsord · {value.finalUrl?.replace(/^https?:\/\//, '').split('/')[0]}/{value.path1}</div>
            <div className="w-prev-h">{value.headlines.slice(0, 3).map((h: Item) => h.text).join(' | ')}</div>
            <div className="small" style={{ color: '#3d4659' }}>{value.descriptions.slice(0, 2).map((h: Item) => h.text).join(' ')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RsaWriter({ accountId, adGroupRn, label }: { accountId: string; adGroupRn: string; label: string }) {
  const [draft, setDraft] = useState<any>(null);
  const [res, setRes] = useState<WriteResult<any> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const gen = () => { setBusy('gen'); setRes(null); start(async () => { const r = await generateRsaInline(accountId, adGroupRn); if (r.ok) setDraft(r.data); else setRes(r); setBusy(null); }); };
  const place = () => { setBusy('place'); start(async () => { const r = await placeRsaInline(accountId, draft.id, draft); setRes(r); if (r.ok) setDraft(null); setBusy(null); }); };
  if (res?.ok) return <span className="pill ok">{res.message}</span>;
  if (!draft) return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
      <button className="btn sm" onClick={gen} disabled={!!busy}>{busy ? <Busy text="Claude schrijft…" /> : label}</button>
      {res && <span className="small s-red">{res.message}</span>}
    </div>
  );
  return (
    <div style={{ flexBasis: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <RsaEditor accountId={accountId} value={draft} onChange={setDraft} />
      <div className="row" style={{ gap: 8 }}>
        <button className="btn navy" onClick={place} disabled={!!busy}>{busy === 'place' ? <Busy text="Plaatsen in Google Ads…" /> : 'Plaatsen in Google Ads'}</button>
        <button className="btn ghost" onClick={() => setDraft(null)} disabled={!!busy}>Annuleren</button>
        <span className="small">{draft.pauseAds?.length ? `De huidige ${draft.pauseAds.length === 1 ? 'advertentie gaat' : `${draft.pauseAds.length} advertenties gaan`} op pauze. Terugdraaien kan via het logboek.` : 'Terugdraaien kan via het logboek.'}</span>
      </div>
      {res && <Note r={res} />}
    </div>
  );
}

/* Sitelinks en callouts */
export function ExtensionsWriter({ accountId }: { accountId: string }) {
  const [d, setD] = useState<any>(null);
  const [res, setRes] = useState<Record<string, WriteResult<any> | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const gen = () => { setBusy('gen'); start(async () => { const r = await generateExtensionsInline(accountId); if (r.ok) setD(r.data); else setRes({ gen: r }); setBusy(null); }); };
  const place = (kind: 'sitelinks' | 'callouts') => { setBusy(kind); start(async () => { const r = await placeExtensionsInline(accountId, d.id, kind, d[kind]); setRes((x) => ({ ...x, [kind]: r })); setBusy(null); }); };
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="row between">
        <div><h3 style={{ fontSize: 18 }}>Sitelinks en callouts</h3><p className="small" style={{ margin: '4px 0 0' }}>Minimaal 4 sitelinks en 4 callouts. Worden op accountniveau toegevoegd.</p></div>
        {!d && <button className="btn sm" onClick={gen} disabled={!!busy}>{busy === 'gen' ? <Busy text="Claude schrijft…" /> : 'Laat Claude ze schrijven'}</button>}
      </div>
      <Note r={res.gen ?? null} />
      {d && (
        <div className="w-grid">
          <div>
            <span className="stat-label">Sitelinks</span>
            {d.sitelinks.map((s: any, i: number) => (
              <div key={i} className={`w-item ${(s.issues ?? []).length ? 'bad' : ''}`}>
                <input aria-label={`Sitelink ${i + 1}`} value={s.text} onChange={(e) => setD({ ...d, sitelinks: d.sitelinks.map((x: any, j: number) => j === i ? { ...x, text: e.target.value } : x) })} />
                <input aria-label={`Sitelink ${i + 1} regel 1`} value={s.d1} onChange={(e) => setD({ ...d, sitelinks: d.sitelinks.map((x: any, j: number) => j === i ? { ...x, d1: e.target.value } : x) })} />
                <input aria-label={`Sitelink ${i + 1} regel 2`} value={s.d2} onChange={(e) => setD({ ...d, sitelinks: d.sitelinks.map((x: any, j: number) => j === i ? { ...x, d2: e.target.value } : x) })} />
                <div className="w-bron">{s.url}</div>
                {(s.issues ?? []).length > 0 && <div className="w-issues">{s.issues.join(' · ')}</div>}
                <button className="linkbtn" onClick={() => setD({ ...d, sitelinks: d.sitelinks.filter((_: any, j: number) => j !== i) })}>Weghalen</button>
              </div>
            ))}
            {res.sitelinks?.ok ? <span className="pill ok">{res.sitelinks.message}</span> : <button className="btn navy sm" onClick={() => place('sitelinks')} disabled={!!busy}>{busy === 'sitelinks' ? <Busy text="Plaatsen…" /> : `${d.sitelinks.length} sitelinks plaatsen`}</button>}
            {res.sitelinks && !res.sitelinks.ok && <Note r={res.sitelinks} />}
          </div>
          <div>
            <span className="stat-label">Callouts</span>
            {d.callouts.map((c: Item, i: number) => <ItemRow key={i} item={c} max={25} label={`Callout ${i + 1}`} onChange={(t) => setD({ ...d, callouts: d.callouts.map((x: Item, j: number) => j === i ? { ...x, text: t, issues: [] } : x) })} onRemove={() => setD({ ...d, callouts: d.callouts.filter((_: Item, j: number) => j !== i) })} />)}
            {res.callouts?.ok ? <span className="pill ok">{res.callouts.message}</span> : <button className="btn navy sm" onClick={() => place('callouts')} disabled={!!busy}>{busy === 'callouts' ? <Busy text="Plaatsen…" /> : `${d.callouts.length} callouts plaatsen`}</button>}
            {res.callouts && !res.callouts.ok && <Note r={res.callouts} />}
          </div>
        </div>
      )}
    </section>
  );
}

/* Onboarding: nieuwe zoekcampagne */
export function CampaignWizard({ accountId, hasProfile, existing }: { accountId: string; hasProfile: boolean; existing: any | null }) {
  const [plan, setPlan] = useState<any>(existing);
  const [res, setRes] = useState<WriteResult<any> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [writing, setWriting] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [, start] = useTransition();
  const setG = (i: number, patch: any) => setPlan((p: any) => ({ ...p, adGroups: p.adGroups.map((g: any, j: number) => j === i ? { ...g, ...patch } : g) }));
  const makePlan = () => { setBusy('plan'); setRes(null); start(async () => { const r = await planCampaignInline(accountId); if (r.ok) setPlan(r.data); setRes(r); setBusy(null); }); };
  const writeAll = async () => {
    setBusy('write');
    let current = plan;
    for (let i = 0; i < current.adGroups.length; i++) {
      if (current.adGroups[i].rsa?.headlines?.length) continue;
      setWriting(i);
      const r = await writePlanRsaInline(accountId, current.id, current, i);
      if (!r.ok) { setRes(r); break; }
      current = { ...current, adGroups: current.adGroups.map((g: any, j: number) => j === i ? { ...g, rsa: r.data } : g) };
      setPlan(current);
    }
    setWriting(null); setBusy(null);
  };
  const place = () => { setBusy('place'); start(async () => { const r = await placeCampaignInline(accountId, plan.id, plan); setRes(r); if (r.ok) setPlan({ ...plan, placed: true }); setBusy(null); }); };
  const steps = [
    { n: 1, label: 'Bedrijfsprofiel', done: hasProfile },
    { n: 2, label: 'Structuur', done: !!plan },
    { n: 3, label: 'Teksten', done: !!plan && plan.adGroups.every((g: any) => g.rsa?.headlines?.length) },
    { n: 4, label: 'Klaarzetten', done: !!plan?.placed }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <ol className="w-steps">{steps.map((s) => <li key={s.n} className={s.done ? 'done' : ''}><span>{s.done ? '✓' : s.n}</span>{s.label}</li>)}</ol>
      {!hasProfile && <div className="alert info">Vul eerst het bedrijfsprofiel in bij Instellingen, met in ieder geval de website.</div>}
      {hasProfile && !plan && (
        <div className="card done-card">
          <strong>Claude leest de website en stelt een structuur voor</strong>
          <span className="small" style={{ maxWidth: 560 }}>Advertentiegroepen op thema, zoekwoorden met koopintentie en per groep de beste landingspagina. Jij past alles aan voordat er iets in Google Ads komt.</span>
          <button className="btn" onClick={makePlan} disabled={!!busy}>{busy === 'plan' ? <Busy text="Website lezen en plan maken…" /> : 'Plan maken'}</button>
        </div>
      )}
      <Note r={res} />
      {plan && !plan.placed && (
        <>
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="row" style={{ gap: 16, alignItems: 'flex-end' }}>
              <div className="field" style={{ flex: '2 1 260px' }}><label htmlFor="cn">Campagnenaam</label><input id="cn" value={plan.campaignName} onChange={(e) => setPlan({ ...plan, campaignName: e.target.value })} /></div>
              <div className="field" style={{ flex: '1 1 140px' }}><label htmlFor="cb">Dagbudget (€)</label><input id="cb" type="number" min={1} value={plan.dailyBudget} onChange={(e) => setPlan({ ...plan, dailyBudget: Number(e.target.value) })} /></div>
              <div className="small" style={{ flex: '2 1 280px' }}>Start zonder target ({plan.model === 'leadgen' ? 'Maximaal aantal conversies' : 'Maximale conversiewaarde'}), alleen Google zoeken, locatie op Aanwezigheid, woordgroep en exact. De campagne komt gepauzeerd in Google Ads.</div>
            </div>
          </section>
          {plan.adGroups.map((g: any, i: number) => (
            <section key={i} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="row between">
                <input aria-label="Naam advertentiegroep" className="w-title" value={g.name} onChange={(e) => setG(i, { name: e.target.value })} />
                <div className="row" style={{ gap: 8 }}>
                  {g.rsa?.headlines?.length ? <span className="pill ok">Teksten klaar</span> : writing === i ? <span className="pill"><Busy text="Schrijven…" /></span> : <span className="pill">Nog geen teksten</span>}
                  <button className="linkbtn" onClick={() => setPlan({ ...plan, adGroups: plan.adGroups.filter((_: any, j: number) => j !== i) })}>Groep weghalen</button>
                </div>
              </div>
              {g.why && <p className="small" style={{ margin: 0 }}>{g.why}</p>}
              <div className="field"><label>Landingspagina {g.urlOk === false && <span className="s-red">(niet gevonden op de site, controleer)</span>}</label><input value={g.finalUrl} onChange={(e) => setG(i, { finalUrl: e.target.value, urlOk: true })} /></div>
              <div className="field"><label>Zoekwoorden, één per regel (worden toegevoegd als woordgroep en exact)</label>
                <textarea rows={Math.min(8, Math.max(3, g.keywords.length))} value={g.keywords.join('\n')} onChange={(e) => setG(i, { keywords: e.target.value.split('\n').map((k) => k.trim().toLowerCase()).filter(Boolean) })} />
              </div>
              {g.rsa?.headlines?.length > 0 && (
                <>
                  <button className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Teksten verbergen' : 'Teksten bekijken en aanpassen'}</button>
                  {open === i && <RsaEditor accountId={accountId} value={g.rsa} onChange={(v) => setG(i, { rsa: v })} />}
                </>
              )}
            </section>
          ))}
          <div className="sticky-bar">
            <div><strong>{plan.adGroups.length} advertentiegroepen · {plan.adGroups.reduce((t: number, g: any) => t + g.keywords.length, 0)} zoekwoorden</strong><span className="small" style={{ color: '#c9cfdb' }}> · € {plan.dailyBudget} per dag</span></div>
            {plan.adGroups.every((g: any) => g.rsa?.headlines?.length)
              ? <button className="btn" onClick={place} disabled={!!busy}>{busy === 'place' ? <Busy text="Klaarzetten in Google Ads…" /> : 'Gepauzeerd klaarzetten in Google Ads'}</button>
              : <button className="btn" onClick={writeAll} disabled={!!busy}>{busy === 'write' ? <Busy text={`Teksten schrijven ${writing != null ? writing + 1 : ''} van ${plan.adGroups.length}…`} /> : 'Teksten laten schrijven'}</button>}
          </div>
        </>
      )}
      {plan?.placed && (
        <div className="card done-card">
          <div className="big-check" aria-hidden="true">✓</div>
          <strong>De campagne staat gepauzeerd klaar in Google Ads</strong>
          <span className="small" style={{ maxWidth: 560 }}>Loop hem na in Google Ads, voeg sitelinks en callouts toe bij Teksten als die er nog niet zijn, en zet de campagne daarna aan. Terugdraaien kan via het logboek.</span>
        </div>
      )}
    </div>
  );
}
