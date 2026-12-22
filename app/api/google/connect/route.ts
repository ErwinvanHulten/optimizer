import { NextResponse, type NextRequest } from 'next/server';
import { randomBytes } from 'crypto';
import { getProfile } from '@/lib/auth';
import { ADWORDS_SCOPE, redirectUri } from '@/lib/oauth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const p = await getProfile();
  if (!p || p.role !== 'admin') return NextResponse.redirect(new URL('/team/instellingen?e=' + encodeURIComponent('Alleen een admin kan Google Ads koppelen.'), req.url));
  const state = randomBytes(24).toString('hex');
  const params = new URLSearchParams({
    client_id: (process.env.GOOGLE_ADS_CLIENT_ID || '').trim().replace(/^["']|["']$/g, ''),
    redirect_uri: redirectUri(req.nextUrl.origin),
    response_type: 'code',
    scope: `${ADWORDS_SCOPE} openid email`,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state
  });
  const res = NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  res.cookies.set('g_oauth_state', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600 });
  return res;
}
