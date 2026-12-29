'use client';
import { useState } from 'react';

export function CopyField({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copy-field">
      <input readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className="btn ghost sm" onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* klembord niet beschikbaar */ } }}>
        {done ? 'Gekopieerd' : 'Kopiëren'}
      </button>
    </div>
  );
}
