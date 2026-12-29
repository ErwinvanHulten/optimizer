'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requirePlatformAdmin, WS_COOKIE } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';

const STATUSES = ['nieuw', 'actief', 'achterstand', 'opgezegd', 'geblokkeerd'];

// Werken in een andere omgeving: alleen voor beheerders
export async function switchWorkspace(fd: FormData) {
  await requirePlatformAdmin();
  const id = String(fd.get('id') || '');
  const { data } = await supabaseAdmin().from('workspaces').select('id').eq('id', id).maybeSingle();
  if (!data) redirect('/team/beheer?e=' + encodeURIComponent('Omgeving niet gevonden'));
  cookies().set(WS_COOKIE, id, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 12 });
  revalidatePath('/team', 'layout');
  redirect('/team');
}

// Status met de hand zetten. Vanaf fase B regelt Stripe dit automatisch.
export async function setWorkspaceStatus(fd: FormData) {
  await requirePlatformAdmin();
  const id = String(fd.get('id') || '');
  const status = String(fd.get('status') || '');
  if (!STATUSES.includes(status)) redirect('/team/beheer?e=' + encodeURIComponent('Onbekende status'));
  const sb = supabaseAdmin();
  const { data: ws } = await sb.from('workspaces').select('kind').eq('id', id).maybeSingle();
  if (!ws) redirect('/team/beheer?e=' + encodeURIComponent('Omgeving niet gevonden'));
  if (ws.kind === 'brandness') redirect('/team/beheer?e=' + encodeURIComponent('De omgeving van Brandness staat altijd aan'));
  await sb.from('workspaces').update({ status }).eq('id', id);
  revalidatePath('/team/beheer');
  redirect('/team/beheer?m=saved');
}
