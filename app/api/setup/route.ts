import "server-only";
import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServerClient } from "@supabase/ssr";
import { query, queryOne, transaction } from "@/lib/db";
import { hashPassword } from "@/lib/auth/secret";
import { signLocalSession } from "@/lib/auth/jwt";
import { SESSION_COOKIE, isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { hasAnyAccounts } from "@/lib/auth/session";
import { INDIAN_STATES } from "@/lib/constants";
import { financialYearFor } from "@/lib/dates";

const setupSchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  adminName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  password: z.string().min(8).max(200),
  gstin: z.string().trim().max(20).optional().default(""),
  pan: z.string().trim().max(15).optional().default(""),
  phone: z.string().trim().max(30).optional().default(""),
  address: z.string().trim().max(300).optional().default(""),
  city: z.string().trim().max(100).optional().default(""),
  stateCode: z.string().trim().default("33"),
  pin: z.string().trim().max(10).optional().default(""),
  invoicePrefix: z.string().trim().max(12).optional().default("INV"),
  startNumber: z.coerce.number().int().min(1).max(999999).optional().default(1),
  financialYear: z.string().trim().max(9).optional().default(""),
  loadDemo: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const parsed = setupSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Please check the setup details." },
      { status: 400 },
    );
  }
  const data = parsed.data;
  const email = data.email.toLowerCase();
  const state = INDIAN_STATES.find((s) => s.code === data.stateCode);
  if (!state) return NextResponse.json({ error: "Select a valid Indian state." }, { status: 400 });

  if (await hasAnyAccounts()) {
    return NextResponse.json({ error: "Setup has already been completed. Please sign in." }, { status: 403 });
  }

  const financialYear = data.financialYear || financialYearFor();
  const prefix = data.invoicePrefix || "INV";
  const companyId = crypto.randomUUID();
  let createdAuthUserId: string | null = null;

  if (isSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        {
          error:
            "Public registration is disabled. Create your first administrator account in the Supabase Dashboard (Authentication -> Users), then insert your company and profile in the SQL Editor (see README.md).",
        },
        { status: 501 },
      );
    }

    try {
      const { error: compErr } = await admin.from("companies").insert({
        id: companyId,
        name: data.companyName,
        is_demo: data.loadDemo,
      });
      if (compErr) throw new Error(compErr.message);

      const { error: setErr } = await admin.from("company_settings").insert({
        company_id: companyId,
        address_line1: data.address || null,
        city: data.city || null,
        state: state.name,
        state_code: state.code,
        pin_code: data.pin || null,
        gstin: data.gstin || null,
        pan: data.pan || null,
        phone: data.phone || null,
        email,
        invoice_prefix: prefix,
        invoice_start_number: data.startNumber,
        financial_year: financialYear,
      });
      if (setErr) throw new Error(setErr.message);

      const { error: seqErr } = await admin.from("invoice_sequences").insert({
        company_id: companyId,
        financial_year: financialYear,
        prefix,
        next_number: data.startNumber,
      });
      if (seqErr) throw new Error(seqErr.message);

      await admin.rpc("seed_company_defaults", { p_company_id: companyId });
      if (data.loadDemo) {
        await admin.rpc("seed_company_demo", { p_company_id: companyId });
      }

      const { data: created, error: authErr } = await admin.auth.admin.createUser({
        email,
        password: data.password,
        email_confirm: true,
        user_metadata: { full_name: data.adminName },
      });
      if (authErr || !created.user) {
        throw new Error(authErr?.message ?? "Could not create the administrator login.");
      }
      createdAuthUserId = created.user.id;

      const { error: profErr } = await admin.from("profiles").insert({
        id: created.user.id,
        company_id: companyId,
        email,
        full_name: data.adminName,
        role: "admin",
        active: true,
      });
      if (profErr) throw new Error(profErr.message);

      await admin.from("audit_logs").insert({
        company_id: companyId,
        actor_id: created.user.id,
        actor_name: data.adminName,
        action: "company.setup",
        entity_type: "company",
        entity_id: companyId,
        details: { demo: data.loadDemo },
      });

      const response = NextResponse.json({ ok: true, autoLogin: true });
      const pending: Array<{ name: string; value: string; options?: Record<string, unknown> }> = [];
      const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll: (items) => {
            pending.push(...items);
          },
        },
      });
      const { error } = await supabase.auth.signInWithPassword({ email, password: data.password });
      if (!error) {
        for (const cookie of pending) response.cookies.set(cookie.name, cookie.value, cookie.options as any);
      }
      return response;
    } catch (err) {
      await admin.from("companies").delete().eq("id", companyId);
      if (createdAuthUserId) {
        await admin.auth.admin.deleteUser(createdAuthUserId).catch(() => undefined);
      }
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Setup failed. Please try again." },
        { status: 500 },
      );
    }
  }

  // Local PGlite fallback
  const accountCount = await queryOne<{ count: number | string }>(`select count(*)::int as count from profiles`);
  if (Number(accountCount?.count ?? 0) > 0) {
    return NextResponse.json({ error: "Setup has already been completed. Please sign in." }, { status: 403 });
  }

  try {
    await transaction(async (tx) => {
      await tx.query(`delete from public.companies where not exists (select 1 from public.profiles p where p.company_id = companies.id)`);

      await tx.query(`insert into public.companies (id, name, is_demo) values ($1,$2,$3)`, [
        companyId,
        data.companyName,
        data.loadDemo,
      ]);
      await tx.query(
        `insert into public.company_settings
          (company_id, address_line1, city, state, state_code, pin_code, gstin, pan, phone, email,
           invoice_prefix, invoice_start_number, financial_year)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          companyId,
          data.address || null,
          data.city || null,
          state.name,
          state.code,
          data.pin || null,
          data.gstin || null,
          data.pan || null,
          data.phone || null,
          email,
          prefix,
          data.startNumber,
          financialYear,
        ],
      );
      await tx.query(
        `insert into public.invoice_sequences (company_id, financial_year, prefix, next_number)
         values ($1,$2,$3,$4)`,
        [companyId, financialYear, prefix, data.startNumber],
      );
      await tx.query(`select public.seed_company_defaults($1)`, [companyId]);
      if (data.loadDemo) {
        await tx.query(`select public.seed_company_demo($1)`, [companyId]);
      }

      const userId = crypto.randomUUID();
      createdAuthUserId = userId;
      await tx.query(`insert into auth.users (id, email) values ($1,$2)`, [userId, email]);
      await tx.query(
        `insert into public.profiles (id, company_id, email, full_name, role, active, password_hash)
         values ($1,$2,$3,$4,'admin',true,$5)`,
        [userId, companyId, email, data.adminName, hashPassword(data.password)],
      );
    });

    await query(
      `insert into public.audit_logs (company_id, actor_name, action, entity_type, entity_id, details)
       values ($1,$2,'company.setup','company',$1,$3::jsonb)`,
      [companyId, data.adminName, JSON.stringify({ demo: data.loadDemo })],
    );

    const token = await signLocalSession(createdAuthUserId!);
    const response = NextResponse.json({ ok: true, autoLogin: true });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  } catch (err) {
    console.error("[setup] failed", err);
    try {
      await query(`delete from public.companies where id = $1`, [companyId]);
    } catch {
      /* ignore */
    }
    if (createdAuthUserId) {
      try {
        await query(`delete from auth.users where id = $1`, [createdAuthUserId]);
      } catch {
        /* ignore */
      }
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Setup failed. Please try again." },
      { status: 500 },
    );
  }
}
