import Link from "next/link";
import { ArrowRight, FileText, Search, ShieldAlert, Truck } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { query, queryOne } from "@/lib/db";
import { Badge, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { formatDate } from "@/lib/dates";
import { inr } from "@/lib/money";
import { escapeLike } from "@/lib/validation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Demo E-Way Bills" };

type Row = {
  id: string;
  demo_reference: string;
  status: string;
  transport_mode: string | null;
  transporter_name: string | null;
  vehicle_number: string | null;
  distance_km: string | null;
  generated_at: string | null;
  invoice_id: string;
  invoice_number: string | null;
  invoice_date: string;
  customer_name: string;
  grand_total: string;
};

const PAGE_SIZE = 40;

export default async function EwayListPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; from?: string; to?: string; page?: string }>;
}) {
  const session = await getSession();
  if (!session) return null;
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const status = sp.status ?? "all";
  const from = sp.from ?? "";
  const to = sp.to ?? "";
  const page = Math.max(1, Number(sp.page ?? 1) || 1);

  const where: string[] = ["e.company_id=$1"];
  const values: unknown[] = [session.companyId];
  if (q) {
    values.push(`%${escapeLike(q)}%`);
    where.push(`(e.demo_reference ilike $${values.length} or coalesce(i.invoice_number,'') ilike $${values.length} or i.customer_name ilike $${values.length} or coalesce(e.vehicle_number,'') ilike $${values.length})`);
  }
  if (status === "pending") {
    where.push(`i.eway_status in ('transport_pending','ready_to_generate')`);
  } else if (status === "demo_generated") {
    where.push(`e.status='demo_generated'`);
  } else if (status === "demo_cancelled") {
    where.push(`e.status='demo_cancelled'`);
  }
  if (from) {
    values.push(from);
    where.push(`e.generated_at::date >= $${values.length}`);
  }
  if (to) {
    values.push(to);
    where.push(`e.generated_at::date <= $${values.length}`);
  }
  const whereSql = where.join(" and ");

  let rows: Row[] = [];
  let stats: { generated: number; cancelled: number; pending: number; total: string } | null = null;
  let pendingRows: Array<{
    id: string;
    invoice_number: string | null;
    invoice_date: string;
    customer_name: string;
    grand_total: string;
    eway_status: string;
  }> = [];

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const offset = (page - 1) * PAGE_SIZE;

    let ewayReq = supabase
      .from("eway_bills")
      .select(
        "id, demo_reference, status, transport_mode, transporter_name, vehicle_number, distance_km, generated_at, invoice_id, invoice:invoices!inner(invoice_number, invoice_date, customer_name, grand_total, eway_status)",
      )
      .eq("company_id", session.companyId)
      .order("created_at", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (q) {
      const clean = q.replace(/[,%()]/g, " ").trim();
      if (clean) {
        ewayReq = ewayReq.or(
          `demo_reference.ilike.%${clean}%,vehicle_number.ilike.%${clean}%,invoices.invoice_number.ilike.%${clean}%,invoices.customer_name.ilike.%${clean}%`,
        );
      }
    }
    if (status === "demo_generated") ewayReq = ewayReq.eq("status", "demo_generated");
    else if (status === "demo_cancelled") ewayReq = ewayReq.eq("status", "demo_cancelled");
    if (from) ewayReq = ewayReq.gte("generated_at", `${from}T00:00:00Z`);
    if (to) ewayReq = ewayReq.lte("generated_at", `${to}T23:59:59Z`);

    const [listRes, genCountRes, canCountRes, pendCountRes, relValRes, pendListRes] = await Promise.all([
      ewayReq,
      supabase.from("eway_bills").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).eq("status", "demo_generated"),
      supabase.from("eway_bills").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).eq("status", "demo_cancelled"),
      supabase.from("invoices").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).eq("status", "issued").in("eway_status", ["transport_pending", "ready_to_generate"]),
      supabase.from("invoices").select("grand_total").eq("company_id", session.companyId).eq("status", "issued").neq("eway_status", "not_required").limit(5000),
      supabase.from("invoices").select("id, invoice_number, invoice_date, customer_name, grand_total, eway_status").eq("company_id", session.companyId).eq("status", "issued").in("eway_status", ["transport_pending", "ready_to_generate"]).order("invoice_date", { ascending: false }).limit(8),
    ]);

    rows = (listRes.data ?? []).map((e: any) => ({
      id: e.id,
      demo_reference: e.demo_reference,
      status: e.status,
      transport_mode: e.transport_mode,
      transporter_name: e.transporter_name,
      vehicle_number: e.vehicle_number,
      distance_km: e.distance_km === null ? null : String(e.distance_km),
      generated_at: e.generated_at,
      invoice_id: e.invoice_id,
      invoice_number: e.invoice?.invoice_number ?? null,
      invoice_date: e.invoice?.invoice_date ?? "",
      customer_name: e.invoice?.customer_name ?? "",
      grand_total: String(e.invoice?.grand_total ?? 0),
    }));

    const relTotal = (relValRes.data ?? []).reduce((s, r: any) => s + Number(r.grand_total ?? 0), 0);
    stats = {
      generated: Number(genCountRes.count ?? 0),
      cancelled: Number(canCountRes.count ?? 0),
      pending: Number(pendCountRes.count ?? 0),
      total: relTotal.toFixed(2),
    };
    pendingRows = (pendListRes.data ?? []) as any[];
  } else {
    [rows, stats] = await Promise.all([
      query<Row>(
        `select e.id, e.demo_reference, e.status, e.transport_mode, e.transporter_name,
                e.vehicle_number, e.distance_km, e.generated_at, e.invoice_id,
                i.invoice_number, i.invoice_date, i.customer_name, i.grand_total
           from eway_bills e join invoices i on i.id=e.invoice_id
          where ${whereSql}
          order by e.created_at desc
          limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`,
        values,
      ),
      queryOne<{ generated: number; cancelled: number; pending: number; total: string }>(
        `select
          (select count(*)::int from eway_bills where company_id=$1 and status='demo_generated') as generated,
          (select count(*)::int from eway_bills where company_id=$1 and status='demo_cancelled') as cancelled,
          (select count(*)::int from invoices where company_id=$1 and status='issued' and eway_status in ('transport_pending','ready_to_generate')) as pending,
          (select coalesce(sum(grand_total),0)::text from invoices where company_id=$1 and status='issued' and eway_status <> 'not_required') as total`,
        [session.companyId],
      ),
    ]);

    pendingRows = await query<{
      id: string;
      invoice_number: string | null;
      invoice_date: string;
      customer_name: string;
      grand_total: string;
      eway_status: string;
    }>(
      `select id, invoice_number, invoice_date, customer_name, grand_total, eway_status
         from invoices
        where company_id=$1 and status='issued'
          and eway_status in ('transport_pending','ready_to_generate')
        order by invoice_date desc limit 8`,
      [session.companyId],
    );
  }

  return (
    <div className="page-wrap">
      <PageHeader
        title="E-Way Bills"
        subtitle="Demonstration e-way records generated from issued invoices. Not government-issued and not valid for transport."
        actions={
          <Link href="/invoices" className="btn-outline">
            <FileText className="h-4 w-4" /> Invoice History
          </Link>
        }
      />

      <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          E-Way Bills in this app are demo records only. The reference number, QR code and validity are internally
          generated and have no legal standing. Use the official GST E-Way Bill portal for real transport documents.
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Demo Generated" value={Number(stats?.generated ?? 0)} hint="Internal demonstration records" accent="green" icon={<Truck className="h-4 w-4" />} />
        <StatCard label="Pending Transport" value={Number(stats?.pending ?? 0)} hint="Issued invoices awaiting transport" accent="gold" />
        <StatCard label="Demo Cancelled" value={Number(stats?.cancelled ?? 0)} hint="Cancelled demonstration records" accent="neutral" />
        <StatCard label="Related Invoice Value" value={inr(stats?.total ?? 0, 0)} hint="Invoices marked for e-way" accent="blue" />
      </div>

      {pendingRows.length > 0 ? (
        <section className="card mt-4">
          <div className="card-header">
            <h2 className="card-title">Awaiting demo e-way bill</h2>
            <Badge tone="warning">{pendingRows.length} recent</Badge>
          </div>
          <div className="divide-y divide-ink-100">
            {pendingRows.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[12.5px]">
                <span className="font-semibold text-ink-800">{row.invoice_number}</span>
                <span className="text-ink-400">{formatDate(row.invoice_date)}</span>
                <span className="min-w-0 flex-1 truncate text-ink-600">{row.customer_name}</span>
                <span className="font-semibold text-ink-800">{inr(row.grand_total)}</span>
                <Link href={`/invoices/${row.id}`} className="btn-outline btn-xs">Open invoice</Link>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <form method="get" className="card mt-4 p-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-4 xl:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <input name="q" defaultValue={q} className="input pl-8" placeholder="Reference, invoice no., customer or vehicle" />
          </div>
          <select name="status" defaultValue={status} className="select">
            <option value="all">All records</option>
            <option value="demo_generated">Demo generated</option>
            <option value="demo_cancelled">Demo cancelled</option>
          </select>
          <input type="date" name="from" defaultValue={from} className="input" title="Generated from" />
          <input type="date" name="to" defaultValue={to} className="input" title="Generated to" />
        </div>
        <div className="mt-2 flex justify-end gap-2">
          <Link href="/eway" className="btn-ghost btn-sm">Clear</Link>
          <button type="submit" className="btn-dark btn-sm">Apply filters</button>
        </div>
      </form>

      <section className="card mt-4">
        {rows.length === 0 ? (
          <EmptyState
            icon={<Truck className="h-5 w-5" />}
            title="No demo e-way bills found"
            description="Generate a demo e-way bill from an issued invoice after entering transport details."
            action={<Link href="/invoices" className="btn-primary btn-sm"><FileText className="h-3.5 w-3.5" /> Open invoices</Link>}
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Demo reference</th>
                  <th>Generated</th>
                  <th>Invoice</th>
                  <th>Customer</th>
                  <th>Transport</th>
                  <th className="text-right">Invoice value</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="font-semibold text-ink-900">
                      <div>{row.demo_reference}</div>
                      <div className="text-[10px] uppercase tracking-wide text-red-600">Demo only</div>
                    </td>
                    <td className="whitespace-nowrap">{formatDate(row.generated_at)}</td>
                    <td>
                      <Link href={`/invoices/${row.invoice_id}`} className="font-semibold text-gold-700 hover:underline">
                        {row.invoice_number}
                      </Link>
                      <div className="text-[10.5px] text-ink-400">{formatDate(row.invoice_date)}</div>
                    </td>
                    <td className="max-w-[180px] truncate">{row.customer_name}</td>
                    <td className="max-w-[200px]">
                      <div className="truncate text-[12px]">{row.transporter_name || "-"}</div>
                      <div className="text-[10.5px] text-ink-400">
                        {[row.transport_mode, row.vehicle_number, row.distance_km ? `${row.distance_km} km` : null].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="text-right font-semibold">{inr(row.grand_total)}</td>
                    <td>
                      <Badge tone={row.status === "demo_generated" ? "success" : "danger"}>
                        {row.status === "demo_generated" ? "Demo generated" : "Demo cancelled"}
                      </Badge>
                    </td>
                    <td className="text-right">
                      <Link href={`/eway/${row.id}`} className="inline-flex items-center gap-1 text-[12px] font-semibold text-gold-700 hover:underline">
                        Open <ArrowRight className="h-3 w-3" />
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
  );
}
