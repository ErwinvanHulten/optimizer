import { redirect } from 'next/navigation';
import { cache } from 'react';
import { supabaseServer } from './supabase/server';

export type Profile = { id: string; email: string | null; naam: string | null; role: 'admin' | 'team' | 'client' };

export const getProfile = cache(async function getProfile(): Promise<Profile | null> {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data } = await sb.from('profiles').select('id,email,naam,role').eq('id', user.id).single();
  return (data as Profile) ?? null;
});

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
