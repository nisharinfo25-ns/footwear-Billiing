import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { queryOne, query } from "@/lib/db";
import { isSupabaseConfigured, SESSION_COOKIE } from "@/lib/supabase/config";
import { createSupabaseAnonClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { verifyLocalSession } from "@/lib/auth/jwt";
import type { CompanySettings, Session } from "@/lib/types";

function fallbackSettings(companyId: string): CompanySettings {
  return {
    company_id: companyId,
    logo_url: null,
    signature_url: null,
    address_line1: null,
    address_line2: null,
    city: null,
    state: "Tamil Nadu",
    state_code: "33",
    pin_code: null,
    gstin: null,
    pan: null,
    phone: null,
    email: null,
    bank_name: null,
    bank_account_no: null,
    ifsc_code: null,
    branch_name: null,
    invoice_prefix: "INV",
    invoice_start_number: 1,
    financial_year: "2026-27",
    terms: "Goods once sold will not be taken back.",
    print_preferences: {
      paper_size: "A4",
      show_logo: true,
      show_bank: true,
      show_signature: true,
      show_terms: true,
      show_transport: true,
      copies: 1,
    },
    units: { pairs: "pairs", box: "box", carton: "carton", box_factor: 12, carton_factor: 120 },
    track_stock: true,
    allow_negative_stock: true,
    low_stock_threshold: 6,
    eway_mode: "demo",
    invoice_notes: null,
  };
}

function resolveSoftwareDisplayName(
  companyName: string | null | undefined,
  settings: Partial<CompanySettings> | null | undefined,
): string {
  const explicit =
    settings?.software_display_name ||
    settings?.print_preferences?.software_display_name ||
    "";
  const cleaned = String(explicit).trim();
  if (cleaned) return cleaned;
  const fallback = String(companyName ?? "").trim();
  if (fallback && fallback !== "Not configured") return fallback;
  return "Footwear Billing Software";
}

export const getSession = cache(async (): Promise<Session | null> => {
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) return null;

      let { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("id, email, full_name, role, company_id, active, company:companies!inner(id, name, is_demo, active, company_settings(*))")
        .eq("id", authData.user.id)
        .eq("companies.active", true)
        .limit(1)
        .maybeSingle();

      if (!profile && !profileError) {
        const { data: ensured } = await supabase.rpc("rpc_ensure_user_profile");
        if (ensured?.ok) {
          const retry = await supabase
            .from("profiles")
            .select("id, email, full_name, role, company_id, active, company:companies!inner(id, name, is_demo, active, company_settings(*))")
            .eq("id", authData.user.id)
            .eq("companies.active", true)
            .limit(1)
            .maybeSingle();
          profile = retry.data;
          profileError = retry.error;
        }
      }

      if (profileError || !profile || !profile.active) return null;

      const company = (profile as any).company;
      if (!company || !company.active) return null;

      const rawSettings = Array.isArray(company.company_settings)
        ? company.company_settings[0]
        : company.company_settings;
      const settings = (rawSettings as CompanySettings | null) ?? fallbackSettings(company.id);

      return {
        user: {
          id: profile.id,
          email: profile.email,
          name: profile.full_name,
          role: profile.role as "admin" | "staff",
        },
        companyId: profile.company_id,
        companyName: company.name,
        softwareDisplayName: resolveSoftwareDisplayName(company.name, settings),
        logoUrl: settings.logo_url,
        company: { id: company.id, name: company.name, is_demo: company.is_demo },
        settings,
        authMode: "supabase",
      };
    } catch {
      return null;
    }
  }

  const cookieStore = await cookies();
  const userId = await verifyLocalSession(cookieStore.get(SESSION_COOKIE)?.value);
  if (!userId) return null;

  const profile = await queryOne<{
    id: string;
    email: string;
    full_name: string;
    role: "admin" | "staff";
    company_id: string;
    active: boolean;
  }>(`select id, email, full_name, role, company_id, active from profiles where id = $1 limit 1`, [userId]);
  if (!profile || !profile.active) return null;

  const company = await queryOne<{ id: string; name: string; is_demo: boolean }>(
    `select id, name, is_demo from companies where id = $1 and active = true limit 1`,
    [profile.company_id],
  );
  if (!company) return null;

  const settingsRow = await queryOne<CompanySettings>(
    `select * from company_settings where company_id = $1 limit 1`,
    [profile.company_id],
  );
  const settings = settingsRow ?? fallbackSettings(company.id);

  return {
    user: {
      id: profile.id,
      email: profile.email,
      name: profile.full_name,
      role: profile.role,
    },
    companyId: profile.company_id,
    companyName: company.name,
    softwareDisplayName: resolveSoftwareDisplayName(company.name, settings),
    logoUrl: settings.logo_url,
    company,
    settings,
    authMode: "local",
  };
});

export async function requireSession(): Promise<Session | null> {
  return getSession();
}

export async function isAdmin(): Promise<boolean> {
  const session = await getSession();
  return session?.user.role === "admin";
}

export async function getPublicBranding(): Promise<{
  companyName: string;
  softwareDisplayName: string;
  logoUrl: string | null;
  city: string | null;
  state: string | null;
  hasAccounts: boolean;
} | null> {
  if (isSupabaseConfigured()) {
    try {
      const supabase = createSupabaseAnonClient();
      const { data, error } = await supabase.rpc("get_login_branding");
      if (error || !data) return null;
      const companyName = String(data.companyName || "Footwear Wholesale Billing");
      const softwareDisplayName = String(data.softwareDisplayName || companyName || "Footwear Billing Software").trim();
      return {
        companyName,
        softwareDisplayName,
        logoUrl: data.logoUrl ?? null,
        city: data.city ?? null,
        state: data.state ?? null,
        hasAccounts: Boolean(data.hasAccounts),
      };
    } catch {
      return null;
    }
  }

  try {
    const row = await queryOne<{
      name: string;
      logo_url: string | null;
      city: string | null;
      state: string | null;
      print_preferences: Record<string, any> | null;
      profile_count: string | number;
    }>(
      `select c.name, cs.logo_url, cs.city, cs.state, cs.print_preferences,
              (select count(*) from profiles p)::int as profile_count
         from companies c
         left join company_settings cs on cs.company_id = c.id
         order by c.created_at asc limit 1`,
    );
    if (!row) return null;
    const swName = String(row.print_preferences?.software_display_name || "").trim();
    return {
      companyName: row.name,
      softwareDisplayName: swName || (row.name !== "Not configured" ? row.name : "Footwear Billing Software"),
      logoUrl: row.logo_url,
      city: row.city,
      state: row.state,
      hasAccounts: Number(row.profile_count) > 0,
    };
  } catch {
    return null;
  }
}

export async function hasAnyAccounts(): Promise<boolean> {
  if (isSupabaseConfigured()) {
    const branding = await getPublicBranding();
    return Boolean(branding?.hasAccounts);
  }
  try {
    const row = await queryOne<{ count: number | string }>(`select count(*)::int as count from profiles`);
    return Number(row?.count ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function listCompanies() {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.from("companies").select("id, name").order("created_at", { ascending: true });
    return (data ?? []) as Array<{ id: string; name: string }>;
  }
  return query<{ id: string; name: string }>(`select id, name from companies order by created_at asc`);
}
