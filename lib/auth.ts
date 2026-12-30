import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { supabaseServer } from './supabase/server';
import { supabaseAdmin } from './supabase/admin';

// admin: beheerder van het platform, ziet alle omgevingen
// team: teamlid van Brandness, ziet de omgeving Brandness
// user: heeft zich zelf aangemeld, ziet alleen de eigen omgeving
// client: klant van Brandness, ziet alleen het portaal
export type Role = 'admin' | 'team' | 'client' | 'user';
export type Profile = { id: string; email: string | null; naam: string | null; role: Role };
export type Workspace = { id: string; naam: string; kind: 'brandness' | 'klant'; status: string; plan: string | null };

export const WS_COOKIE = 'opt_ws';

export const getProfile = cache(async function getProfile(): Promise<Profile | null> {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data } = await sb.from('profiles').select('id,email,naam,role').eq('id', user.id).single();
  return (data as Profile) ?? null;
});

export const isStaff = (p: Profile) => p.role === 'admin' || p.role === 'team';

// Iedereen die de app gebruikt, behalve portaalklanten
export async function requireTeam(): Promise<Profile> {
  const p = await getProfile();
  if (!p) redirect('/login');
  if (p.role === 'client') redirect('/portal');
  return p;
}

export async function requireUser(): Promise<Profile> {
  const p = await getProfile();
  if (!p) redirect('/login');
  return p;
}

// Alleen Brandness: bibliotheek, noodstop, Google koppeling van het MCC
export async function requireStaff(): Promise<Profile> {
  const p = await requireTeam();
  if (!isStaff(p)) redirect('/team');
  return p;
}

export async function requirePlatformAdmin(): Promise<Profile> {
  const p = await requireTeam();
  if (p.role !== 'admin') redirect('/team');
  return p;
}

// De omgeving waarin iemand nu werkt. Beheerders kiezen er een via de beheerpagina.
export const currentWorkspace = cache(async function currentWorkspace(): Promise<Workspace | null> {
  const p = await getProfile();
  if (!p) return null;
  const sb = supabaseAdmin();
  const cols = 'id,naam,kind,status,plan';
  if (p.role === 'admin') {
    const chosen = cookies().get(WS_COOKIE)?.value;
    if (chosen) {
      const { data } = await sb.from('workspaces').select(cols).eq('id', chosen).maybeSingle();
      if (data) return data as Workspace;
    }
  }
  const { data: mem } = await sb.from('workspace_members').select('workspace_id,created_at').eq('user_id', p.id).order('created_at').limit(1);
  const wsId = mem?.[0]?.workspace_id;
  if (wsId) {
    const { data } = await sb.from('workspaces').select(cols).eq('id', wsId).maybeSingle();
    if (data) return data as Workspace;
  }
  if (p.role === 'admin') {
    const { data } = await sb.from('workspaces').select(cols).eq('kind', 'brandness').limit(1).maybeSingle();
    return (data as Workspace) ?? null;
  }
  return null;
});

// Een omgeving van een klant kan pas aan de slag met een actief abonnement
export const usable = (ws: Workspace | null) => !!ws && (ws.kind === 'brandness' || ['actief', 'achterstand'].includes(ws.status));

// Mag deze gebruiker dit account wijzigen? Voor elke actie die met de beheersleutel werkt.
export async function canEditAccount(p: Profile, accountId: string): Promise<boolean> {
  if (!accountId) return false;
  if (p.role === 'client') return false;
  const sb = supabaseAdmin();
  const { data: acc } = await sb.from('accounts').select('workspace_id').eq('id', accountId).maybeSingle();
  if (!acc) return false;
  if (p.role === 'admin') return true;
  const { data: m } = await sb.from('workspace_members').select('user_id').eq('workspace_id', acc.workspace_id).eq('user_id', p.id).maybeSingle();
  return !!m;
}

export class AccessError extends Error {}

export async function requireAccount(accountId: string): Promise<Profile> {
  const p = await requireTeam();
  if (!(await canEditAccount(p, accountId))) throw new AccessError('Geen toegang tot dit account');
  return p;
}

// Hoort deze kaart of logregel echt bij dit account?
export async function assertBelongs(table: 'action_cards' | 'changelog', id: string, accountId: string) {
  const { data } = await supabaseAdmin().from(table).select('account_id').eq('id', id).maybeSingle();
  if (!data || data.account_id !== accountId) throw new AccessError('Geen toegang tot dit onderdeel');
}

// Eigenaar van een klantomgeving (of beheerder). Voor betalen en het abonnement.
export async function requireOwner(): Promise<{ p: Profile; ws: Workspace }> {
  const p = await requireTeam();
  const ws = await currentWorkspace();
  if (!ws || ws.kind !== 'klant') redirect('/team');
  if (p.role !== 'admin') {
    const { data } = await supabaseAdmin().from('workspace_members').select('role').eq('workspace_id', ws.id).eq('user_id', p.id).maybeSingle();
    if (data?.role !== 'owner') redirect('/team');
  }
  return { p, ws };
}
