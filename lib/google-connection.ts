import { supabaseAdmin } from './supabase/admin';
import { encrypt, decrypt } from './crypto';

export type ConnectionStatus = { connected: boolean; email: string | null; connected_at: string | null; last_error: string | null; source: 'app' | 'env' | 'none' };

let cached: string | null = null;

const myClient = () => process.env.GOOGLE_ADS_CLIENT_ID?.trim() || '';

export class ClientMismatchError extends Error {}

// Hoort de opgeslagen koppeling bij een andere OAuth client dan deze deployment gebruikt?
// Dan is dit een oude of extra deployment: die mag niets doen.
export async function clientMismatch(): Promise<boolean> {
  const { data } = await supabaseAdmin().from('google_connection').select('client_id,refresh_token_enc').eq('id', 1).maybeSingle();
  return !!(data?.refresh_token_enc && data.client_id && myClient() && data.client_id !== myClient());
}

export async function getRefreshToken(): Promise<string> {
  if (cached) return cached;
  const { data } = await supabaseAdmin().from('google_connection').select('refresh_token_enc,client_id').eq('id', 1).maybeSingle();
  if (data?.refresh_token_enc) {
    if (data.client_id && myClient() && data.client_id !== myClient()) {
      throw new ClientMismatchError('Deze deployment gebruikt een andere Google client dan de koppeling en doet daarom niets.');
    }
    try { cached = decrypt(data.refresh_token_enc); return cached; }
    catch { throw new Error('De Google koppeling kon niet worden gelezen. Koppel Google Ads opnieuw via Instellingen.'); }
  }
  // Alleen als er nog nooit in de app is gekoppeld: de oude sleutel uit Vercel
  const env = process.env.GOOGLE_ADS_REFRESH_TOKEN?.trim();
  if (env) { cached = env; return env; }
  throw new Error('Google Ads is nog niet gekoppeld. Ga naar Instellingen en klik op Koppel Google Ads.');
}

export async function saveRefreshToken(token: string, email: string | null, userId: string) {
  cached = null;
  await supabaseAdmin().from('google_connection').upsert({
    id: 1, refresh_token_enc: encrypt(token), email, connected_by: userId, client_id: myClient() || null,
    connected_at: new Date().toISOString(), last_error: null, last_error_at: null
  });
}

export function clearTokenCache() { cached = null; }

export async function recordAuthError(msg: string) {
  if (/invalid_request/i.test(msg)) { cached = null; return; }
  // Een deployment met een andere client mag de koppeling nooit als verbroken markeren
  if (await clientMismatch()) return;
  if (!/invalid_grant|unauthorized_client|invalid_client|refresh token|not connected|nog niet gekoppeld/i.test(msg)) return;
  cached = null;
  await supabaseAdmin().from('google_connection').update({ last_error: msg.slice(0, 300), last_error_at: new Date().toISOString() }).eq('id', 1);
}

export async function getStatus(): Promise<ConnectionStatus> {
  const { data } = await supabaseAdmin().from('google_connection').select('email,connected_at,last_error').eq('id', 1).maybeSingle();
  if (data) return { connected: !data.last_error, email: data.email, connected_at: data.connected_at, last_error: data.last_error, source: 'app' };
  if (process.env.GOOGLE_ADS_REFRESH_TOKEN?.trim()) return { connected: true, email: null, connected_at: null, last_error: null, source: 'env' };
  return { connected: false, email: null, connected_at: null, last_error: null, source: 'none' };
}
