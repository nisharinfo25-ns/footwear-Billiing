import { getSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SuppliersManager, type SupplierLedgerEntry, type SupplierRow } from "@/components/suppliers/suppliers-manager";

export const dynamic = "force-dynamic";
export const metadata = { title: "Suppliers & Ledger" };

export default async function SuppliersPage() {
  const session = await getSession();
  if (!session) return null;

  const supabase = await createSupabaseServerClient();
  const [{ data: supRows }, { data: ledgerRows }] = await Promise.all([
    supabase
      .from("suppliers")
      .select("id, name, supplier_code, gstin, pan, contact_person, phone, email, address, state, state_code, opening_balance, payment_terms, bank_name, bank_account_no, ifsc_code, notes, active")
      .eq("company_id", session.companyId)
      .order("name", { ascending: true })
      .limit(300),
    supabase
      .from("supplier_ledger_entries")
      .select("id, supplier_id, entry_date, entry_type, reference_id, reference_no, description, payable_increase, payable_reduction, created_at")
      .eq("company_id", session.companyId)
      .order("entry_date", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(1000),
  ]);

  const aggMap = new Map<
    string,
    { purchases: number; paid: number; returns: number; balance: number; lastDate: string | null }
  >();
  for (const e of ledgerRows ?? []) {
    const cur = aggMap.get(e.supplier_id) ?? { purchases: 0, paid: 0, returns: 0, balance: 0, lastDate: null };
    const inc = Number(e.payable_increase ?? 0);
    const red = Number(e.payable_reduction ?? 0);
    if (e.entry_type === "purchase") cur.purchases += inc;
    if (e.entry_type === "payment") cur.paid += red;
    if (e.entry_type === "purchase_return") cur.returns += red;
    cur.balance += inc - red;
    cur.lastDate = e.entry_date;
    aggMap.set(e.supplier_id, cur);
  }

  const suppliers: SupplierRow[] = (supRows ?? []).map((s: any) => {
    const agg = aggMap.get(s.id) ?? {
      purchases: 0,
      paid: 0,
      returns: 0,
      balance: Number(s.opening_balance ?? 0),
      lastDate: null,
    };
    return {
      ...s,
      total_purchases: agg.purchases,
      total_paid: agg.paid,
      total_returns: agg.returns,
      outstanding_payable: agg.balance,
      last_tx_date: agg.lastDate,
    };
  });

  return <SuppliersManager suppliers={suppliers} ledgerEntries={(ledgerRows ?? []) as SupplierLedgerEntry[]} />;
}
