import { createClient } from '@supabase/supabase-js';

// Service role: alleen server side gebruiken (cron, pipeline, server actions na rolcheck).
export function supabaseAdmin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}
