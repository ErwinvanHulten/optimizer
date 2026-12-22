import { NextResponse, type NextRequest } from 'next/server';
import { getProfile } from '@/lib/auth';
import { redirectUri } from '@/lib/oauth';
import { saveRefreshToken } from '@/lib/google-connection';

export const dynamic = 'force-dynamic';

const back = (req: NextRequest, q: string) => {
  const res = NextResponse.redirect(new URL('/team/instellingen?' + q, req.url));
  res.cookies.delete('g_oauth_state');
  return res;
};

export async function GET(req: NextRequest) {
  const p = await getProfile();
  if (!p || p.role !== 'admin') return back(req, 'e=' + encodeURIComponent('Alleen een admin kan Google Ads koppelen.'));
  const url = req.nextUrl;
  if (url.searchParams.get('error')) return back(req, 'e=' + encodeURIComponent('Google gaf geen toestemming: ' + url.searchParams.get('error')));
  const state = url.searchParams.get('state');
  if (!state || state !== req.cookies.get('g_oauth_state')?.value) return back(req, 'e=' + encodeURIComponent('Koppeling verlopen of ongeldig. Probeer het opnieuw.'));

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: url.searchParams.get('code') || '',
      client_id: (process.env.GOOGLE_ADS_CLIENT_ID || '').trim().replace(/^["']|["']$/g, ''),
      client_secret: (process.env.GOOGLE_ADS_CLIENT_SECRET || '').trim().replace(/^["']|["']$/g, ''),
      redirect_uri: redirectUri(url.origin),
      grant_type: 'authorization_code'
    })
  });
  const data = await tokenRes.json();
  if (!tokenRes.ok) return back(req, 'e=' + encodeURIComponent('Google: ' + (data.error_description || data.error || 'onbekende fout')));
  if (!data.refresh_token) return back(req, 'e=' + encodeURIComponent('Google gaf geen refresh token terug. Trek de toegang in via myaccount.google.com/permissions en probeer opnieuw.'));

  let email: string | null = null;
  try {
    const payload = JSON.parse(Buffer.from(String(data.id_token).split('.')[1], 'base64url').toString('utf8'));
    email = payload.email ?? null;
  } catch { /* geen e-mail, niet erg */ }

  await saveRefreshToken(data.refresh_token, email, p.id);
  return back(req, 'm=connected');
}
