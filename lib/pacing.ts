// Slimme pacing: budget naar het maandbudget, maar met verstand van winst.
// Te veel besteding: eerst afremmen bij campagnes onder break-even, winnaars als laatste.
// Te weinig besteding: alleen extra budget naar campagnes die winst maken en door hun budget worden beperkt.
// Zonder marge (of bij leadgen): afremmen naar rato, extra budget alleen naar campagnes die hun budget opmaken.

export type PaceCampaign = { id: string; name: string; budget: number; cost30: number; value30: number; conv30: number; lostIs: number; shared?: boolean; skip?: boolean };
export type PaceChange = { id: string; name: string; from: number; to: number; reason: string };
export type PacePlan = { direction: 'omhoog' | 'omlaag' | 'goed'; needed: number; current: number; changes: PaceChange[]; unplaced: number; note: string };

export const PACE_RULES = { deadZone: 0.1, maxStep: 0.15, maxCutLoss: 0.3, limitedLostIs: 0.1, limitedSpend: 0.85, winFactor: 1.1 };

const r2 = (n: number) => Math.max(1, Math.round(n * 100) / 100);
const eur = (n: number) => `€ ${Math.round(n).toLocaleString('nl-NL')}`;

export function isLimited(c: PaceCampaign) {
  return c.lostIs >= PACE_RULES.limitedLostIs || (c.cost30 / 30) >= c.budget * PACE_RULES.limitedSpend;
}

export function planPacing(campaigns: PaceCampaign[], needed: number, be: number | null): PacePlan {
  const current = campaigns.reduce((t, c) => t + c.budget, 0);
  const base = { needed: Math.round(needed), current: Math.round(current) };
  if (!current) return { ...base, direction: 'goed', changes: [], unplaced: 0, note: 'Geen actieve campagnebudgetten gevonden' };
  const ratio = needed / current;
  if (Math.abs(ratio - 1) <= PACE_RULES.deadZone) return { ...base, direction: 'goed', changes: [], unplaced: 0, note: `Binnen de marge: ${eur(needed)} per dag nodig, ${eur(current)} ingesteld` };
  const own = campaigns.filter((c) => !c.shared && !c.skip && c.budget > 0);
  const roas = (c: PaceCampaign) => (c.cost30 > 0 ? c.value30 / c.cost30 : 0);
  const changes: PaceChange[] = [];

  if (ratio < 1) {
    // Afremmen
    let left = current - needed;
    const groups: { list: PaceCampaign[]; reason: string }[] = be
      ? [
          { list: own.filter((c) => roas(c) < be).sort((a, b) => roas(a) - roas(b)), reason: 'onder break-even' },
          { list: own.filter((c) => roas(c) >= be && roas(c) < be * PACE_RULES.winFactor).sort((a, b) => roas(a) - roas(b)), reason: 'rond break-even' },
          { list: own.filter((c) => roas(c) >= be * PACE_RULES.winFactor).sort((a, b) => roas(a) - roas(b)), reason: 'winstgevend, als laatste' }
        ]
      : [{ list: own, reason: 'naar rato' }];
    if (!be) {
      // Naar rato over alle eigen budgetten
      const ownTotal = own.reduce((t, c) => t + c.budget, 0);
      const f = Math.max(1 - PACE_RULES.maxStep, ownTotal ? 1 - left / ownTotal : 1);
      for (const c of own) { const to = r2(c.budget * f); if (to < c.budget) { changes.push({ id: c.id, name: c.name, from: c.budget, to, reason: 'naar rato' }); left -= c.budget - to; } }
    } else {
      for (const g of groups) for (const c of g.list) {
        if (left <= 0.5) break;
        const cut = Math.min(c.budget * (g.reason === 'onder break-even' ? PACE_RULES.maxCutLoss : PACE_RULES.maxStep), left);
        const to = r2(c.budget - cut);
        if (to < c.budget) { changes.push({ id: c.id, name: c.name, from: c.budget, to, reason: g.reason }); left -= c.budget - to; }
      }
    }
    const unplaced = Math.max(0, Math.round(left));
    return { ...base, direction: 'omlaag', changes, unplaced, note: unplaced ? `Na deze stap is nog ${eur(unplaced)} per dag te veel ingesteld; de volgende stap volgt over een week` : '' };
  }

  // Extra budget: alleen waar het zinvol is
  let left = needed - current;
  const receivers = own
    .filter((c) => isLimited(c) && (be ? roas(c) >= be * PACE_RULES.winFactor : c.conv30 > 0))
    .sort((a, b) => roas(b) - roas(a));
  for (const c of receivers) {
    if (left <= 0.5) break;
    const add = Math.min(c.budget * PACE_RULES.maxStep, left);
    const to = r2(c.budget + add);
    changes.push({ id: c.id, name: c.name, from: c.budget, to, reason: be ? 'maakt winst en loopt tegen budget aan' : 'maakt zijn budget op' });
    left -= to - c.budget;
  }
  const unplaced = Math.max(0, Math.round(left));
  const note = !receivers.length
    ? (be ? 'Geen campagne maakt winst én loopt tegen zijn budget aan. Meer dagbudget zou niet besteed worden of naar verlies gaan.' : 'Geen campagne maakt zijn budget op. Meer dagbudget zou niet besteed worden.')
    : unplaced ? `${eur(unplaced)} per dag kan nergens zinvol heen` : '';
  return { ...base, direction: 'omhoog', changes, unplaced, note };
}
