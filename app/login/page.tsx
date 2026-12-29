import Link from 'next/link';
import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import { AuthCard } from '../auth-card';

async function signIn(formData: FormData) {
  'use server';
  const sb = supabaseServer();
  const { error } = await sb.auth.signInWithPassword({
    email: String(formData.get('email') || '').trim(),
    password: String(formData.get('password') || '')
  });
  if (error) redirect(`/login?e=${/confirm/i.test(error.message) ? 'confirm' : '1'}`);
  redirect('/');
}

const MSG: Record<string, string> = {
  confirmed: 'Je e-mailadres is bevestigd. Log in om verder te gaan.',
  reset: 'Je wachtwoord is aangepast. Log in met je nieuwe wachtwoord.'
};

export default function Login({ searchParams }: { searchParams: { e?: string; m?: string } }) {
  return (
    <AuthCard title="Inloggen">
      <form action={signIn} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {searchParams.m && MSG[searchParams.m] && <div className="alert ok">{MSG[searchParams.m]}</div>}
        {searchParams.e === 'confirm' && <div className="alert err">Bevestig eerst je e-mailadres via de link in de mail die we je stuurden.</div>}
        {searchParams.e === '1' && <div className="alert err">E-mail of wachtwoord klopt niet.</div>}
        {searchParams.e === 'link' && <div className="alert err">Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.</div>}
        <div className="field"><label htmlFor="email">E-mailadres</label><input id="email" name="email" type="email" required autoComplete="email" /></div>
        <div className="field"><label htmlFor="password">Wachtwoord</label><input id="password" name="password" type="password" required autoComplete="current-password" /></div>
        <button className="btn navy" type="submit">Inloggen</button>
      </form>
      <div className="row" style={{ justifyContent: 'space-between', fontSize: 14 }}>
        <Link href="/wachtwoord">Wachtwoord vergeten?</Link>
        <Link href="/signup">Account aanmaken</Link>
      </div>
    </AuthCard>
  );
}
