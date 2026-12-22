// Uurcheck overdag: uitgaven en conversies van vandaag tegenover het normale niveau. 1 API operatie per account.
import { customer, errorText } from './gads';
import { supabaseAdmin } from './supabase/admin';
import { logEvent, recentlyLogged } from './events';
import { eur } from './format';
import { clearTokenCache } from './google-connection';

function hourIn(tz: string) {
  try { return Number(new Intl.DateTimeFormat('nl-NL', { hour: 'numeric', hour12: false, timeZone: tz }).format(new Date())) % 24; }
  catch { return new Date().getUTCHours() + 1; }
}

export async function pulseAccount(acc: { id: string; customer_id: string }) {
  const sb = supabaseAdmin();
  const rows = await (await customer(acc.customer_id)).query(`
    SELECT customer.time_zone, segments.hour, metrics.cost_micros, metrics.conversions, metrics.clicks
    FROM customer WHERE segments.date DURING TODAY`);
  const tz = String(rows[0]?.customer?.time_zone ?? 'Europe/Amsterdam');
  const nowH = hourIn(tz);
  const byHour = new Map<number, { cost: number; conv: number; clicks: number }>();
  for (const r of rows) {
    const h = Number(r.segments?.hour ?? 0);
    const cur = byHour.get(h) ?? { cost: 0, conv: 0, clicks: 0 };
    cur.cost += Number(r.metrics?.cost_micros ?? 0) / 1e6; cur.conv += Number(r.metrics?.conversions ?? 0); cur.clicks += Number(r.metrics?.clicks ?? 0);
    byHour.set(h, cur);
  }
  const today = [...byHour.values()].reduce((t, v) => ({ cost: t.cost + v.cost, conv: t.conv + v.conv, clicks: t.clicks + v.clicks }), { cost: 0, conv: 0, clicks: 0 });

  // Normaal niveau: gemiddelde van de laatste 14 volle dagen
  const from = new Date(Date.now() - 15 * 86400000).toISOString().slice(0, 10);
  const { data: daily } = await sb.from('daily_stats').select('date,cost,conv').eq('account_id', acc.id).gte('date', from);
  const perDay = new Map<string, { cost: number; conv: number }>();
  (daily ?? []).forEach((d) => { const c = perDay.get(d.date) ?? { cost: 0, conv: 0 }; c.cost += Number(d.cost); c.conv += Number(d.conv); perDay.set(d.date, c); });
  const days = [...perDay.values()];
  const avgCost = days.length ? days.reduce((s, d) => s + d.cost, 0) / days.length : 0;
  const avgConv = days.length ? days.reduce((s, d) => s + d.conv, 0) / days.length : 0;

  // Lineaire verwachting tot nu, tussen 7 en 23 uur geeft dat genoeg houvast
  const share = Math.min(1, Math.max(0.05, (nowH + 1) / 24));
  const expCost = avgCost * share;
  const notes: { key: string; title: string; detail: string }[] = [];

  if (avgCost >= 20 && nowH >= 10) {
    if (today.cost > expCost * 1.6 && today.cost - expCost > 25)
      notes.push({ key: 'pulse:overspend', title: `Uitgaven vandaag hoger dan normaal: ${eur(today.cost)}`, detail: `Rond dit uur is ${eur(expCost)} gebruikelijk (gemiddelde laatste 14 dagen). Kijk naar budgetten of een campagne die is losgeschoten.` });
    if (today.cost < expCost * 0.35)
      notes.push({ key: 'pulse:underspend', title: `Weinig uitgaven vandaag: ${eur(today.cost)}`, detail: `Rond dit uur is ${eur(expCost)} gebruikelijk. Mogelijk staan campagnes stil, is een budget op of zijn advertenties afgekeurd.` });
  }
  // Conversiestilte: alleen als er normaal meerdere conversies per dag zijn
  if (avgConv >= 6 && nowH >= 11) {
    const gap = Math.max(4, Math.ceil((24 / avgConv) * 3));
    let lastConvHour = -1;
    for (const [h, v] of byHour) if (v.conv > 0 && h > lastConvHour) lastConvHour = h;
    const silent = lastConvHour < 0 ? nowH + 1 : nowH - lastConvHour;
    const clicksSince = [...byHour.entries()].filter(([h]) => h > lastConvHour).reduce((s, [, v]) => s + v.clicks, 0);
    if (silent >= gap && clicksSince >= 30)
      notes.push({ key: 'pulse:noconv', title: lastConvHour < 0 ? 'Vandaag nog geen conversies' : `Geen conversies sinds ${String(lastConvHour + 1).padStart(2, '0')}:00`, detail: `${clicksSince} klikken zonder conversie, terwijl er normaal zo'n ${Math.round(avgConv)} per dag binnenkomen. Check de tracking en de checkout.` });
  }

  const okText = avgCost > 0
    ? `Uitgaven op koers: ${eur(today.cost)} van ${eur(expCost)} verwacht · ${Math.round(today.conv * 10) / 10} conversies`
    : `Gecheckt: ${eur(today.cost)} uitgegeven · ${Math.round(today.conv * 10) / 10} conversies`;

  await sb.from('accounts').update({
    last_pulse_at: new Date().toISOString(), pulse_status: notes.length ? 'let_op' : 'ok',
    pulse_text: notes.length ? notes[0].title : okText
  }).eq('id', acc.id);

  if (!notes.length) await logEvent(acc.id, 'check', okText, { meta: { key: 'pulse:ok', cost: today.cost, conv: today.conv } });
  for (const n of notes) {
    if (await recentlyLogged(acc.id, n.key, 6)) continue;
    await logEvent(acc.id, 'alert', n.title, { detail: n.detail, meta: { key: n.key, cost: today.cost, conv: today.conv } });
  }
  return { ok: !notes.length };
}

const isAuth = (m: string) => /invalid_request|invalid_grant|unauthenticated|refresh|token|oauth/i.test(m);

export async function pulseSafe(acc: { id: string; customer_id: string }): Promise<{ ok: boolean; message?: string }> {
  try { return await pulseAccount(acc); }
  catch (first) {
    // Inlogfout: token opnieuw ophalen en één keer opnieuw proberen
    if (isAuth(errorText(first))) {
      clearTokenCache();
      await new Promise((r) => setTimeout(r, 1500));
      try { return await pulseAccount(acc); } catch (e) { first = e; }
    }
    const e = first;
    const msg = errorText(e);
    console.error('uurcheck', acc.customer_id, msg, (e as any)?.response?.data ?? '');
    await supabaseAdmin().from('accounts').update({ last_pulse_at: new Date().toISOString(), pulse_status: 'let_op', pulse_text: `Check mislukt: ${msg}`.slice(0, 300) }).eq('id', acc.id);
    return { ok: false, message: msg };
  }
}
