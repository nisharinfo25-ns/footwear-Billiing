import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServerClient } from "@supabase/ssr";
import { queryOne, query } from "@/lib/db";
import { isSupabaseConfigured, SESSION_COOKIE, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { signLocalSession } from "@/lib/auth/jwt";
import { verifyPassword } from "@/lib/auth/secret";

const bodySchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

type CookieToSet = { name: string; value: string; options?: Record<string, unknown> };

function applyCookies(response: NextResponse, cookies: CookieToSet[]) {
  for (const cookie of cookies) {
    response.cookies.set(cookie.name, cookie.value, cookie.options as any);
  }
}

export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter a valid email address and password." }, { status: 400 });
    }

    const email = parsed.data.email.toLowerCase();
    const password = parsed.data.password;

    if (isSupabaseConfigured()) {
      const pendingCookies: CookieToSet[] = [];
      const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll: (items) => {
            pendingCookies.push(...items);
          },
        },
      });

      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.user) {
        const msg = error?.message ?? "Incorrect email or password.";
        if (/email not confirmed/i.test(msg)) {
          return NextResponse.json(
            {
              error:
                "Email is not confirmed. Open Supabase Dashboard -> Authentication -> Users, confirm this user, and sign in again.",
            },
            { status: 401 },
          );
        }
        if (/invalid login credentials/i.test(msg)) {
          return NextResponse.json({ error: "Incorrect email or password." }, { status: 401 });
        }
        return NextResponse.json({ error: msg }, { status: 401 });
      }

      let { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("id, active, company_id, full_name")
        .eq("id", data.user.id)
        .limit(1)
        .maybeSingle();

      if (profileError) {
        await supabase.auth.signOut();
        const hint = /PGRST205|does not exist|schema cache/i.test(profileError.message)
          ? "Database tables are missing. Run supabase-schema.sql in the Supabase SQL Editor."
          : profileError.message;
        return NextResponse.json({ error: hint }, { status: 500 });
      }

      if (!profile) {
        const { data: ensured, error: ensureErr } = await supabase.rpc("rpc_ensure_user_profile");
        if (ensureErr) {
          await supabase.auth.signOut();
          return NextResponse.json(
            {
              error:
                "Authenticated in Supabase, but no billing profile exists yet. Run the latest supabase-schema.sql in the Supabase SQL Editor (or link your profile row).",
            },
            { status: 403 },
          );
        }
        if (ensured?.ok) {
          const retry = await supabase
            .from("profiles")
            .select("id, active, company_id, full_name")
            .eq("id", data.user.id)
            .limit(1)
            .maybeSingle();
          profile = retry.data;
          profileError = retry.error;
        }
      }

      if (profileError || !profile) {
        await supabase.auth.signOut();
        return NextResponse.json(
          {
            error:
              "This login is not linked to a billing profile. Run the administrator profile SQL in the Supabase SQL Editor.",
          },
          { status: 403 },
        );
      }

      if (!profile.active) {
        await supabase.auth.signOut();
        return NextResponse.json(
          { error: "This account has been deactivated. Contact your administrator." },
          { status: 403 },
        );
      }

      await supabase
        .from("profiles")
        .update({ last_login_at: new Date().toISOString() })
        .eq("id", profile.id);

      const response = NextResponse.json({ ok: true, name: profile.full_name });
      applyCookies(response, pendingCookies);
      return response;
    }

    const profile = await queryOne<{
      id: string;
      email: string;
      full_name: string;
      active: boolean;
      password_hash: string | null;
    }>(
      `select id, email, full_name, active, password_hash from profiles where lower(email) = $1 limit 1`,
      [email],
    );

    if (!profile || !verifyPassword(password, profile.password_hash)) {
      return NextResponse.json({ error: "Incorrect email or password." }, { status: 401 });
    }
    if (!profile.active) {
      return NextResponse.json(
        { error: "This account has been deactivated. Contact your administrator." },
        { status: 403 },
      );
    }

    const token = await signLocalSession(profile.id);
    await query(`update profiles set last_login_at = now() where id = $1`, [profile.id]);
    const response = NextResponse.json({ ok: true, name: profile.full_name });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  } catch (err) {
    console.error("[auth/login] unexpected error", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication service error. Please try again." },
      { status: 500 },
    );
  }
}
