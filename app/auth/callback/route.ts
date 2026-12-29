import { NextResponse, type NextRequest } from 'next/server';
import { supabaseServer } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Link uit de bevestigingsmail of de wachtwoordmail: code inwisselen voor een sessie
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const code = url.searchParams.get('code');
  const nextRaw = url.searchParams.get('next') || '/';
  const next = nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : '/';
  if (!code) return NextResponse.redirect(new URL('/login?e=link', req.url));
  const { error } = await supabaseServer().auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL('/login?e=link', req.url));
  return NextResponse.redirect(new URL(next, req.url));
}
