import { getSession } from "@/lib/auth/session";
import { query } from "@/lib/db";
import { CustomersManager, type CustomerRow } from "@/components/customers/customers-manager";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Customers" };

export default async function CustomersPage() {
  const session = await getSession();
  if (!session) return null;

  let customers: CustomerRow[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const [{ data: custRows }, { data: invRows }] = await Promise.all([
      supabase
        .from("customers")
        .select(
          "id, name, gstin, phone, email, billing_address, shipping_address, state, state_code, pin_code, opening_balance, credit_limit, notes, active",
        )
        .eq("company_id", session.companyId)
        .order("name", { ascending: true })
        .limit(2000),
      supabase
        .from("invoices")
        .select("customer_id, balance_due")
        .eq("company_id", session.companyId)
        .eq("status", "issued"),
    ]);

    const statsMap = new Map<string, { outstanding: number; count: number }>();
    for (const inv of invRows ?? []) {
      if (!inv.customer_id) continue;
      const cur = statsMap.get(inv.customer_id) ?? { outstanding: 0, count: 0 };
      cur.count += 1;
      if (Number(inv.balance_due) > 0) cur.outstanding += Number(inv.balance_due);
      statsMap.set(inv.customer_id, cur);
    }

    customers = (custRows ?? []).map((c: any) => {
      const st = statsMap.get(c.id) ?? { outstanding: 0, count: 0 };
      return {
        ...c,
        opening_balance: String(c.opening_balance ?? 0),
        credit_limit: c.credit_limit === null ? null : String(c.credit_limit),
        outstanding: st.outstanding.toFixed(2),
        invoice_count: st.count,
      };
    });
  } else {
    customers = await query<CustomerRow>(
      `select c.id, c.name, c.gstin, c.phone, c.email, c.billing_address, c.shipping_address,
              c.state, c.state_code, c.pin_code, c.opening_balance, c.credit_limit, c.notes, c.active,
              coalesce((select sum(i.balance_due) from invoices i
                         where i.customer_id=c.id and i.company_id=c.company_id
                           and i.status='issued' and i.balance_due > 0),0)::text as outstanding,
              (select count(*)::int from invoices i
                where i.customer_id=c.id and i.company_id=c.company_id and i.status='issued') as invoice_count
         from customers c
        where c.company_id=$1
        order by c.name asc`,
      [session.companyId],
    );
  }

  return <CustomersManager customers={customers} />;
}
