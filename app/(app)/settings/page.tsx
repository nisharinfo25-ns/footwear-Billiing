import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { query, queryOne } from "@/lib/db";
import { SettingsWorkspace, type AuditRow, type StaffRow } from "@/components/settings/settings-workspace";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Business Settings" };

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) return null;
  if (session.user.role !== "admin") redirect("/dashboard");
  const companyId = session.companyId;
  const prefix = session.settings.invoice_prefix;
  const financialYear = session.settings.financial_year;

  let staff: StaffRow[] = [];
  let audit: AuditRow[] = [];
  let sequence: { next_number: number; financial_year: string; prefix: string } | null = null;
  let issuedCount = 0;

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const [staffRes, auditRes, seqRes, issuedRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, email, role, active, created_at, updated_at")
        .eq("company_id", companyId)
        .order("role", { ascending: true })
        .order("full_name", { ascending: true }),
      supabase
        .from("audit_logs")
        .select("id, actor_name, action, entity_type, entity_id, details, created_at")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(80),
      supabase
        .from("invoice_sequences")
        .select("next_number, financial_year, prefix")
        .eq("company_id", companyId)
        .eq("financial_year", financialYear)
        .eq("prefix", prefix)
        .limit(1)
        .maybeSingle(),
      supabase
        .from("invoices")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("status", "issued")
        .like("invoice_number", `${prefix}/${financialYear}/%`),
    ]);
    staff = (staffRes.data ?? []) as StaffRow[];
    audit = (auditRes.data ?? []) as AuditRow[];
    sequence = seqRes.data ?? null;
    issuedCount = Number(issuedRes.count ?? 0);
  } else {
    const [sRows, aRows, seqRow, issRow] = await Promise.all([
      query<StaffRow>(
        `select id, full_name, email, role, active, created_at, updated_at
           from profiles where company_id=$1
          order by role asc, full_name asc`,
        [companyId],
      ),
      query<AuditRow>(
        `select id, actor_name, action, entity_type, entity_id, details, created_at
           from audit_logs where company_id=$1
          order by created_at desc limit 80`,
        [companyId],
      ),
      queryOne<{ next_number: number; financial_year: string; prefix: string }>(
        `select next_number, financial_year, prefix from invoice_sequences
          where company_id=$1 and financial_year=$2 and prefix=$3
          limit 1`,
        [companyId, financialYear, prefix],
      ),
      queryOne<{ count: number }>(
        `select count(*)::int as count from invoices
          where company_id=$1 and status='issued'
            and invoice_number like ($2 || '/' || $3 || '/%')`,
        [companyId, prefix, financialYear],
      ),
    ]);
    staff = sRows;
    audit = aRows;
    sequence = seqRow;
    issuedCount = Number(issRow?.count ?? 0);
  }

  return (
    <SettingsWorkspace
      settings={session.settings}
      companyName={session.companyName}
      companyCreated={session.company.is_demo}
      authMode={session.authMode}
      currentUser={{ id: session.user.id, role: session.user.role }}
      staff={staff}
      audit={audit}
      sequence={{
        prefix,
        financialYear,
        nextNumber: Number(sequence?.next_number ?? session.settings.invoice_start_number ?? 1),
        issuedCount,
        hasSequence: Boolean(sequence),
      }}
    />
  );
}
