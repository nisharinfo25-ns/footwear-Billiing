import Link from "next/link";
import { ArrowRight, Download, FilePlus2, ReceiptText, Search, Truck } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { query, queryOne } from "@/lib/db";
import { Badge, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { EWAY_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { inr, num } from "@/lib/money";
import { escapeLike } from "@/lib/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice History" };

type Row = {
  id: string;
  invoice_number: string | null;
  invoice_date: string;
  customer_name: string;
  customer_gstin: string | null;
  supply_type: string;
  grand_total: string;
  amount_received: string;
  balance_due: string;
  status: string;
  payment_status: string;
  eway_status: string;
  item_count: number;
  created_by_name: string | null;
};

const PAGE_SIZE = 40;

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    payment?: string;
    eway?: string;
    from?: string;
    to?: string;
    page?: string;
  }>;
}) {
  const session = await getSession();
  if (!session) return null;
  const companyId = session.companyId;
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const status = sp.status ?? "all";
  const payment = sp.payment ?? "all";
  const eway = sp.eway ?? "all";
  const from = sp.from ?? "";
  const to = sp.to ?? "";
  const page = Math.max(1, Number(sp.page ?? 1) || 1);

  const where: string[] = ["i.company_id=$1"];
  const values: unknown[] = [companyId];
  if (q) {
    values.push(`%${escapeLike(q)}%`);
    where.push(
      `(i.invoice_number ilike $${values.length} or i.customer_name ilike $${values.length} or coalesce(i.customer_gstin,'') ilike $${values.length} or coalesce(i.customer_phone,'') ilike $${values.length})`,
    );
  }
  if (status !== "all") {
    values.push(status);
    where.push(`i.status=$${values.length}`);
  }
  if (payment !== "all") {
    values.push(payment);
    where.push(`i.payment_status=$${values.length}`);
  }
  if (eway !== "all") {
    values.push(eway);
    where.push(`i.eway_status=$${values.length}`);
  }
  if (from) {
    values.push(from);
    where.push(`i.invoice_date >= $${values.length}`);
  }
  if (to) {
    values.push(to);
    where.push(`i.invoice_date <= $${values.length}`);
  }
  where.push("i.status <> 'draft'");

  const whereSql = where.join(" and ");

  let rows: Row[] = [];
  let totals: { count: number; total: string; due: string; cancelled: number; drafts: number } | null = null;

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const applyFilters = (req: any) => {
      let r = req.eq("company_id", companyId).neq("status", "draft");
      if (q) {
        const clean = q.replace(/[,%()]/g, " ").trim();
        if (clean) {
          r = r.or(
            `invoice_number.ilike.%${clean}%,customer_name.ilike.%${clean}%,customer_gstin.ilike.%${clean}%,customer_phone.ilike.%${clean}%`,
          );
        }
      }
      if (status !== "all") r = r.eq("status", status);
      if (payment !== "all") r = r.eq("payment_status", payment);
      if (eway !== "all") r = r.eq("eway_status", eway);
      if (from) r = r.gte("invoice_date", from);
      if (to) r = r.lte("invoice_date", to);
      return r;
    };

    const offset = (page - 1) * PAGE_SIZE;
    const [pageRes, aggRes, draftsRes] = await Promise.all([
      applyFilters(
        supabase
          .from("invoices")
          .select(
            "id, invoice_number, invoice_date, customer_name, customer_gstin, supply_type, grand_total, amount_received, balance_due, status, payment_status, eway_status, creator:profiles!invoices_created_by_fkey(full_name), invoice_items(count)",
            { count: "exact" },
          ),
      )
        .order("invoice_date", { ascending: false })
        .order("created_at", { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1),
      applyFilters(supabase.from("invoices").select("status, grand_total, balance_due")).limit(5000),
      supabase.from("invoices").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "draft"),
    ]);

    rows = (pageRes.data ?? []).map((r: any) => ({
      id: r.id,
      invoice_number: r.invoice_number,
      invoice_date: r.invoice_date,
      customer_name: r.customer_name,
      customer_gstin: r.customer_gstin,
      supply_type: r.supply_type,
      grand_total: String(r.grand_total),
      amount_received: String(r.amount_received),
      balance_due: String(r.balance_due),
      status: r.status,
      payment_status: r.payment_status,
      eway_status: r.eway_status,
      created_by_name: r.creator?.full_name ?? null,
      item_count: Number(r.invoice_items?.[0]?.count ?? 0),
    }));

    let totalVal = 0;
    let dueVal = 0;
    let cancelledCount = 0;
    for (const r of aggRes.data ?? []) {
      if (r.status === "issued") {
        totalVal += Number(r.grand_total ?? 0);
        dueVal += Number(r.balance_due ?? 0);
      } else if (r.status === "cancelled") {
        cancelledCount += 1;
      }
    }
    totals = {
      count: Number(pageRes.count ?? rows.length),
      total: totalVal.toFixed(2),
      due: dueVal.toFixed(2),
      cancelled: cancelledCount,
      drafts: Number(draftsRes.count ?? 0),
    };
  } else {
    [rows, totals] = await Promise.all([
      query<Row>(
        `select i.id, i.invoice_number, i.invoice_date, i.customer_name, i.customer_gstin,
                i.supply_type, i.grand_total, i.amount_received, i.balance_due, i.status,
                i.payment_status, i.eway_status, p.full_name as created_by_name,
                (select count(*)::int from invoice_items it where it.invoice_id=i.id) as item_count
           from invoices i left join profiles p on p.id=i.created_by
          where ${whereSql}
          order by i.invoice_date desc, i.created_at desc
          limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`,
        values,
      ),
      queryOne<{ count: number; total: string; due: string; cancelled: number; drafts: number }>(
        `select count(*)::int as count,
                coalesce(sum(case when i.status='issued' then i.grand_total else 0 end),0)::text as total,
                coalesce(sum(case when i.status='issued' then i.balance_due else 0 end),0)::text as due,
                coalesce(sum(case when i.status='cancelled' then 1 else 0 end),0)::int as cancelled,
                (select count(*)::int from invoices d where d.company_id=$1 and d.status='draft') as drafts
           from invoices i where ${whereSql.replace(/i\./g, "i.")}`,
        values,
      ),
    ]);
  }

  const count = Number(totals?.count ?? 0);
  const maxPage = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const pageLink = (nextPage: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status !== "all") params.set("status", status);
    if (payment !== "all") params.set("payment", payment);
    if (eway !== "all") params.set("eway", eway);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    params.set("page", String(nextPage));
    return `/invoices?${params.toString()}`;
  };
  const exportHref = `/api/reports/sales.xlsx?${new URLSearchParams({
    ...(q ? { q } : {}),
    ...(status !== "all" ? { status } : {}),
    ...(payment !== "all" ? { payment } : {}),
    ...(eway !== "all" ? { eway } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  }).toString()}`;

  return (
    <div className="page-wrap">
      <PageHeader
        title="Invoice History"
        subtitle="Issued, cancelled and draft GST invoices with payment and demo e-way status."
        actions={
          <>
            <Link href={exportHref} className="btn-outline">
              <Download className="h-4 w-4" /> Excel
            </Link>
            <Link href="/billing" className="btn-primary">
              <FilePlus2 className="h-4 w-4" /> New Billing
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Invoices" value={count.toLocaleString("en-IN")} hint="Matching the current filters" icon={<ReceiptText className="h-4 w-4" />} />
        <StatCard label="Issued Value" value={inr(totals?.total ?? 0, 0)} hint="Excluding cancelled invoices" accent="gold" />
        <StatCard label="Outstanding" value={inr(totals?.due ?? 0, 0)} hint="Balance due on issued invoices" accent={num(totals?.due ?? 0) > 0 ? "red" : "green"} />
        <StatCard label="Drafts" value={Number(totals?.drafts ?? 0)} hint="Unissued billing workspaces" accent="blue" />
      </div>

      <form method="get" className="card mt-4 p-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-4 xl:grid-cols-7">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <input name="q" defaultValue={q} className="input pl-8" placeholder="Invoice no., customer, GSTIN or phone" />
          </div>
          <select name="status" defaultValue={status} className="select">
            <option value="all">All statuses</option>
            <option value="issued">Issued</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <select name="payment" defaultValue={payment} className="select">
            <option value="all">All payments</option>
            <option value="paid">Paid</option>
            <option value="partial">Partial</option>
            <option value="unpaid">Unpaid</option>
            <option value="credit">Credit</option>
          </select>
          <select name="eway" defaultValue={eway} className="select">
            <option value="all">All e-way</option>
            <option value="not_required">Not required</option>
            <option value="transport_pending">Transport pending</option>
            <option value="ready_to_generate">Ready to generate</option>
            <option value="demo_generated">Demo generated</option>
            <option value="demo_cancelled">Demo cancelled</option>
          </select>
          <input type="date" name="from" defaultValue={from} className="input" title="From date" />
          <input type="date" name="to" defaultValue={to} className="input" title="To date" />
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11.5px] text-ink-400">Search by invoice number, customer, GSTIN or phone. Dates are inclusive.</p>
          <div className="flex gap-2">
            <Link href="/invoices" className="btn-ghost btn-sm">Clear</Link>
            <button type="submit" className="btn-dark btn-sm">Apply filters</button>
          </div>
        </div>
      </form>

      <section className="card mt-4">
        {rows.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="h-5 w-5" />}
            title="No invoices match these filters"
            description="Try clearing the filters, or create a new GST invoice from the billing workspace."
            action={<Link href="/billing" className="btn-primary btn-sm"><FilePlus2 className="h-3.5 w-3.5" /> New Billing</Link>}
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th className="text-center">Tax</th>
                    <th className="text-right">Total</th>
                    <th className="text-right">Due</th>
                    <th>Payment</th>
                    <th>E-Way</th>
                    <th>By</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap">
                        <div className="font-semibold text-ink-900">{row.invoice_number ?? "Draft"}</div>
                        <div className="text-[10px] text-ink-400">{row.item_count} item{row.item_count === 1 ? "" : "s"}{row.status === "cancelled" ? " · Cancelled" : ""}</div>
                      </td>
                      <td className="whitespace-nowrap">{formatDate(row.invoice_date)}</td>
                      <td className="max-w-[220px]">
                        <div className="truncate font-medium text-ink-800">{row.customer_name}</div>
                        <div className="truncate text-[10.5px] text-ink-400">{row.customer_gstin || "Unregistered"}</div>
                      </td>
                      <td className="text-center text-[11.5px]">{row.supply_type === "intra" ? "CGST+SGST" : "IGST"}</td>
                      <td className="text-right font-semibold">{inr(row.grand_total)}</td>
                      <td className={`text-right font-semibold ${num(row.balance_due) > 0 ? "text-red-700" : "text-emerald-700"}`}>{inr(row.balance_due)}</td>
                      <td>
                        <Badge tone={row.payment_status === "paid" ? "success" : row.payment_status === "partial" ? "warning" : "danger"}>
                          {PAYMENT_STATUS_LABELS[row.payment_status] ?? row.payment_status}
                        </Badge>
                      </td>
                      <td>
                        <Badge tone={row.eway_status === "demo_generated" ? "success" : row.eway_status === "not_required" ? "neutral" : row.eway_status === "demo_cancelled" ? "neutral" : "warning"}>
                          {row.eway_status === "demo_generated" ? <Truck className="h-3 w-3" /> : null}
                          {EWAY_STATUS_LABELS[row.eway_status] ?? row.eway_status}
                        </Badge>
                      </td>
                      <td className="max-w-[110px] truncate text-[11.5px] text-ink-500">{row.created_by_name ?? "-"}</td>
                      <td className="text-right">
                        <Link href={`/invoices/${row.id}`} className="inline-flex items-center gap-1 text-[12px] font-semibold text-gold-700 hover:underline">
                          Open <ArrowRight className="h-3 w-3" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-4 py-3 text-[12px] text-ink-500">
              <span>Showing {rows.length} of {count.toLocaleString("en-IN")} invoices</span>
              <div className="flex items-center gap-2">
                {page > 1 ? <Link href={pageLink(page - 1)} className="btn-outline btn-xs">Previous</Link> : null}
                <span>Page {page} of {maxPage}</span>
                {page < maxPage ? <Link href={pageLink(page + 1)} className="btn-outline btn-xs">Next</Link> : null}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
