import { requireStaff } from '@/lib/auth';
import { getStatus } from '@/lib/google-connection';
import { listMccAccounts, errorText } from '@/lib/gads';
import { redirectUri } from '@/lib/oauth';
import { dateNl } from '@/lib/format';
import { headers } from 'next/headers';
import { TeamHeader } from '../../components';
import { supabaseServer } from '@/lib/supabase/server';
import { addLibraryWord, removeLibraryWord } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Instellingen({ searchParams }: { searchParams: { m?: string; e?: string; test?: string } }) {
  const me = await requireStaff();
  const status = await getStatus();
  const h = headers();
  const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('x-forwarded-host') || h.get('host')}`;

  let test: { ok: boolean; text: string } | null = null;
  if (searchParams.test) {
    try { const list = await listMccAccounts(); test = { ok: true, text: `Verbinding werkt: ${list.length} actieve accounts onder het MCC.` }; }
    catch (e) { test = { ok: false, text: errorText(e) }; }
  }
  const isAdmin = me.role === 'admin';
  const sb = supabaseServer();
  const [{ data: lib }, { data: excl }] = await Promise.all([
    sb.from('negative_library').select('word,category,model').eq('active', true).order('category').order('word'),
    sb.from('ngram_decisions').select('ngram,account_id').eq('decision', 'exclude').limit(20000)
  ]);
  const inLib = new Set((lib ?? []).map((w) => w.word));
  const perWord = new Map<string, Set<string>>();
  (excl ?? []).forEach((r) => { const k = String(r.ngram); if (!perWord.has(k)) perWord.set(k, new Set()); perWord.get(k)!.add(String(r.account_id)); });
  const suggestions = [...perWord.entries()].filter(([w, a]) => a.size >= 3 && !inLib.has(w)).sort((x, y) => y[1].size - x[1].size).slice(0, 30);
  const groups = new Map<string, { word: string; model: string }[]>();
  (lib ?? []).forEach((w) => groups.set(w.category, [...(groups.get(w.category) ?? []), w]));
  const MODEL: Record<string, string> = { all: 'alle', ecommerce: 'e-commerce', leadgen: 'leadgen' };

  return (
    <>
      <TeamHeader active="instellingen" />
      <main className="wrap" style={{ maxWidth: 820 }}>
        <div><p className="eyebrow">Instellingen</p><h1 className="h1">Google Ads koppeling</h1></div>
        {searchParams.m === 'connected' && <div className="alert ok">Gekoppeld! De motor gebruikt vanaf nu deze verbinding.</div>}
        {searchParams.e && <div className="alert err">{searchParams.e}</div>}
        {test && <div className={`alert ${test.ok ? 'ok' : 'err'}`}>{test.text}</div>}

        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 28 }}>
          <div className="row between">
            <div>
              <div className="stat-label">Status</div>
              <div style={{ fontSize: 22, fontWeight: 700 }} className={status.connected ? 's-green' : 's-red'}>
                {status.connected ? 'Gekoppeld' : status.last_error ? 'Koppeling werkt niet meer' : 'Nog niet gekoppeld'}
              </div>
              <div className="small" style={{ marginTop: 4 }}>
                {status.source === 'app' && <>Via {status.email ?? 'onbekend account'}{status.connected_at && <>, sinds {dateNl(status.connected_at)}</>}</>}
                {status.source === 'env' && <>Via de refresh token in Vercel. Koppel via de knop om dat te vervangen.</>}
                {status.source === 'none' && <>Koppel met het Google account dat beheerder is op het MCC.</>}
              </div>
            </div>
            <div className="row">
              <a className="btn ghost" href="/team/instellingen?test=1">Test verbinding</a>
              {isAdmin
                ? <a className="btn navy" href="/api/google/connect">{status.source === 'app' ? 'Opnieuw koppelen' : 'Koppel Google Ads'}</a>
                : <span className="small">Alleen een admin kan koppelen</span>}
            </div>
          </div>
          {status.last_error && <div className="alert err">Laatste fout: {status.last_error}</div>}
        </section>

        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 28 }}>
          <h2 style={{ fontSize: 18 }}>Eenmalig instellen in Google Cloud</h2>
          <p className="small" style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
            Voeg bij je OAuth client (type Web application) onder <strong>Authorized redirect URIs</strong> precies deze URL toe:
          </p>
          <div className="change">{redirectUri(origin)}</div>
          <p className="small" style={{ fontSize: 14, lineHeight: 1.6, margin: 0 }}>
            Zet daarnaast het OAuth consent screen op <strong>In production</strong>, anders verloopt de koppeling na 7 dagen.
          </p>
        </section>

        <section id="bibliotheek" className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 28 }}>
          <div>
            <h2 style={{ fontSize: 18 }}>Bibliotheek irrelevante woorden</h2>
            <p className="small" style={{ fontSize: 14, lineHeight: 1.6, margin: '6px 0 0' }}>
              Uit deze lijst haalt de Optimizer de startlijst bij Basis op orde en het vroege signaal bij Zoektermen. Nooit automatisch: per klant toetst hij elk woord aan de eigen data, en keurt iemand het goed.
            </p>
          </div>
          {searchParams.m === 'lib' && <div className="alert ok">Toegevoegd aan de bibliotheek.</div>}
          {suggestions.length > 0 && (
            <div className="alert info" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong>Voorgesteld: bij 3 of meer klanten uitgesloten</strong>
              <div className="row" style={{ gap: 6 }}>
                {suggestions.map(([w, a]) => (
                  <form key={w} action={addLibraryWord} style={{ display: 'inline' }}>
                    <input type="hidden" name="word" value={w} /><input type="hidden" name="category" value="Geleerd van klanten" /><input type="hidden" name="model" value="all" />
                    <button className="chip" type="submit" title="Toevoegen aan de bibliotheek" style={{ border: 0, cursor: 'pointer' }}>+ "{w}" · {a.size} klanten</button>
                  </form>
                ))}
              </div>
            </div>
          )}
          <form action={addLibraryWord} className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: '2 1 220px' }}><label htmlFor="lw">Woorden (komma gescheiden)</label><input id="lw" name="word" placeholder="bijvoorbeeld proefles, ervaringen" /></div>
            <div className="field" style={{ flex: '1 1 160px' }}><label htmlFor="lc">Categorie</label><input id="lc" name="category" defaultValue="Eigen woorden" /></div>
            <div className="field" style={{ flex: '1 1 140px' }}><label htmlFor="lm">Voor</label><select id="lm" name="model" defaultValue="all"><option value="all">Alle klanten</option><option value="ecommerce">E-commerce</option><option value="leadgen">Leadgen</option></select></div>
            <button className="btn navy" type="submit">Toevoegen</button>
          </form>
          {(lib ?? []).length === 0 && <p className="small" style={{ margin: 0 }}>De bibliotheek is leeg. Draai fase6.sql om de startwoorden te laden.</p>}
          {[...groups.entries()].map(([cat, words]) => (
            <div key={cat}>
              <div className="stat-label" style={{ marginBottom: 6 }}>{cat} · {MODEL[words[0].model] ?? words[0].model}</div>
              <div className="row" style={{ gap: 6 }}>
                {words.map((w) => (
                  <form key={w.word} action={removeLibraryWord} style={{ display: 'inline' }}>
                    <input type="hidden" name="word" value={w.word} />
                    <span className="chip muted">{w.word} <button type="submit" aria-label={`${w.word} verwijderen`}>×</button></span>
                  </form>
                ))}
              </div>
            </div>
          ))}
        </section>
      </main>
    </>
  );
}
