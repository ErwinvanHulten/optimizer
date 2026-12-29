import Link from 'next/link';
import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import { siteUrl } from '@/lib/site-url';
import { AuthCard } from '../auth-card';

async function requestReset(fd: FormData) {
  'use server';
  const email = String(fd.get('email') || '').trim().toLowerCase();
  if (email) await supabaseServer().auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl()}/auth/callback?next=/wachtwoord/nieuw` });
  redirect('/wachtwoord?m=sent');
}

export default function Wachtwoord({ searchParams }: { searchParams: { m?: string } }) {
  return (
    <AuthCard title="Wachtwoord vergeten">
      {searchParams.m === 'sent'
        ? <p>Als dit e-mailadres bij ons bekend is, ontvang je binnen een paar minuten een mail met een link om een nieuw wachtwoord te kiezen.</p>
        : (
          <form action={requestReset} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p>Vul je e-mailadres in. Je krijgt een mail met een link om een nieuw wachtwoord te kiezen.</p>
            <div className="field"><label htmlFor="email">E-mailadres</label><input id="email" name="email" type="email" required autoComplete="email" /></div>
            <button className="btn navy" type="submit">Stuur de link</button>
          </form>
        )}
      <Link href="/login">Terug naar inloggen</Link>
    </AuthCard>
  );
}
