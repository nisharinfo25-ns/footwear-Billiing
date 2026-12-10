import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isSupabaseConfigured, SESSION_COOKIE, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";

export async function POST(request: NextRequest) {
  const pendingCookies: Array<{ name: string; value: string; options?: Record<string, unknown> }> = [];

  if (isSupabaseConfigured()) {
    const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items) => {
          pendingCookies.push(...items);
        },
      },
    });
    await supabase.auth.signOut();
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  for (const cookie of pendingCookies) {
    response.cookies.set(cookie.name, cookie.value, cookie.options as any);
  }
  return response;
}
