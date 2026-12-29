import { supabaseAdmin } from './supabase/admin';

// Omgevingen waarvoor de motor mag draaien: Brandness altijd, klanten alleen met een lopend abonnement
export async function usableWorkspaceIds(): Promise<string[]> {
  const { data } = await supabaseAdmin().from('workspaces').select('id,kind,status');
  return (data ?? []).filter((w) => w.kind === 'brandness' || ['actief', 'achterstand'].includes(w.status)).map((w) => w.id);
}
