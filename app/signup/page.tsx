import Link from 'next/link';
import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import { siteUrl, TERMS_URL, PRIVACY_URL } from '@/lib/site-url';
import { AuthCard } from '../auth-card';

async function signUp(fd: FormData) {
  'use server';
  const email = String(fd.get('email') || '').trim().toLowerCase();
  const password = String(fd.get('password') || '');
  const naam = String(fd.get('naam') || '').trim().slice(0, 80);
  const bedrijf = String(fd.get('bedrijf') || '').trim().slice(0, 80);
  const back = (e: string) => redirect('/signup?e=' + encodeURIComponent(e));
  if (!email || !naam || !bedrijf) back('Vul alle velden in.');
  if (password.length < 10) back('Kies een wachtwoord van minimaal 10 tekens.');
  if (fd.get('terms') !== 'on') back('Ga akkoord met de voorwaarden en de privacyverklaring om verder te gaan.');
  const { error } = await supabaseServer().auth.signUp({
    email, password,
    options: {
      emailRedirectTo: `${siteUrl()}/auth/callback?next=/start`,
      data: { signup: 'self', naam, bedrijf, terms: 'yes' }
    }
  });
  if (error) back(/rate|limit/i.test(error.message) ? 'Er zijn te veel aanmeldingen tegelijk. Probeer het over een paar minuten opnieuw.' : 'Aanmelden lukte niet. Controleer je gegevens en probeer het opnieuw.');
  // Ook bij een bestaand e-mailadres dezelfde melding, zodat niemand kan nagaan wie al een account heeft
  redirect('/signup?m=check');
}

export default function Signup({ searchParams }: { searchParams: { e?: string; m?: string } }) {
  if (searchParams.m === 'check') {
    return (
      <AuthCard title="Bevestig je e-mailadres">
        <p>We hebben je een mail gestuurd met een link. Klik daarop om je account te activeren. Zie je niets? Kijk ook even in je spam.</p>
        <Link href="/login">Naar inloggen</Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Account aanmaken">
      <form action={signUp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {searchParams.e && <div className="alert err">{searchParams.e}</div>}
        <div className="field"><label htmlFor="naam">Je naam</label><input id="naam" name="naam" required autoComplete="name" /></div>
        <div className="field"><label htmlFor="bedrijf">Bedrijfsnaam</label><input id="bedrijf" name="bedrijf" required autoComplete="organization" /></div>
        <div className="field"><label htmlFor="email">Zakelijk e-mailadres</label><input id="email" name="email" type="email" required autoComplete="email" /></div>
        <div className="field"><label htmlFor="password">Wachtwoord</label><input id="password" name="password" type="password" required minLength={10} autoComplete="new-password" /><span className="small">Minimaal 10 tekens</span></div>
        <label className="row" style={{ gap: 10, alignItems: 'flex-start', fontSize: 14 }}>
          <input type="checkbox" name="terms" required style={{ marginTop: 3 }} />
          <span>Ik ga akkoord met de <a href={TERMS_URL} target="_blank" rel="noreferrer">algemene voorwaarden</a> en de <a href={PRIVACY_URL} target="_blank" rel="noreferrer">privacyverklaring</a>.</span>
        </label>
        <button className="btn navy" type="submit">Account aanmaken</button>
      </form>
      <div style={{ fontSize: 14 }}>Heb je al een account? <Link href="/login">Inloggen</Link></div>
    </AuthCard>
  );
}
