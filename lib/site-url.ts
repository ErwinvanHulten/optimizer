import { headers } from 'next/headers';

// Het publieke adres van de app, voor links in mails
export function siteUrl(): string {
  const env = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (env) return env.replace(/\/$/, '');
  const h = headers();
  return `${h.get('x-forwarded-proto') || 'https'}://${h.get('x-forwarded-host') || h.get('host')}`;
}

export const TERMS_URL = process.env.NEXT_PUBLIC_TERMS_URL || 'https://brandness.nl/algemene-voorwaarden';
export const PRIVACY_URL = process.env.NEXT_PUBLIC_PRIVACY_URL || 'https://brandness.nl/privacyverklaring';
