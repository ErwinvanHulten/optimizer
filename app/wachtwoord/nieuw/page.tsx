import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import { AuthCard } from '../../auth-card';

async function setPassword(fd: FormData) {
  'use server';
  const password = String(fd.get('password') || '');
  if (password.length < 10) redirect('/wachtwoord/nieuw?e=kort');
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect('/login?e=link');
  const { error } = await sb.auth.updateUser({ password });
  if (error) redirect('/wachtwoord/nieuw?e=fout');
  await sb.auth.signOut();
  redirect('/login?m=reset');
}

export default async function NieuwWachtwoord({ searchParams }: { searchParams: { e?: string } }) {
  const { data: { user } } = await supabaseServer().auth.getUser();
  if (!user) redirect('/login?e=link');
  return (
    <AuthCard title="Nieuw wachtwoord">
      <form action={setPassword} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {searchParams.e === 'kort' && <div className="alert err">Kies een wachtwoord van minimaal 10 tekens.</div>}
        {searchParams.e === 'fout' && <div className="alert err">Opslaan lukte niet. Probeer het opnieuw of vraag een nieuwe link aan.</div>}
        <div className="field"><label htmlFor="password">Nieuw wachtwoord</label><input id="password" name="password" type="password" required minLength={10} autoComplete="new-password" /></div>
        <button className="btn navy" type="submit">Opslaan</button>
      </form>
    </AuthCard>
  );
}
