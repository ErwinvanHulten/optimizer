export const ADWORDS_SCOPE = 'https://www.googleapis.com/auth/adwords';

export function redirectUri(origin: string) {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || origin).replace(/\/$/, '');
  return `${base}/api/google/callback`;
}
