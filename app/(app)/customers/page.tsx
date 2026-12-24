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
  const ledgerEntries: any[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const [{ data: custRows }, { data: invRows }, { data: payRows }, { data: retRows }] = await Promise.all([
      supabase
        .from("customers")
        .select(
          "id, name, gstin, phone, email, billing_address, shipping_address, state, state_code, pin_code, opening_balance, credit_limit, notes, active",
        )
        .eq("company_id", session.companyId)
        .order("name", { ascending: true })
        .limit(500),
      supabase
        .from("invoices")
        .select("id, customer_id, invoice_number, invoice_date, grand_total, balance_due")
        .eq("company_id", session.companyId)
        .eq("status", "issued")
        .order("invoice_date", { ascending: true })
        .limit(1000),
      supabase
        .from("payments")
        .select("id, customer_id, paid_at, amount, method, reference, notes")
        .eq("company_id", session.companyId)
        .order("paid_at", { ascending: true })
        .limit(1000),
      supabase
        .from("sales_returns")
        .select("id, customer_id, return_date, return_number, grand_total, reason")
        .eq("company_id", session.companyId)
        .order("return_date", { ascending: true })
        .limit(500),
    ]);

    const statsMap = new Map<string, { outstanding: number; count: number }>();
    for (const inv of invRows ?? []) {
      if (!inv.customer_id) continue;
      const cur = statsMap.get(inv.customer_id) ?? { outstanding: 0, count: 0 };
      cur.count += 1;
      if (Number(inv.balance_due) > 0) cur.outstanding += Number(inv.balance_due);
      statsMap.set(inv.customer_id, cur);
      ledgerEntries.push({
        id: `inv-${inv.id}`,
        customer_id: inv.customer_id,
        date: inv.invoice_date,
        type: "Sales Invoice",
        reference: inv.invoice_number ?? "-",
        description: `GST Invoice ${inv.invoice_number ?? ""}`,
        debit: Number(inv.grand_total ?? 0),
        credit: 0,
      });
    }
    for (const p of payRows ?? []) {
      if (!p.customer_id) continue;
      ledgerEntries.push({
        id: `pay-${p.id}`,
        customer_id: p.customer_id,
        date: p.paid_at,
        type: "Payment",
        reference: p.reference ?? p.method,
        description: p.notes || `Payment (${p.method})`,
        debit: 0,
        credit: Number(p.amount ?? 0),
      });
    }
    for (const r of retRows ?? []) {
      if (!r.customer_id) continue;
      ledgerEntries.push({
        id: `ret-${r.id}`,
        customer_id: r.customer_id,
        date: r.return_date,
        type: "Sales Return",
        reference: r.return_number,
        description: r.reason || `Credit Note ${r.return_number}`,
        debit: 0,
        credit: Number(r.grand_total ?? 0),
      });
    }
    ledgerEntries.sort((a, b) => a.date.localeCompare(b.date));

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

  return <CustomersManager customers={customers} ledgerEntries={ledgerEntries} />;
}
