import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BadgeIndianRupee,
  Boxes,
  CircleDollarSign,
  FilePlus2,
  FileText,
  Package,
  ReceiptIndianRupee,
  ShoppingBag,
  Users,
  Wallet,
} from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Badge, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { PAYMENT_STATUS_LABELS } from "@/lib/constants";
import { addDaysISO, formatDate, todayIST } from "@/lib/dates";
import { inr, num } from "@/lib/money";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) return null;
  const companyId = session.companyId;
  const today = todayIST();
  const chartStart = addDaysISO(today, -13);
  const threshold = Number(session.settings.low_stock_threshold) || 6;

  const supabase = await createSupabaseServerClient();

  const [rpcRes, recentSalesRes, recentPurchasesRes] = await Promise.all([
    supabase.rpc("rpc_dashboard_summary", {
      p_today: today,
      p_chart_start: chartStart,
      p_threshold: threshold,
    }),
    supabase
      .from("invoices")
      .select("id, invoice_number, invoice_date, customer_name, grand_total, status, payment_status")
      .eq("company_id", companyId)
      .neq("status", "draft")
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("purchases")
      .select("id, purchase_number, purchase_date, supplier_name, grand_total, payment_status")
      .eq("company_id", companyId)
      .eq("status", "recorded")
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  let todaySales = 0;
  let todayInvoicesCount = 0;
  let totalCustomerOutstanding = 0;
  let todayCollection = 0;
  let todayPurchase = 0;
  let totalSupplierPayable = 0;
  let totalStockPairs = 0;
  let stockValue = 0;
  let lowStockCount = 0;
  let pendingCustomersCount = 0;
  const chartMap = new Map<string, number>();
  let lowStockList: Array<{ id: string; article: string; name: string; size: string; colour: string; qty: number }> = [];
  let topProducts: Array<{ article: string; name: string; qty: number; value: number }> = [];
  let pendingCustomers: Array<{ name: string; due: number }> = [];

  if (!rpcRes.error && rpcRes.data) {
    const s = rpcRes.data as any;
    todaySales = Number(s.todaySales ?? 0);
    todayInvoicesCount = Number(s.todayInvoicesCount ?? 0);
    totalCustomerOutstanding = Number(s.totalCustomerOutstanding ?? 0);
    todayCollection = Number(s.todayCollection ?? 0);
    todayPurchase = Number(s.todayPurchase ?? 0);
    totalSupplierPayable = Number(s.totalSupplierPayable ?? 0);
    totalStockPairs = Number(s.totalStockPairs ?? 0);
    stockValue = Number(s.stockValue ?? 0);
    lowStockCount = Number(s.lowStockCount ?? 0);
    for (const c of s.chart ?? []) {
      chartMap.set(String(c.dt), Number(c.total ?? 0));
    }
    pendingCustomers = (s.pendingCustomers ?? []).map((c: any) => ({
      name: String(c.name ?? "Customer"),
      due: Number(c.due ?? 0),
    }));
    pendingCustomersCount = pendingCustomers.length;
    lowStockList = (s.lowStock ?? []).map((v: any) => ({
      id: String(v.id),
      article: String(v.article ?? "-"),
      name: String(v.name ?? ""),
      size: String(v.size ?? ""),
      colour: String(v.colour ?? ""),
      qty: Number(v.qty ?? 0),
    }));
    topProducts = (s.topProducts ?? []).map((p: any) => ({
      article: String(p.label ?? "-"),
      name: String(p.name ?? ""),
      qty: Number(p.qty ?? 0),
      value: Number(p.total ?? 0),
    }));
  } else {
    // Bounded fallback when rpc_dashboard_summary is not yet deployed
    const [invRes, payRes, purRes, varRes, topItemsRes] = await Promise.all([
      supabase
        .from("invoices")
        .select("id, invoice_date, grand_total, balance_due, customer_name, customer_id")
        .eq("company_id", companyId)
        .eq("status", "issued")
        .order("invoice_date", { ascending: false })
        .limit(1000),
      supabase.from("payments").select("amount").eq("company_id", companyId).eq("paid_at", today).limit(500),
      supabase
        .from("purchases")
        .select("id, purchase_date, grand_total, balance_due")
        .eq("company_id", companyId)
        .eq("status", "recorded")
        .order("purchase_date", { ascending: false })
        .limit(1000),
      supabase
        .from("product_variants")
        .select("id, size, colour, stock_quantity, wholesale_rate, low_stock_level, product:products!inner(name, article_number, wholesale_rate, low_stock_level, active)")
        .eq("company_id", companyId)
        .eq("active", true)
        .eq("products.active", true)
        .limit(1500),
      supabase
        .from("invoice_items")
        .select("article_number, description, quantity, line_total, invoice:invoices!inner(status)")
        .eq("company_id", companyId)
        .eq("invoices.status", "issued")
        .limit(500),
    ]);

    const pendingCustomerMap = new Map<string, { name: string; due: number }>();
    for (const inv of invRes.data ?? []) {
      const gt = Number(inv.grand_total ?? 0);
      const due = Number(inv.balance_due ?? 0);
      if (inv.invoice_date === today) {
        todaySales += gt;
        todayInvoicesCount += 1;
      }
      if (inv.invoice_date >= chartStart) {
        chartMap.set(inv.invoice_date, (chartMap.get(inv.invoice_date) ?? 0) + gt);
      }
      if (due > 0) {
        totalCustomerOutstanding += due;
        const key = inv.customer_id ?? inv.customer_name;
        const cur = pendingCustomerMap.get(key) ?? { name: inv.customer_name, due: 0 };
        cur.due += due;
        pendingCustomerMap.set(key, cur);
      }
    }
    pendingCustomersCount = pendingCustomerMap.size;
    pendingCustomers = Array.from(pendingCustomerMap.values()).sort((a, b) => b.due - a.due).slice(0, 6);

    todayCollection = (payRes.data ?? []).reduce((s, p) => s + Number(p.amount ?? 0), 0);

    for (const p of purRes.data ?? []) {
      if (p.purchase_date === today) todayPurchase += Number(p.grand_total ?? 0);
      if (Number(p.balance_due ?? 0) > 0) totalSupplierPayable += Number(p.balance_due ?? 0);
    }

    for (const v of (varRes.data ?? []) as any[]) {
      const qty = Number(v.stock_quantity ?? 0);
      const rate = Number(v.wholesale_rate ?? v.product.wholesale_rate ?? 0);
      const th = Number(v.low_stock_level ?? v.product.low_stock_level ?? threshold);
      totalStockPairs += qty;
      stockValue += qty * rate;
      if (qty <= th) {
        lowStockList.push({
          id: v.id,
          article: v.product.article_number,
          name: v.product.name,
          size: v.size,
          colour: v.colour,
          qty,
        });
      }
    }
    lowStockList.sort((a, b) => a.qty - b.qty);
    lowStockCount = lowStockList.length;

    const topProdMap = new Map<string, { article: string; name: string; qty: number; value: number }>();
    for (const it of topItemsRes.data ?? []) {
      const key = it.article_number || it.description;
      const cur = topProdMap.get(key) ?? { article: it.article_number || "-", name: it.description, qty: 0, value: 0 };
      cur.qty += Number(it.quantity ?? 0);
      cur.value += Number(it.line_total ?? 0);
      topProdMap.set(key, cur);
    }
    topProducts = Array.from(topProdMap.values()).sort((a, b) => b.qty - a.qty).slice(0, 5);
  }

  const days = Array.from({ length: 14 }, (_, idx) => {
    const iso = addDaysISO(chartStart, idx);
    return {
      iso,
      label: new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
      value: chartMap.get(iso) ?? 0,
    };
  });
  const maxValue = Math.max(...days.map((d) => d.value), 1);
  const chartTotal = days.reduce((s, d) => s + d.value, 0);

  return (
    <div className="page-wrap">
      <PageHeader
        title={`Welcome, ${session.user.name.split(" ")[0]}`}
        subtitle={`${session.softwareDisplayName} · ${formatDate(today)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/billing" className="btn-primary btn-sm">
              <FilePlus2 className="h-3.5 w-3.5" /> New Sales Bill
            </Link>
            <Link href="/purchases" className="btn-outline btn-sm">
              <ShoppingBag className="h-3.5 w-3.5" /> New Purchase
            </Link>
            <Link href="/accounts" className="btn-outline btn-sm">
              <Wallet className="h-3.5 w-3.5" /> Receive Payment
            </Link>
            <Link href="/inventory" className="btn-outline btn-sm">
              <Boxes className="h-3.5 w-3.5" /> View Inventory
            </Link>
          </div>
        }
      />

      {!session.settings.gstin && session.user.role === "admin" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12.5px] text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Business GSTIN, address and bank details are not configured yet. Configure them in Settings before issuing GST invoices.</span>
          </div>
          <Link href="/settings" className="btn-dark btn-xs">Open Settings</Link>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Today's Sales" value={inr(todaySales, 0)} hint={`${todayInvoicesCount} bill(s) today`} icon={<BadgeIndianRupee className="h-4 w-4" />} accent="blue" />
        <StatCard label="Today's Collection" value={inr(todayCollection, 0)} hint="Payments received today" icon={<Wallet className="h-4 w-4" />} accent="green" />
        <StatCard label="Today's Purchase" value={inr(todayPurchase, 0)} hint="Recorded purchases today" icon={<ShoppingBag className="h-4 w-4" />} accent="neutral" />
        <StatCard label="Customer Outstanding" value={inr(totalCustomerOutstanding, 0)} hint={`${pendingCustomersCount} pending customer(s)`} icon={<CircleDollarSign className="h-4 w-4" />} accent={totalCustomerOutstanding > 0 ? "red" : "green"} />
        <StatCard label="Supplier Payable" value={inr(totalSupplierPayable, 0)} hint="Pending supplier balance" icon={<ReceiptIndianRupee className="h-4 w-4" />} accent={totalSupplierPayable > 0 ? "red" : "green"} />
        <StatCard label="Available Stock (Pairs)" value={totalStockPairs.toLocaleString("en-IN")} hint="Across active variants" icon={<Boxes className="h-4 w-4" />} accent="blue" />
        <StatCard label="Stock Value" value={inr(stockValue, 0)} hint="At selling rate valuation" icon={<Package className="h-4 w-4" />} accent="neutral" />
        <StatCard label="Low Stock Products" value={lowStockCount} hint={`At or below ${threshold} pairs`} icon={<AlertTriangle className="h-4 w-4" />} accent={lowStockCount > 0 ? "red" : "green"} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Sales Trend (Last 14 Days)</h2>
                <p className="text-[11.5px] text-slate-500">Daily completed sales</p>
              </div>
              <div className="text-right">
                <div className="text-[16px] font-bold text-[#101828]">{inr(chartTotal, 0)}</div>
                <div className="text-[10px] uppercase text-slate-400">14-day total</div>
              </div>
            </div>
            <div className="card-body">
              {chartTotal === 0 ? (
                <div className="flex h-[160px] items-center justify-center rounded border border-dashed border-slate-200 text-[12.5px] text-slate-400">
                  No sales recorded in the last 14 days.
                </div>
              ) : (
                <>
                  <div className="flex h-[160px] items-end gap-1.5 border-b border-slate-100 pt-4">
                    {days.map((d) => (
                      <div key={d.iso} className="group flex h-full flex-1 flex-col items-center justify-end">
                        <div className="mb-1 hidden text-[9px] font-semibold text-[#155EEF] group-hover:block">{inr(d.value, 0)}</div>
                        <div
                          className="w-full max-w-[30px] rounded-t bg-[#155EEF]/85 group-hover:bg-[#155EEF]"
                          style={{ height: `${d.value === 0 ? 2 : Math.max(6, Math.round((d.value / maxValue) * 140))}px` }}
                          title={`${d.label}: ${inr(d.value)}`}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-1.5 flex justify-between text-[9.5px] text-slate-400">
                    {days.map((d, i) => (
                      <span key={d.iso} className={i % 2 === 0 ? "flex-1 text-center" : "hidden flex-1"}>{d.label.split(" ")[0]}</span>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Recent Sales Bills</h2>
                <Link href="/invoices" className="text-[12px] font-semibold text-[#155EEF] hover:underline">View all</Link>
              </div>
              {(recentSalesRes.data ?? []).length === 0 ? (
                <EmptyState icon={<FileText className="h-5 w-5" />} title="No sales yet" description="Create a sales bill to see recent activity." />
              ) : (
                <div className="divide-y divide-slate-100">
                  {(recentSalesRes.data ?? []).map((inv: any) => (
                    <Link key={inv.id} href={`/invoices/${inv.id}`} className="flex items-center justify-between px-4 py-2.5 text-[12.5px] hover:bg-slate-50">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#101828]">{inv.invoice_number ?? "Draft"}</div>
                        <div className="truncate text-[11px] text-slate-500">{inv.customer_name} · {formatDate(inv.invoice_date)}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-semibold">{inr(inv.grand_total, 0)}</div>
                        <Badge tone={inv.payment_status === "paid" ? "success" : inv.payment_status === "partial" ? "warning" : "danger"}>
                          {PAYMENT_STATUS_LABELS[inv.payment_status] ?? inv.payment_status}
                        </Badge>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Recent Purchases</h2>
                <Link href="/purchases" className="text-[12px] font-semibold text-[#155EEF] hover:underline">View all</Link>
              </div>
              {(recentPurchasesRes.data ?? []).length === 0 ? (
                <EmptyState icon={<ShoppingBag className="h-5 w-5" />} title="No purchases yet" description="Record a supplier purchase to add stock." />
              ) : (
                <div className="divide-y divide-slate-100">
                  {(recentPurchasesRes.data ?? []).map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between px-4 py-2.5 text-[12.5px]">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#101828]">{p.purchase_number}</div>
                        <div className="truncate text-[11px] text-slate-500">{p.supplier_name} · {formatDate(p.purchase_date)}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-semibold">{inr(p.grand_total, 0)}</div>
                        <Badge tone={p.payment_status === "paid" ? "success" : p.payment_status === "partial" ? "warning" : "danger"}>
                          {p.payment_status}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        <div className="space-y-4">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Top Selling Products</h2>
              <Link href="/reports" className="text-[12px] font-semibold text-[#155EEF] hover:underline">Reports</Link>
            </div>
            {topProducts.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12px] text-slate-400">No product sales recorded yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {topProducts.map((p) => (
                  <div key={p.article} className="flex items-center justify-between px-4 py-2.5 text-[12.5px]">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#101828]">{p.name}</div>
                      <div className="text-[10.5px] text-slate-500">Art: {p.article}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold">{p.qty} prs</div>
                      <div className="text-[10.5px] text-slate-500">{inr(p.value, 0)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Pending Customer Payments</h2>
              <Link href="/customers" className="text-[12px] font-semibold text-[#155EEF] hover:underline">Customers</Link>
            </div>
            {pendingCustomers.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12px] text-slate-400">All customer accounts are settled.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {pendingCustomers.map((c) => (
                  <div key={c.name} className="flex items-center justify-between px-4 py-2.5 text-[12.5px]">
                    <span className="flex items-center gap-2 truncate font-medium text-[#101828]"><Users className="h-3.5 w-3.5 text-slate-400" /> {c.name}</span>
                    <span className="font-semibold text-red-700">{inr(c.due, 0)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Low Stock Alerts</h2>
              <Link href="/inventory" className="text-[12px] font-semibold text-[#155EEF] hover:underline">Inventory <ArrowRight className="inline h-3 w-3" /></Link>
            </div>
            {lowStockList.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12px] text-slate-400">All variants are above low-stock levels.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {lowStockList.slice(0, 6).map((v) => (
                  <div key={v.id} className="flex items-center justify-between px-4 py-2.5 text-[12.5px]">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#101828]">{v.name}</div>
                      <div className="text-[10.5px] text-slate-500">{v.article} · Size {v.size || "-"} · {v.colour || "-"}</div>
                    </div>
                    <Badge tone={v.qty <= 0 ? "danger" : "warning"}>{v.qty} prs</Badge>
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
