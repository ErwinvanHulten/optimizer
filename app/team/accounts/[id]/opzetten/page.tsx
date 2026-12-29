import { supabaseServer } from '@/lib/supabase/server';
import { CampaignWizard } from '../write-ui';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export default async function Opzetten({ params }: { params: { id: string } }) {
  const sb = supabaseServer();
  const [{ data: profile }, { data: draft }] = await Promise.all([
    sb.from('account_profile').select('website').eq('account_id', params.id).maybeSingle(),
    sb.from('ad_drafts').select('id,content').eq('account_id', params.id).eq('kind', 'campaign').eq('status', 'concept').order('created_at', { ascending: false }).limit(1).maybeSingle()
  ]);
  return (
    <>
      <div>
        <h2 style={{ fontSize: 24 }}>Nieuwe zoekcampagne opzetten</h2>
        <p style={{ margin: '6px 0 0', color: 'var(--muted)', maxWidth: 760 }}>
          Voor accounts zonder campagnes, of om een nieuwe zoekcampagne toe te voegen. Claude stelt de structuur en teksten voor vanuit de website, jij keurt alles goed, en de Optimizer zet de campagne gepauzeerd klaar met de instellingen uit Basis op orde.
        </p>
      </div>
      <CampaignWizard accountId={params.id} hasProfile={!!profile?.website} existing={draft ? { id: draft.id, ...(draft.content as any) } : null} />
    </>
  );
}
