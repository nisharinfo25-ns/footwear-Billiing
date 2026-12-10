import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BadgeIndianRupee,
  Boxes,
  CalendarDays,
  CircleDollarSign,
  FilePlus2,
  FileText,
  Package,
  ReceiptIndianRupee,
  Truck,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { query, queryOne } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { Badge, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { addDaysISO, startOfMonthISO, todayIST } from "@/lib/dates";
import { EWAY_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { inr, num } from "@/lib/money";
import type { Role } from "@/lib/types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

type Stats = {
  today_sales: string;
  month_sales: string;
  today_invoices: number;
  total_invoices: number;
  total_products: number;
  total_customers: number;
  available_stock: string;
  outstanding: string;
  eway_generated: number;
  eway_pending: number;
  low_stock_count: number;
  draft_count: number;
};

type RecentInvoice = {
  id: string;
  invoice_number: string | null;
  invoice_date: string;
  customer_name: string;
  grand_total: string;
  status: string;
  payment_status: string;
  eway_status: string;
};

type ChartRow = { day: string; total: string };
type LowStock = {
  variant_id: string;
  article_number: string;
  name: string;
  size: string;
  colour: string;
  stock_quantity: string;
  threshold: string;
};

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) return null;
  const companyId = session.companyId;
  const today = todayIST();
  const monthStart = startOfMonthISO(today);
  const chartStart = addDaysISO(today, -13);

  const threshold = Number(session.settings.low_stock_threshold) || 6;

  let stats: Stats | null = null;
  let recent: RecentInvoice[] = [];
  let chartRows: ChartRow[] = [];
  let lowStock: LowStock[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const [
      rpcRes,
      totalInvRes,
      draftCountRes,
      totalProdRes,
      totalCustRes,
      ewayGenRes,
      variantsRes,
      chartInvRes,
    ] = await Promise.all([
      supabase.rpc("rpc_dashboard_summary", { p_today: today, p_month_start: monthStart }),
      supabase.from("invoices").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "issued"),
      supabase.from("invoices").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "draft"),
      supabase.from("products").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("active", true),
      supabase.from("customers").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("active", true),
      supabase.from("eway_bills").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "demo_generated"),
      supabase
        .from("product_variants")
        .select("id, size, colour, stock_quantity, low_stock_level, product:products!inner(article_number, name, low_stock_level, active)")
        .eq("company_id", companyId)
        .eq("active", true)
        .eq("products.active", true)
        .limit(2000),
      supabase
        .from("invoices")
        .select("invoice_date, grand_total")
        .eq("company_id", companyId)
        .eq("status", "issued")
        .gte("invoice_date", chartStart)
        .limit(5000),
    ]);

    const summary = rpcRes.data ?? {};
    const allVars = (variantsRes.data ?? []) as any[];
    const availableStock = allVars.reduce((acc, v) => acc + Number(v.stock_quantity ?? 0), 0);

    lowStock = allVars
      .map((v) => ({
        variant_id: v.id,
        article_number: v.product.article_number,
        name: v.product.name,
        size: v.size,
        colour: v.colour,
        stock_quantity: String(v.stock_quantity),
        threshold: String(v.low_stock_level ?? v.product.low_stock_level ?? threshold),
      }))
      .filter((v) => num(v.stock_quantity) <= num(v.threshold))
      .sort((a, b) => num(a.stock_quantity) - num(b.stock_quantity))
      .slice(0, 6);

    const chartAgg = new Map<string, number>();
    for (const row of chartInvRes.data ?? []) {
      const day = String(row.invoice_date).slice(0, 10);
      chartAgg.set(day, (chartAgg.get(day) ?? 0) + Number(row.grand_total ?? 0));
    }
    chartRows = Array.from(chartAgg.entries()).map(([day, total]) => ({ day, total: String(total) }));

    recent = ((summary.recentInvoices ?? []) as RecentInvoice[]).filter((r) => r.status !== "draft");

    stats = {
      today_sales: String(summary.todaySales ?? 0),
      month_sales: String(summary.monthSales ?? 0),
      today_invoices: Number(summary.todayCount ?? 0),
      total_invoices: Number(totalInvRes.count ?? 0),
      total_products: Number(totalProdRes.count ?? 0),
      total_customers: Number(totalCustRes.count ?? 0),
      available_stock: String(availableStock),
      outstanding: String(summary.receivable ?? 0),
      eway_generated: Number(ewayGenRes.count ?? 0),
      eway_pending: Number(summary.ewayPendingCount ?? 0),
      low_stock_count: Number(summary.lowStockCount ?? 0),
      draft_count: Number(draftCountRes.count ?? 0),
    };
  } else {
    [stats, recent, chartRows, lowStock] = await Promise.all([
      queryOne<Stats>(
        `select
          (select coalesce(sum(grand_total),0) from invoices where company_id=$1 and status='issued' and invoice_date=$2)::text as today_sales,
          (select coalesce(sum(grand_total),0) from invoices where company_id=$1 and status='issued' and invoice_date >= $3)::text as month_sales,
          (select count(*)::int from invoices where company_id=$1 and status='issued' and invoice_date=$2) as today_invoices,
          (select count(*)::int from invoices where company_id=$1 and status='issued') as total_invoices,
          (select count(*)::int from products where company_id=$1 and active=true) as total_products,
          (select count(*)::int from customers where company_id=$1 and active=true) as total_customers,
          (select coalesce(sum(stock_quantity),0) from product_variants where company_id=$1 and active=true)::text as available_stock,
          (select coalesce(sum(balance_due),0) from invoices where company_id=$1 and status='issued' and balance_due > 0)::text as outstanding,
          (select count(*)::int from eway_bills where company_id=$1 and status='demo_generated') as eway_generated,
          (select count(*)::int from invoices where company_id=$1 and status='issued' and eway_status in ('transport_pending','ready_to_generate')) as eway_pending,
          (select count(*)::int from product_variants v join products p on p.id=v.product_id
             where v.company_id=$1 and v.active=true and p.active=true
               and v.stock_quantity <= coalesce(v.low_stock_level, p.low_stock_level, $4)) as low_stock_count,
          (select count(*)::int from invoices where company_id=$1 and status='draft') as draft_count`,
        [companyId, today, monthStart, threshold],
      ),
      query<RecentInvoice>(
        `select id, invoice_number, invoice_date, customer_name, grand_total, status, payment_status, eway_status
           from invoices where company_id=$1 and status <> 'draft'
           order by created_at desc limit 8`,
        [companyId],
      ),
      query<ChartRow>(
        `select to_char(invoice_date,'YYYY-MM-DD') as day, coalesce(sum(grand_total),0)::text as total
           from invoices where company_id=$1 and status='issued' and invoice_date >= $2
           group by 1 order by 1`,
        [companyId, chartStart],
      ),
      query<LowStock>(
        `select v.id as variant_id, p.article_number, p.name, v.size, v.colour,
                v.stock_quantity::text, coalesce(v.low_stock_level, p.low_stock_level, $2)::text as threshold
           from product_variants v
           join products p on p.id = v.product_id
          where v.company_id=$1 and v.active=true and p.active=true
            and v.stock_quantity <= coalesce(v.low_stock_level, p.low_stock_level, $2)
          order by v.stock_quantity asc limit 6`,
        [companyId, threshold],
      ),
    ]);
  }

  const chartMap = new Map(chartRows.map((row) => [row.day, num(row.total)]));
  const days = Array.from({ length: 14 }, (_, index) => {
    const iso = addDaysISO(chartStart, index);
    return {
      iso,
      label: new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
      value: chartMap.get(iso) ?? 0,
    };
  });
  const maxValue = Math.max(...days.map((d) => d.value), 1);
  const chartTotal = days.reduce((sum, d) => sum + d.value, 0);

  const s = stats;
  const role = session.user.role as Role;

  return (
    <div className="page-wrap">
      <PageHeader
        title={`Good day, ${session.user.name.split(" ")[0]}`}
        subtitle={`Business overview for ${session.companyName} · ${formatDate(today)}`}
        actions={
          <>
            <Link href="/billing" className="btn-primary">
              <FilePlus2 className="h-4 w-4" /> New Billing
            </Link>
            <Link href="/reports" className="btn-outline">
              <ReceiptIndianRupee className="h-4 w-4" /> Reports
            </Link>
          </>
        }
      />

      {!session.settings.gstin ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-900">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              GSTIN, bank details and logo are not configured yet. Complete Business Settings to
              make printed invoices ready for issue.
            </span>
          </div>
          {role === "admin" ? (
            <Link href="/settings" className="btn-dark btn-sm">
              Open Settings <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Today's Sales"
          value={inr(s?.today_sales ?? 0, 0)}
          hint={`${Number(s?.today_invoices ?? 0)} invoice${Number(s?.today_invoices ?? 0) === 1 ? "" : "s"} issued today`}
          icon={<BadgeIndianRupee className="h-4 w-4" />}
          accent="gold"
        />
        <StatCard
          label="This Month"
          value={inr(s?.month_sales ?? 0, 0)}
          hint={`From ${formatDate(monthStart)} to today`}
          icon={<CalendarDays className="h-4 w-4" />}
          accent="blue"
        />
        <StatCard
          label="Total Invoices"
          value={Number(s?.total_invoices ?? 0).toLocaleString("en-IN")}
          hint={`${Number(s?.draft_count ?? 0)} draft${Number(s?.draft_count ?? 0) === 1 ? "" : "s"} pending`}
          icon={<FileText className="h-4 w-4" />}
          accent="neutral"
        />
        <StatCard
          label="Outstanding"
          value={inr(s?.outstanding ?? 0, 0)}
          hint="Receivable from issued invoices"
          icon={<CircleDollarSign className="h-4 w-4" />}
          accent={num(s?.outstanding ?? 0) > 0 ? "red" : "green"}
        />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Products"
          value={Number(s?.total_products ?? 0).toLocaleString("en-IN")}
          hint={`${Number(s?.low_stock_count ?? 0)} low-stock variant${Number(s?.low_stock_count ?? 0) === 1 ? "" : "s"}`}
          icon={<Package className="h-4 w-4" />}
          accent="gold"
        />
        <StatCard
          label="Customers"
          value={Number(s?.total_customers ?? 0).toLocaleString("en-IN")}
          hint="Active customer accounts"
          icon={<Users className="h-4 w-4" />}
          accent="blue"
        />
        <StatCard
          label="Available Stock"
          value={`${Number(s?.available_stock ?? 0).toLocaleString("en-IN")} prs`}
          hint="Across active variants"
          icon={<Boxes className="h-4 w-4" />}
          accent="neutral"
        />
        <StatCard
          label="Demo E-Way Bills"
          value={Number(s?.eway_generated ?? 0).toLocaleString("en-IN")}
          hint={`${Number(s?.eway_pending ?? 0)} pending transport`}
          icon={<Truck className="h-4 w-4" />}
          accent="green"
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Sales Overview</h2>
                <p className="mt-0.5 text-[11.5px] text-ink-400">Issued invoice value · last 14 days</p>
              </div>
              <div className="text-right">
                <div className="text-[17px] font-bold text-ink-900">{inr(chartTotal, 0)}</div>
                <div className="text-[10px] uppercase tracking-wide text-ink-400">14-day total</div>
              </div>
            </div>
            <div className="card-body">
              {chartTotal === 0 ? (
                <div className="flex h-[190px] flex-col items-center justify-center rounded-md border border-dashed border-ink-200 bg-ink-50/50 text-center">
                  <BarEmpty />
                  <p className="mt-2 text-[13px] font-semibold text-ink-700">No issued invoices in this period</p>
                  <p className="mt-0.5 text-[11.5px] text-ink-400">Create your first invoice to populate the sales chart.</p>
                </div>
              ) : (
                <div className="flex h-[200px] items-end gap-[5px] border-b border-ink-100 pb-0 pt-4 sm:gap-2">
                  {days.map((day) => {
                    const height = day.value === 0 ? 2 : Math.max(5, Math.round((day.value / maxValue) * 170));
                    return (
                      <div key={day.iso} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                        <div className="mb-1 hidden text-[9px] font-semibold text-gold-800 group-hover:block">
                          {inr(day.value, 0)}
                        </div>
                        <div
                          className="w-full max-w-[34px] rounded-t-sm bg-gold-500/85 transition-colors group-hover:bg-gold-600"
                          style={{ height: `${height}px` }}
                          title={`${day.label}: ${inr(day.value)}`}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="mt-2 flex items-center justify-between text-[9.5px] text-ink-400">
                {days.map((day, index) => (
                  <span key={day.iso} className={index % 2 === 0 ? "block min-w-0 flex-1 truncate text-center" : "hidden min-w-0 flex-1"}>
                    {day.label.split(" ")[0]}
                  </span>
                ))}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Recent Invoices</h2>
                <p className="mt-0.5 text-[11.5px] text-ink-400">Latest billing activity</p>
              </div>
              <Link href="/invoices" className="btn-outline btn-sm">
                View all <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            {recent.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-5 w-5" />}
                title="No invoices yet"
                description="Your issued and cancelled invoices will appear here with payment and demo e-way bill status."
                action={
                  <Link href="/billing" className="btn-primary btn-sm">
                    <FilePlus2 className="h-3.5 w-3.5" /> Create first invoice
                  </Link>
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Date</th>
                      <th>Customer</th>
                      <th className="text-right">Total</th>
                      <th>Payment</th>
                      <th>E-Way</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((invoice) => (
                      <tr key={invoice.id}>
                        <td className="font-semibold text-ink-900">
                          {invoice.invoice_number ?? "Draft"}
                          {invoice.status === "cancelled" ? (
                            <span className="ml-2 text-[10px] font-bold uppercase text-red-600">Cancelled</span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap">{formatDate(invoice.invoice_date)}</td>
                        <td className="max-w-[220px] truncate">{invoice.customer_name}</td>
                        <td className="text-right font-semibold">{inr(invoice.grand_total, 0)}</td>
                        <td>
                          <Badge tone={invoice.payment_status === "paid" ? "success" : invoice.payment_status === "partial" ? "warning" : "danger"}>
                            {PAYMENT_STATUS_LABELS[invoice.payment_status] ?? invoice.payment_status}
                          </Badge>
                        </td>
                        <td>
                          <Badge tone={invoice.eway_status === "demo_generated" ? "success" : invoice.eway_status === "not_required" ? "neutral" : "warning"}>
                            {EWAY_STATUS_LABELS[invoice.eway_status] ?? invoice.eway_status}
                          </Badge>
                        </td>
                        <td className="text-right">
                          <Link href={`/invoices/${invoice.id}`} className="text-[12px] font-semibold text-gold-700 hover:underline">
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div className="space-y-4">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Quick Actions</h2>
            </div>
            <div className="grid gap-2 p-3">
              <Link href="/billing" className="flex items-center gap-3 rounded-md border border-gold-300 bg-gold-50 px-3 py-2.5 text-[13px] font-semibold text-gold-900 hover:bg-gold-100">
                <span className="rounded bg-gold-500 p-1.5 text-ink-950"><FilePlus2 className="h-4 w-4" /></span>
                New Billing
                <ArrowRight className="ml-auto h-4 w-4 text-gold-700" />
              </Link>
              <Link href="/products?new=1" className="flex items-center gap-3 rounded-md border border-ink-200 bg-white px-3 py-2.5 text-[13px] font-medium text-ink-700 hover:bg-ink-50">
                <span className="rounded bg-ink-100 p-1.5 text-ink-600"><Package className="h-4 w-4" /></span>
                Add Product
                <ArrowRight className="ml-auto h-4 w-4 text-ink-400" />
              </Link>
              <Link href="/customers?new=1" className="flex items-center gap-3 rounded-md border border-ink-200 bg-white px-3 py-2.5 text-[13px] font-medium text-ink-700 hover:bg-ink-50">
                <span className="rounded bg-ink-100 p-1.5 text-ink-600"><UserPlus className="h-4 w-4" /></span>
                Add Customer
                <ArrowRight className="ml-auto h-4 w-4 text-ink-400" />
              </Link>
              <Link href="/eway?status=pending" className="flex items-center gap-3 rounded-md border border-ink-200 bg-white px-3 py-2.5 text-[13px] font-medium text-ink-700 hover:bg-ink-50">
                <span className="rounded bg-amber-50 p-1.5 text-amber-700"><Truck className="h-4 w-4" /></span>
                Pending E-Way Bills
                {Number(s?.eway_pending ?? 0) > 0 ? (
                  <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    {Number(s?.eway_pending ?? 0)}
                  </span>
                ) : (
                  <ArrowRight className="ml-auto h-4 w-4 text-ink-400" />
                )}
              </Link>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Transport / Demo E-Way</h2>
              <Badge tone="gold">Demo only</Badge>
            </div>
            <div className="divide-y divide-ink-100">
              <div className="flex items-center justify-between px-4 py-2.5 text-[12.5px]">
                <span className="flex items-center gap-2 text-ink-500"><Truck className="h-3.5 w-3.5" /> Demo generated</span>
                <span className="font-bold text-emerald-700">{Number(s?.eway_generated ?? 0)}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-[12.5px]">
                <span className="flex items-center gap-2 text-ink-500"><CalendarDays className="h-3.5 w-3.5" /> Pending generation</span>
                <span className="font-bold text-amber-700">{Number(s?.eway_pending ?? 0)}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-[12.5px]">
                <span className="flex items-center gap-2 text-ink-500"><Wallet className="h-3.5 w-3.5" /> Credit balance</span>
                <span className="font-bold text-ink-800">{inr(s?.outstanding ?? 0, 0)}</span>
              </div>
            </div>
            <div className="border-t border-ink-100 px-4 py-2.5">
              <p className="text-[10.5px] leading-relaxed text-ink-400">
                Demo E-Way references are internal records only. They are not government-issued
                documents and are not valid for goods transport.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Low Stock</h2>
              <Link href="/inventory?low=1" className="text-[11.5px] font-semibold text-gold-700 hover:underline">
                View
              </Link>
            </div>
            {lowStock.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12px] text-ink-400">
                No variants at or below the configured low-stock level.
              </div>
            ) : (
              <div className="divide-y divide-ink-100">
                {lowStock.map((row) => (
                  <div key={row.variant_id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-semibold text-ink-800">{row.name}</div>
                      <div className="text-[10.5px] text-ink-400">
                        {row.article_number} · Size {row.size || "-"} · {row.colour || "-"}
                      </div>
                    </div>
                    <Badge tone={num(row.stock_quantity) <= 0 ? "danger" : "warning"}>
                      {num(row.stock_quantity)} prs
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function BarEmpty() {
  return (
    <div className="flex items-end gap-1.5 opacity-30">
      {[22, 36, 18, 48, 30, 56, 26].map((h, i) => (
        <div key={i} className="w-5 rounded-t bg-gold-500" style={{ height: h }} />
      ))}
    </div>
  );
}
