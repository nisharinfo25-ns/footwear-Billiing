import { redirect } from "next/navigation";
import { queryOne } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { AppShell } from "@/components/shell/app-shell";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  let pendingEway = 0;
  try {
    if (isSupabaseConfigured()) {
      const supabase = await createSupabaseServerClient();
      const { count } = await supabase
        .from("invoices")
        .select("id", { count: "exact", head: true })
        .eq("company_id", session.companyId)
        .eq("status", "issued")
        .in("eway_status", ["transport_pending", "ready_to_generate"]);
      pendingEway = Number(count ?? 0);
    } else {
      const row = await queryOne<{ count: number | string }>(
        `select count(*)::int as count from invoices
          where company_id = $1 and status = 'issued'
            and eway_status in ('transport_pending','ready_to_generate')`,
        [session.companyId],
      );
      pendingEway = Number(row?.count ?? 0);
    }
  } catch {
    pendingEway = 0;
  }

  return (
    <AppShell
      userName={session.user.name}
      email={session.user.email}
      role={session.user.role}
      companyName={session.companyName}
      logoUrl={session.logoUrl}
      gstin={session.settings.gstin}
      pendingEway={pendingEway}
    >
      {children}
    </AppShell>
  );
}
