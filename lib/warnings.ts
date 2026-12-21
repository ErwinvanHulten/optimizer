// Waarschuwingen per kaart, alleen op basis van data. Geen vrije tekst.
type Stat = { campaign_id: string; name: string; bidding_status: string | null; conv30: number };
type Change = { applied_at: string; details: any; baseline: any };

const BIDDING = ['budget_reallocation', 'target_gap', 'pacing'];

export function warningsFor(card: { detector: string; campaign_id?: string | null; change?: any }, stats: Map<string, Stat>, recent: Change[]): string[] {
  const out: string[] = [];
  const ids = [card.campaign_id, card.change?.from, card.change?.to, card.change?.campaign_id].filter(Boolean).map(String);
  for (const id of [...new Set(ids)]) {
    const s = stats.get(id);
    if (!s) continue;
    if (String(s.bidding_status ?? '').includes('LEARNING')) out.push(`${s.name} staat in een leerfase. Wacht met bod en budgetwijzigingen.`);
    if (BIDDING.includes(card.detector) && s.conv30 < 30) out.push(`${s.name} heeft ${Math.round(s.conv30)} conversies in 30 dagen. Weinig data, wijzig voorzichtig.`);
    const hit = recent.find((r) => [...((r.details?.ids ?? []) as string[]), r.baseline?.campaign_id].filter(Boolean).map(String).includes(id));
    if (hit) out.push(`${s.name} is op ${new Date(hit.applied_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })} al aangepast. Een nieuwe wijziging binnen 14 dagen vertroebelt de meting.`);
  }
  return out;
}
