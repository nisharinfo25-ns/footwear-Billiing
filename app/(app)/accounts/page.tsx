import { getSession } from "@/lib/auth/session";
import { query, queryOne } from "@/lib/db";
import {
  AccountsManager,
  type AccountCustomer,
  type ExpenseRow,
  type OutstandingInvoice,
  type PaymentRow,
} from "@/components/accounts/accounts-manager";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Accounts" };

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const session = await getSession();
  if (!session) return null;
  const companyId = session.companyId;
  const sp = await searchParams;
  const from = sp.from ?? "";
  const to = sp.to ?? "";

  const payWhere: string[] = ["p.company_id=$1"];
  const payValues: unknown[] = [companyId];
  if (from) {
    payValues.push(from);
    payWhere.push(`p.paid_at >= $${payValues.length}`);
  }
  if (to) {
    payValues.push(to);
    payWhere.push(`p.paid_at <= $${payValues.length}`);
  }

  const expWhere: string[] = ["x.company_id=$1"];
  const expValues: unknown[] = [companyId];
  if (from) {
    expValues.push(from);
    expWhere.push(`x.expense_date >= $${expValues.length}`);
  }
  if (to) {
    expValues.push(to);
    expWhere.push(`x.expense_date <= $${expValues.length}`);
  }

  let payments: PaymentRow[] = [];
  let expenses: ExpenseRow[] = [];
  let supplierPayments: Array<{ id: string; amount: string; method: string; paid_at: string; reference: string | null; notes: string | null; supplier_name: string | null }> = [];
  let transfers: any[] = [];
  let closings: any[] = [];
  let outstanding: OutstandingInvoice[] = [];
  let customers: AccountCustomer[] = [];
  let stats: { received: string; receipts: number; paid_invoices: number } | null = null;
  let payableStats: { expenses: string; expense_count: number; outstanding: string; due_invoices: number; issued: string } | null = null;

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();

    let payReq = supabase
      .from("payments")
      .select(
        "id, invoice_id, amount, method, reference, paid_at, source, notes, invoice:invoices(invoice_number), customer:customers(name), creator:profiles!payments_created_by_fkey(full_name)",
      )
      .eq("company_id", companyId)
      .order("paid_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200);
    if (from) payReq = payReq.gte("paid_at", from);
    if (to) payReq = payReq.lte("paid_at", to);

    let expReq = supabase
      .from("expenses")
      .select("id, expense_date, category, description, amount, method, reference, notes, creator:profiles!expenses_created_by_fkey(full_name)")
      .eq("company_id", companyId)
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200);
    if (from) expReq = expReq.gte("expense_date", from);
    if (to) expReq = expReq.lte("expense_date", to);

    let payAggReq = supabase.from("payments").select("amount, invoice_id").eq("company_id", companyId).limit(5000);
    if (from) payAggReq = payAggReq.gte("paid_at", from);
    if (to) payAggReq = payAggReq.lte("paid_at", to);

    let expAggReq = supabase.from("expenses").select("amount").eq("company_id", companyId).limit(5000);
    if (from) expAggReq = expAggReq.gte("expense_date", from);
    if (to) expAggReq = expAggReq.lte("expense_date", to);

    const [payRes, expRes, outRes, custRes, payAggRes, expAggRes, invAggRes, supPayRes] = await Promise.all([
      payReq,
      expReq,
      supabase
        .from("invoices")
        .select("id, invoice_number, invoice_date, customer_name, customer_phone, grand_total, amount_received, balance_due, payment_status, payment_type")
        .eq("company_id", companyId)
        .eq("status", "issued")
        .gt("balance_due", 0)
        .order("invoice_date", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(250),
      supabase
        .from("customers")
        .select("id, name, phone")
        .eq("company_id", companyId)
        .eq("active", true)
        .order("name", { ascending: true })
        .limit(1000),
      payAggReq,
      expAggReq,
      supabase
        .from("invoices")
        .select("customer_id, grand_total, balance_due")
        .eq("company_id", companyId)
        .eq("status", "issued")
        .limit(5000),
      (async () => {
        try {
          let req = supabase
            .from("supplier_payments")
            .select("id, amount, method, paid_at, reference, notes, supplier:suppliers(name)")
            .eq("company_id", companyId)
            .order("paid_at", { ascending: false })
            .limit(300);
          if (from) req = req.gte("paid_at", from);
          if (to) req = req.lte("paid_at", to);
          return await req;
        } catch {
          return { data: [] };
        }
      })(),
    ]);

    supplierPayments = ((supPayRes as any)?.data ?? []).map((spRow: any) => ({
      id: spRow.id,
      amount: String(spRow.amount ?? 0),
      method: spRow.method ?? "cash",
      paid_at: spRow.paid_at,
      reference: spRow.reference ?? null,
      notes: spRow.notes ?? null,
      supplier_name: spRow.supplier?.name ?? null,
    }));

    const [trRes, clRes] = await Promise.all([
      (async () => {
        try {
          return await supabase
            .from("cash_bank_transfers")
            .select("*")
            .eq("company_id", companyId)
            .order("transfer_date", { ascending: false })
            .limit(200);
        } catch {
          return { data: [] };
        }
      })(),
      (async () => {
        try {
          return await supabase
            .from("daily_closings")
            .select("*")
            .eq("company_id", companyId)
            .order("closing_date", { ascending: false })
            .limit(60);
        } catch {
          return { data: [] };
        }
      })(),
    ]);
    transfers = (trRes as any)?.data ?? [];
    closings = (clRes as any)?.data ?? [];

    payments = (payRes.data ?? []).map((p: any) => ({
      id: p.id,
      amount: String(p.amount),
      method: p.method,
      reference: p.reference,
      paid_at: p.paid_at,
      source: p.source,
      notes: p.notes,
      invoice_number: p.invoice?.invoice_number ?? null,
      customer_name: p.customer?.name ?? null,
      created_by_name: p.creator?.full_name ?? null,
    }));

    expenses = (expRes.data ?? []).map((x: any) => ({
      id: x.id,
      expense_date: x.expense_date,
      category: x.category,
      description: x.description,
      amount: String(x.amount),
      method: x.method,
      reference: x.reference,
      notes: x.notes,
      created_by_name: x.creator?.full_name ?? null,
    }));

    outstanding = (outRes.data ?? []) as OutstandingInvoice[];

    const custDueMap = new Map<string, number>();
    let totalOutstanding = 0;
    let dueInvoices = 0;
    let totalIssued = 0;
    for (const inv of invAggRes.data ?? []) {
      totalIssued += Number(inv.grand_total ?? 0);
      const due = Number(inv.balance_due ?? 0);
      if (due > 0) {
        totalOutstanding += due;
        dueInvoices += 1;
        if (inv.customer_id) custDueMap.set(inv.customer_id, (custDueMap.get(inv.customer_id) ?? 0) + due);
      }
    }

    customers = (custRes.data ?? []).map((c: any) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      outstanding: (custDueMap.get(c.id) ?? 0).toFixed(2),
    }));

    const paidInvoiceIds = new Set<string>();
    let totalReceived = 0;
    for (const p of payAggRes.data ?? []) {
      totalReceived += Number(p.amount ?? 0);
      if (p.invoice_id) paidInvoiceIds.add(p.invoice_id);
    }
    stats = {
      received: totalReceived.toFixed(2),
      receipts: (payAggRes.data ?? []).length,
      paid_invoices: paidInvoiceIds.size,
    };

    const totalExp = (expAggRes.data ?? []).reduce((s, r: any) => s + Number(r.amount ?? 0), 0);
    payableStats = {
      expenses: totalExp.toFixed(2),
      expense_count: (expAggRes.data ?? []).length,
      outstanding: totalOutstanding.toFixed(2),
      due_invoices: dueInvoices,
      issued: totalIssued.toFixed(2),
    };
  } else {
    [payments, expenses, outstanding, customers, stats, payableStats] = await Promise.all([
      query<PaymentRow>(
        `select p.id, p.amount, p.method, p.reference, p.paid_at, p.source, p.notes,
                i.invoice_number, c.name as customer_name, pr.full_name as created_by_name
           from payments p
           left join invoices i on i.id = p.invoice_id
           left join customers c on c.id = p.customer_id
           left join profiles pr on pr.id = p.created_by
          where ${payWhere.join(" and ")}
          order by p.paid_at desc, p.created_at desc
          limit 200`,
        payValues,
      ),
      query<ExpenseRow>(
        `select x.id, x.expense_date, x.category, x.description, x.amount, x.method,
                x.reference, x.notes, pr.full_name as created_by_name
           from expenses x
           left join profiles pr on pr.id = x.created_by
          where ${expWhere.join(" and ")}
          order by x.expense_date desc, x.created_at desc
          limit 200`,
        expValues,
      ),
      query<OutstandingInvoice>(
        `select i.id, i.invoice_number, i.invoice_date, i.customer_name, i.customer_phone,
                i.grand_total, i.amount_received, i.balance_due, i.payment_status, i.payment_type
           from invoices i
          where i.company_id=$1 and i.status='issued' and i.balance_due > 0
          order by i.invoice_date asc, i.created_at asc
          limit 250`,
        [companyId],
      ),
      query<AccountCustomer>(
        `select c.id, c.name, c.phone,
                coalesce((select sum(i.balance_due) from invoices i
                           where i.customer_id=c.id and i.company_id=c.company_id
                             and i.status='issued' and i.balance_due > 0),0)::text as outstanding
           from customers c
          where c.company_id=$1 and c.active=true
          order by c.name asc`,
        [companyId],
      ),
      queryOne<{ received: string; receipts: number; paid_invoices: number }>(
        `select coalesce(sum(p.amount),0)::text as received,
                count(*)::int as receipts,
                count(distinct p.invoice_id)::int as paid_invoices
           from payments p where ${payWhere.join(" and ")}`,
        payValues,
      ),
      queryOne<{ expenses: string; expense_count: number; outstanding: string; due_invoices: number; issued: string }>(
        `select
          (select coalesce(sum(x.amount),0)::text from expenses x where ${expWhere.join(" and ")}) as expenses,
          (select count(*)::int from expenses x where ${expWhere.join(" and ")}) as expense_count,
          (select coalesce(sum(i.balance_due),0)::text from invoices i
            where i.company_id=$1 and i.status='issued' and i.balance_due > 0) as outstanding,
          (select count(*)::int from invoices i
            where i.company_id=$1 and i.status='issued' and i.balance_due > 0) as due_invoices,
          (select coalesce(sum(i.grand_total),0)::text from invoices i
            where i.company_id=$1 and i.status='issued') as issued`,
        [...expValues],
      ),
    ]);
  }

  return (
    <AccountsManager
      payments={payments}
      expenses={expenses}
      supplierPayments={supplierPayments}
      transfers={transfers}
      closings={closings}
      outstanding={outstanding}
      customers={customers}
      from={from}
      to={to}
      stats={{
        received: stats?.received ?? "0",
        receipts: Number(stats?.receipts ?? 0),
        paidInvoices: Number(stats?.paid_invoices ?? 0),
        expenses: payableStats?.expenses ?? "0",
        expenseCount: Number(payableStats?.expense_count ?? 0),
        outstanding: payableStats?.outstanding ?? "0",
        dueInvoices: Number(payableStats?.due_invoices ?? 0),
        issued: payableStats?.issued ?? "0",
      }}
    />
  );
}
