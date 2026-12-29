'use client';
import { useState } from 'react';

// Zet de wijzigingstekst van een kaart om in leesbare blokken: waar in Google Ads, controlelijst, lijsten met cijfers.
type Row = { title: string; spec?: string; id?: string; detail?: string; meta: string[]; badge?: { text: string; tone: 'ok' | 'move' | 'count' }; subs: { label: string; text: string }[] };
type Block =
  | { kind: 'path'; crumbs: string[]; action?: string }
  | { kind: 'check'; label: string; items: string[]; tone?: 'ok' | 'miss' }
  | { kind: 'heading'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'rows'; rows: Row[] };

const isMeta = (s: string) => /€|\d+\s*(klikken|conv|vertoningen|dagen|sitelinks|callouts)|^geen |^KS \d|^\d+([.,]\d+)?%/.test(s) || /^(e-?mail|leadgen|aankoop|purchase|lead|primair|secundair)/i.test(s);

function toRow(line: string): Row {
  let badge: Row['badge'];
  let t = line.replace(/^·\s*/, '').trim();
  const mv = t.match(/^(→\s*secundair\??|blijft)\s+(.*)$/);
  if (mv) { badge = mv[1].startsWith('blijft') ? { text: 'Blijft primair', tone: 'ok' } : { text: mv[1].includes('?') ? 'Naar secundair?' : 'Naar secundair', tone: 'move' }; t = mv[2]; }
  const cnt = t.match(/^(\d+)x\s+(.*)$/);
  if (cnt) { badge = { text: `${cnt[1]}x`, tone: 'count' }; t = cnt[2]; }
  const parts = t.split(' · ');
  let first = parts.shift() ?? '';
  const meta = parts.filter(Boolean);
  let detail: string | undefined;
  const wide = first.split(/\s{3,}/);
  if (wide.length > 1) { first = wide[0]; detail = wide.slice(1).join(' '); }
  let id: string | undefined;
  const idm = first.match(/\s\((\d{2,})\)$/);
  if (idm) { id = idm[1]; first = first.slice(0, idm.index).trim(); }
  let spec: string | undefined;
  if (first.includes(' | ')) { const p = first.split(' | '); first = p[0]; spec = p.slice(1).join(' · '); }
  return { title: first, spec, id, detail, meta, badge, subs: [] };
}

function parse(text: string): Block[] {
  const blocks: Block[] = [];
  const pushRow = (r: Row) => { const last = blocks[blocks.length - 1]; if (last?.kind === 'rows') last.rows.push(r); else blocks.push({ kind: 'rows', rows: [r] }); };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const sub = line.match(/^(Oplossing|Bijvoorbeeld):\s*(.*)$/);
    if (sub) { const last = blocks[blocks.length - 1]; if (last?.kind === 'rows') { last.rows[last.rows.length - 1].subs.push({ label: sub[1], text: sub[2] }); continue; } }
    const chk = line.match(/^(Controleren|Check|Gevonden op de site|Niet gevonden op de site|Klopt|Probleem):\s*(.+)$/i);
    if (chk) { blocks.push({ kind: 'check', label: chk[1], items: chk[2].split(/,\s+(?![^()]*\))/), tone: /^(gevonden|klopt)/i.test(chk[1]) ? 'ok' : /^(niet gevonden|probleem)/i.test(chk[1]) ? 'miss' : undefined }); continue; }
    if (/^[^·>]{2,40}:$/.test(line)) { blocks.push({ kind: 'heading', text: line.slice(0, -1) }); continue; }
    if (line.includes(' > ') && !line.startsWith('·') && !line.includes(' · ')) {
      const [path, ...rest] = line.split(/:\s(.+)/);
      blocks.push({ kind: 'path', crumbs: path.split(' > ').map((s) => s.trim()), action: rest.filter(Boolean).join(' ') || undefined });
      continue;
    }
    if (line.startsWith('·') || line.includes(' · ') || /^(→|blijft|\d+x\s)/.test(line) || /\s{3,}/.test(line) || /\(\d{2,}\)$/.test(line)) { pushRow(toRow(line)); continue; }
    blocks.push({ kind: 'text', text: line });
  }
  return blocks;
}

function Rows({ rows }: { rows: Row[] }) {
  const [all, setAll] = useState(false);
  const LIMIT = 5;
  const more = rows.filter((r) => /^en nog \d+/.test(r.title));
  const real = rows.filter((r) => !/^en nog \d+/.test(r.title));
  const shown = all ? real : real.slice(0, LIMIT);
  const hidden = real.length - shown.length;
  const extra = more[0]?.title.match(/\d+/)?.[0];
  return (
    <div>
      <ul className="cv-rows">
        {shown.map((r, i) => (
          <li key={i}>
            <div className="cv-main">
              {r.badge && <span className={`cv-badge ${r.badge.tone}`}>{r.badge.text}</span>}
              <span className="cv-title">{r.title}</span>
              {r.detail && <span className="cv-detail">{r.detail}</span>}
            </div>
            {(r.spec || r.id) && <div className="cv-spec">{r.spec}{r.spec && r.id ? ' · ' : ''}{r.id && <>ID {r.id}</>}</div>}
            {r.meta.length > 0 && <div className="cv-meta">{r.meta.map((m, j) => <span key={j} className={isMeta(m) && /€/.test(m) ? 'money' : /^geen /.test(m) ? 'bad' : ''}>{m}</span>)}</div>}
            {r.subs.map((s, j) => <div key={j} className="cv-sub"><strong>{s.label}:</strong> {s.text}</div>)}
          </li>
        ))}
      </ul>
      {(hidden > 0 || extra) && (
        <div className="cv-more">
          {hidden > 0 && <button className="linkbtn" onClick={() => setAll(!all)}>{all ? 'Minder tonen' : `Toon alle ${real.length}`}</button>}
          {extra && <span className="small">plus nog {extra} die niet in deze lijst staan</span>}
        </div>
      )}
    </div>
  );
}

export function ChangeView({ text }: { text: string }) {
  const blocks = parse(text);
  return (
    <div className="cv">
      {blocks.map((b, i) => {
        if (b.kind === 'path') return (
          <div key={i} className="cv-path"><span className="cv-label">Waar</span>
            <span className="cv-crumbs">{b.crumbs.map((c, j) => <span key={j}>{j > 0 && <span className="cv-sep" aria-hidden="true">›</span>}{c}</span>)}</span>
            {b.action && <span className="cv-action">{b.action}</span>}
          </div>
        );
        if (b.kind === 'check') return (
          <div key={i}><div className="cv-label" style={{ marginBottom: 6 }}>{b.label}</div>
            <ul className={`cv-check ${b.tone ?? ''}`}>{b.items.map((it, j) => <li key={j}>{it.charAt(0).toUpperCase() + it.slice(1)}</li>)}</ul>
          </div>
        );
        if (b.kind === 'heading') return <div key={i} className="cv-label">{b.text}</div>;
        if (b.kind === 'text') return <p key={i} className="cv-text">{b.text}</p>;
        return <Rows key={i} rows={b.rows} />;
      })}
    </div>
  );
}
