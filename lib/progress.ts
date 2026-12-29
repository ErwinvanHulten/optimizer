// Live voortgang van een analyse: elke stap wordt weggeschreven zodra hij echt klaar is.
import { supabaseAdmin } from './supabase/admin';

export type StepStatus = 'wacht' | 'bezig' | 'klaar' | 'fout' | 'overgeslagen';
export type Step = { key: string; label: string; status: StepStatus; at?: string };

export const STEPS: { key: string; label: string }[] = [
  { key: 'campagnes', label: 'Campagnes en prestaties ophalen' },
  { key: 'zoektermen', label: 'Zoektermen doorzoeken' },
  { key: 'instellingen', label: 'Instellingen controleren' },
  { key: 'conversies', label: 'Conversies verifiëren' },
  { key: 'funnel', label: 'Funnel doorrekenen' },
  { key: 'zoekwoorden', label: 'Zoekwoorden, producten en uitsluitingen controleren' },
  { key: 'beoordelen', label: 'Nieuwe zoektermen op relevantie beoordelen' },
  { key: 'kansen', label: 'Kansen bepalen' }
];

export class Progress {
  id: string | null = null;
  steps: Step[] = STEPS.map((s) => ({ ...s, status: 'bezig' as StepStatus }));
  private chain: Promise<unknown> = Promise.resolve();

  static async start(accountId: string, trigger: string, opts: { skip?: string[] } = {}) {
    const p = new Progress();
    if (opts.skip?.length) p.steps = p.steps.filter((s) => !opts.skip!.includes(s.key));
    p.steps[p.steps.length - 1].status = 'wacht';
    try {
      const { data } = await supabaseAdmin().from('analyses').insert({ account_id: accountId, trigger, status: 'running', steps: p.steps }).select('id').single();
      p.id = data?.id ?? null;
    } catch { /* voortgang is extra, mag de analyse niet breken */ }
    return p;
  }

  private write(extra: Record<string, unknown> = {}) {
    if (!this.id) return this.chain;
    const steps = this.steps.map((s) => ({ ...s }));
    const id = this.id;
    this.chain = this.chain.then(() => supabaseAdmin().from('analyses').update({ steps, ...extra }).eq('id', id)).catch(() => null);
    return this.chain;
  }

  set(key: string, label: string, status: StepStatus = 'klaar') {
    const s = this.steps.find((x) => x.key === key);
    if (s) { s.label = label; s.status = status; s.at = new Date().toISOString(); }
    return this.write();
  }

  track<T>(p: Promise<T>, key: string, label: (v: T) => string): Promise<T> {
    return p.then((v) => { this.set(key, label(v)); return v; }, (e) => { this.set(key, `${STEPS.find((s) => s.key === key)?.label ?? key}: mislukt`, 'fout'); throw e; });
  }

  finish(summary: Record<string, unknown>) { return this.write({ status: 'done', summary, finished_at: new Date().toISOString() }); }
  fail(msg: string) {
    this.steps.forEach((s) => { if (s.status === 'bezig' || s.status === 'wacht') s.status = 'fout'; });
    return this.write({ status: 'error', summary: { error: msg }, finished_at: new Date().toISOString() });
  }
}
