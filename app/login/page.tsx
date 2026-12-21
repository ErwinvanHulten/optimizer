import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import { Logo, APP_NAME } from '../components';

async function signIn(formData: FormData) {
  'use server';
  const sb = supabaseServer();
  const { error } = await sb.auth.signInWithPassword({
    email: String(formData.get('email') || ''),
    password: String(formData.get('password') || '')
  });
  if (error) redirect('/login?e=1');
  redirect('/');
}

export default function Login({ searchParams }: { searchParams: { e?: string } }) {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <form action={signIn} className="card" style={{ width: '100%', maxWidth: 400, padding: 32, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="row" style={{ gap: 10 }}><Logo dark /><span className="badge-app" style={{ marginLeft: 0 }}>{APP_NAME}</span></div>
        <h1 style={{ fontSize: 24 }}>Inloggen</h1>
        {searchParams.e && <div className="alert err">E-mail of wachtwoord klopt niet.</div>}
        <div className="field"><label htmlFor="email">E-mailadres</label><input id="email" name="email" type="email" required autoComplete="email" /></div>
        <div className="field"><label htmlFor="password">Wachtwoord</label><input id="password" name="password" type="password" required autoComplete="current-password" /></div>
        <button className="btn navy" type="submit">Inloggen</button>
      </form>
    </main>
  );
}
