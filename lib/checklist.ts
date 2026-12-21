// Maandelijkse checklist: alles wat de API niet (volledig) kan controleren.
export type ChecklistItem = { key: string; label: string; hint: string; sop?: string };

export const CHECKLIST: ChecklistItem[] = [
  { key: 'auto_assets', label: 'Automatische assets op accountniveau uit', hint: 'Assets > Koppelingen > Automatische assets op accountniveau. Alles uit behalve winkelreviews en langere koppen.', sop: 'Automated Assets Control Guidelines' },
  { key: 'auto_apply', label: 'Automatisch toepassen van aanbevelingen uit', hint: 'Aanbevelingen > Automatisch toepassen. Alleen geoptimaliseerde advertentierotatie mag aan.', sop: 'Google Recommendations Management Guidelines' },
  { key: 'change_history', label: 'Wijzigingsgeschiedenis nagelopen', hint: 'Filter op bron "Automatisch toegepaste aanbeveling" en "Systeem". Draai terug wat niet in de strategie past.' },
  { key: 'recommendations', label: 'Aanbevelingenpagina beoordeeld', hint: 'Negeer wat niet past, pas toe wat wel past.' },
  { key: 'ai_max_brand', label: 'AI Max: merkinstelling en URL uitsluitingen gecontroleerd', hint: 'Merkzoekopdrachten op "unbranded only" of gecontroleerd, nooit op alle relevante zoekopdrachten.' },
  { key: 'pmax_placements', label: 'PMax plaatsingen nagelopen', hint: 'Inzichten > Waar advertenties werden getoond. Slechte domeinen en kanalen naar de uitsluitingslijst op accountniveau.' },
  { key: 'conversion_goals', label: 'Conversiedoelen en tracking vergeleken met de backend', hint: 'Google Ads conversies en omzet naast de webshop of CRM. Meer dan 20% verschil is een probleem.' },
  { key: 'landing_pages', label: 'Landingspagina\'s werken en laden snel', hint: 'Steekproef op de pagina\'s met de meeste kosten.' }
];

export const currentPeriod = () => {
  const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date()) + 'T12:00:00Z');
  return d.toISOString().slice(0, 7);
};
