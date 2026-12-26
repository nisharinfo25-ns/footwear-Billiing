import { getSession } from "@/lib/auth/session";
import { query, queryOne } from "@/lib/db";
import {
  ReportsWorkspace,
  type CustomerReport,
  type GstRateReport,
  type MonthlyReport,
  type ProductReport,
  type ReportSummary,
  type StockReport,
} from "@/components/reports/reports-workspace";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchDetailedReportDatasets } from "@/lib/reports-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports" };

export default async function ReportsPage({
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

  const where: string[] = ["i.company_id=$1", "i.status='issued'"];
  const values: unknown[] = [companyId];
  if (from) {
    values.push(from);
    where.push(`i.invoice_date >= $${values.length}`);
  }
  if (to) {
    values.push(to);
    where.push(`i.invoice_date <= $${values.length}`);
  }
  const whereSql = where.join(" and ");

  let summary: ReportSummary | null = null;
  let rateWise: GstRateReport[] = [];
  let monthly: MonthlyReport[] = [];
  let customers: CustomerReport[] = [];
  let products: ProductReport[] = [];
  let stock: StockReport[] = [];
  let extras: {
    purchaseCount: number;
    purchaseTotal: string;
    purchaseDue: string;
    collectionsTotal: string;
    expensesTotal: string;
    cogsTotal: string;
    grossProfit: string;
    manualStockPairs?: number;
    openingStockPairs?: number;
    purchaseStockInPairs?: number;
    adjustmentPairs?: number;
    customerLedgers?: Array<{ name: string; opening: number; billed: number; received: number; closing: number }>;
    movements: Array<{ date: string; article: string; product: string; type: string; qty: number; ref: string }>;
  } = {
    purchaseCount: 0,
    purchaseTotal: "0",
    purchaseDue: "0",
    collectionsTotal: "0",
    expensesTotal: "0",
    cogsTotal: "0",
    grossProfit: "0",
    movements: [],
  };

  let detailedReports: Awaited<ReturnType<typeof fetchDetailedReportDatasets>> = {
    salesLines: [],
    purchaseLines: [],
    stockCatalogues: [],
    stockMovements: [],
    warnings: [],
  };

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    detailedReports = await fetchDetailedReportDatasets(supabase, companyId);
    const pFrom = from || "2000-01-01";
    const pTo = to || "2099-12-31";
    const threshold = Number(session.settings.low_stock_threshold ?? 6) || 6;

    const [{ data: rpcData }, varRes, payRes, expRes, purRes, movRes] = await Promise.all([
      supabase.rpc("rpc_reports_summary", { p_from: pFrom, p_to: pTo }),
      supabase
        .from("product_variants")
        .select("id, size, colour, stock_quantity, wholesale_rate, purchase_rate, low_stock_level, product:products!inner(name, article_number, wholesale_rate, purchase_rate, low_stock_level)")
        .eq("company_id", companyId)
        .limit(5000),
      (() => {
        let req = supabase.from("payments").select("amount").eq("company_id", companyId).limit(5000);
        if (from) req = req.gte("paid_at", from);
        if (to) req = req.lte("paid_at", to);
        return req;
      })(),
      (() => {
        let req = supabase.from("expenses").select("amount").eq("company_id", companyId).limit(5000);
        if (from) req = req.gte("expense_date", from);
        if (to) req = req.lte("expense_date", to);
        return req;
      })(),
      (async () => {
        try {
          let req = supabase
            .from("purchases")
            .select("grand_total, balance_due")
            .eq("company_id", companyId)
            .neq("status", "cancelled")
            .limit(5000);
          if (from) req = req.gte("purchase_date", from);
          if (to) req = req.lte("purchase_date", to);
          return await req;
        } catch {
          return { data: [] };
        }
      })(),
      (async () => {
        try {
          let req = supabase
            .from("stock_movements")
            .select("created_at, movement_type, quantity, reference_number, variant:product_variants(product:products(name, article_number))")
            .eq("company_id", companyId)
            .order("created_at", { ascending: false })
            .limit(300);
          if (from) req = req.gte("created_at", `${from}T00:00:00`);
          if (to) req = req.lte("created_at", `${to}T23:59:59`);
          return await req;
        } catch {
          return { data: [] };
        }
      })(),
    ]);

    const purRows = ((purRes as any)?.data ?? []) as Array<{ grand_total?: number; net_amount?: number; balance_due: number }>;
    const collectionsTotal = (payRes.data ?? []).reduce((s: number, r: any) => s + Number(r.amount ?? 0), 0);
    const expensesTotal = (expRes.data ?? []).reduce((s: number, r: any) => s + Number(r.amount ?? 0), 0);
    const purchaseTotal = purRows.reduce((s, r) => s + Number(r.grand_total ?? r.net_amount ?? 0), 0);
    const purchaseDue = purRows.reduce((s, r) => s + Number(r.balance_due ?? 0), 0);
    const movList = ((movRes as any)?.data ?? []).map((m: any) => ({
      date: String(m.created_at ?? "").slice(0, 10),
      article: m.variant?.product?.article_number ?? "-",
      product: m.variant?.product?.name ?? "-",
      type: m.movement_type ?? "-",
      qty: Number(m.quantity ?? 0),
      ref: m.reference_number ?? "-",
    }));
    const manualStockPairs = movList.filter((m: any) => m.type === "manual_stock_entry").reduce((s: number, m: any) => s + m.qty, 0);
    const openingStockPairs = movList.filter((m: any) => m.type === "opening").reduce((s: number, m: any) => s + m.qty, 0);
    const purchaseStockInPairs = movList.filter((m: any) => m.type === "purchase").reduce((s: number, m: any) => s + m.qty, 0);
    const adjustmentPairs = movList.filter((m: any) => m.type === "adjustment" || m.type === "reversal").reduce((s: number, m: any) => s + m.qty, 0);

    // All Customers Ledger Summary (opening before 'from' + period billed/received + closing)
    let customerLedgers: Array<{ name: string; opening: number; billed: number; received: number; closing: number }> = [];
    try {
      const [{ data: custRows }, { data: ledRows }] = await Promise.all([
        supabase.from("customers").select("id, name, opening_balance").eq("company_id", companyId).eq("active", true).order("name").limit(2000),
        supabase.from("customer_ledger_entries").select("customer_id, entry_date, debit, credit").eq("company_id", companyId).limit(10000),
      ]);
      const byCust = new Map<string, { opening: number; billed: number; received: number }>();
      for (const c of custRows ?? []) {
        byCust.set(c.id, { opening: Number(c.opening_balance ?? 0), billed: 0, received: 0 });
      }
      for (const e of ledRows ?? []) {
        const cur = byCust.get(e.customer_id);
        if (!cur) continue;
        const dt = String(e.entry_date ?? "");
        const deb = Number(e.debit ?? 0);
        const cred = Number(e.credit ?? 0);
        if (from && dt < from) {
          cur.opening += deb - cred;
        } else if (!to || dt <= to) {
          cur.billed += deb;
          cur.received += cred;
        }
      }
      customerLedgers = (custRows ?? []).map((c: any) => {
        const cur = byCust.get(c.id) ?? { opening: 0, billed: 0, received: 0 };
        return {
          name: c.name,
          opening: cur.opening,
          billed: cur.billed,
          received: cur.received,
          closing: cur.opening + cur.billed - cur.received,
        };
      });
    } catch {
      customerLedgers = [];
    }

    extras = {
      purchaseCount: purRows.length,
      purchaseTotal: purchaseTotal.toFixed(2),
      purchaseDue: purchaseDue.toFixed(2),
      collectionsTotal: collectionsTotal.toFixed(2),
      expensesTotal: expensesTotal.toFixed(2),
      cogsTotal: "0",
      grossProfit: "0",
      manualStockPairs,
      openingStockPairs,
      purchaseStockInPairs,
      adjustmentPairs,
      customerLedgers,
      movements: movList,
    };

    // Fetch invoices & items in pages to populate monthly, product, and full summary fields (>1000 records safe)
    const allInvoices: any[] = [];
    for (let offset = 0; offset < 10000; offset += 1000) {
      let req = supabase
        .from("invoices")
        .select("id, invoice_date, subtotal, discount_total, taxable_total, cgst_total, sgst_total, igst_total, gst_total, additional_charges, grand_total, amount_received, balance_due")
        .eq("company_id", companyId)
        .eq("status", "issued")
        .range(offset, offset + 999);
      if (from) req = req.gte("invoice_date", from);
      if (to) req = req.lte("invoice_date", to);
      const { data } = await req;
      const batch = data ?? [];
      allInvoices.push(...batch);
      if (batch.length < 1000) break;
    }

    let subtotal = 0;
    let discount = 0;
    let additional = 0;
    let nonZeroCount = 0;
    const monthMap = new Map<string, { invoices: number; taxable: number; gst: number; total: number; due: number }>();

    for (const inv of allInvoices) {
      subtotal += Number(inv.subtotal ?? 0);
      discount += Number(inv.discount_total ?? 0);
      additional += Number(inv.additional_charges ?? 0);
      if (Number(inv.grand_total ?? 0) > 0) nonZeroCount += 1;
      const m = String(inv.invoice_date).slice(0, 7);
      const cur = monthMap.get(m) ?? { invoices: 0, taxable: 0, gst: 0, total: 0, due: 0 };
      cur.invoices += 1;
      cur.taxable += Number(inv.taxable_total ?? 0);
      cur.gst += Number(inv.gst_total ?? 0);
      cur.total += Number(inv.grand_total ?? 0);
      cur.due += Number(inv.balance_due ?? 0);
      monthMap.set(m, cur);
    }

    const t = rpcData?.totals ?? {};
    const grandTotalNum = Number(t.grandTotal ?? 0);
    summary = {
      invoice_count: Number(t.invoiceCount ?? allInvoices.length),
      subtotal: subtotal.toFixed(2),
      discount: discount.toFixed(2),
      taxable: String(t.taxableTotal ?? 0),
      cgst: String(t.cgstTotal ?? 0),
      sgst: String(t.sgstTotal ?? 0),
      igst: String(t.igstTotal ?? 0),
      gst: String(t.gstTotal ?? 0),
      additional: additional.toFixed(2),
      total: String(t.grandTotal ?? 0),
      received: String(t.amountReceived ?? 0),
      due: String(t.balanceDue ?? 0),
      average: (nonZeroCount > 0 ? grandTotalNum / nonZeroCount : 0).toFixed(2),
    };

    rateWise = ((rpcData?.gstSlabs ?? []) as any[]).map((r) => ({
      gst_rate: String(r.gst_rate ?? 0),
      taxable: String(r.taxable_amount ?? 0),
      cgst: String(r.cgst_amount ?? 0),
      sgst: String(r.sgst_amount ?? 0),
      igst: String(r.igst_amount ?? 0),
      gst: String(r.gst_amount ?? 0),
      total: String(r.line_total ?? 0),
      quantity: "0",
    }));

    monthly = Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({
        month,
        invoices: v.invoices,
        taxable: v.taxable.toFixed(2),
        gst: v.gst.toFixed(2),
        total: v.total.toFixed(2),
        due: v.due.toFixed(2),
      }));

    customers = ((rpcData?.customerSummary ?? []) as any[]).map((c) => ({
      name: c.customer_name,
      gstin: c.customer_gstin ?? "",
      invoices: Number(c.invoice_count ?? 0),
      taxable: "0",
      gst: "0",
      total: String(c.total_sales ?? 0),
      due: String(c.balance_due ?? 0),
    }));

    let prodReq = supabase
      .from("invoice_items")
      .select("description, article_number, size, colour, quantity, taxable_amount, gst_amount, line_total, invoice:invoices!inner(status, invoice_date)")
      .eq("company_id", companyId)
      .eq("invoices.status", "issued")
      .limit(5000);
    if (from) prodReq = prodReq.gte("invoices.invoice_date", from);
    if (to) prodReq = prodReq.lte("invoices.invoice_date", to);
    const { data: itemRows } = await prodReq;

    const prodMap = new Map<string, { name: string; article_number: string; size: string; colour: string; qty: number; taxable: number; gst: number; total: number }>();
    for (const it of itemRows ?? []) {
      const key = `${it.description}|${it.article_number}|${it.size}|${it.colour}`;
      const cur = prodMap.get(key) ?? {
        name: it.description,
        article_number: it.article_number ?? "",
        size: it.size ?? "",
        colour: it.colour ?? "",
        qty: 0,
        taxable: 0,
        gst: 0,
        total: 0,
      };
      cur.qty += Number(it.quantity ?? 0);
      cur.taxable += Number(it.taxable_amount ?? 0);
      cur.gst += Number(it.gst_amount ?? 0);
      cur.total += Number(it.line_total ?? 0);
      prodMap.set(key, cur);
    }
    products = Array.from(prodMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 100)
      .map((p) => ({
        name: p.name,
        article_number: p.article_number,
        size: p.size,
        colour: p.colour,
        quantity: p.qty.toFixed(3),
        taxable: p.taxable.toFixed(2),
        gst: p.gst.toFixed(2),
        total: p.total.toFixed(2),
      }));

    stock = (varRes.data ?? [])
      .map((v: any) => {
        const rate = Number(v.wholesale_rate ?? v.product.wholesale_rate ?? 0);
        const qty = Number(v.stock_quantity ?? 0);
        return {
          product: v.product.name,
          article_number: v.product.article_number,
          size: v.size,
          colour: v.colour,
          stock: String(qty),
          rate: String(rate),
          value: (qty * rate).toFixed(2),
          low_level: String(v.low_stock_level ?? v.product.low_stock_level ?? threshold),
        };
      })
      .sort(
        (a, b) =>
          a.product.localeCompare(b.product) ||
          a.article_number.localeCompare(b.article_number) ||
          a.size.localeCompare(b.size, undefined, { numeric: true }),
      );
  } else {
    [summary, rateWise, monthly, customers, products, stock] = await Promise.all([
      queryOne<ReportSummary>(
        `select count(*)::int as invoice_count,
                coalesce(sum(i.subtotal),0)::text as subtotal,
                coalesce(sum(i.discount_total),0)::text as discount,
                coalesce(sum(i.taxable_total),0)::text as taxable,
                coalesce(sum(i.cgst_total),0)::text as cgst,
                coalesce(sum(i.sgst_total),0)::text as sgst,
                coalesce(sum(i.igst_total),0)::text as igst,
                coalesce(sum(i.gst_total),0)::text as gst,
                coalesce(sum(i.additional_charges),0)::text as additional,
                coalesce(sum(i.grand_total),0)::text as total,
                coalesce(sum(i.amount_received),0)::text as received,
                coalesce(sum(i.balance_due),0)::text as due,
                coalesce(avg(nullif(i.grand_total,0)),0)::text as average
           from invoices i where ${whereSql}`,
        values,
      ),
      query<GstRateReport>(
        `select it.gst_rate::text as gst_rate,
                sum(it.taxable_amount)::text as taxable,
                sum(it.cgst_amount)::text as cgst,
                sum(it.sgst_amount)::text as sgst,
                sum(it.igst_amount)::text as igst,
                sum(it.gst_amount)::text as gst,
                sum(it.line_total)::text as total,
                sum(it.quantity)::text as quantity
           from invoice_items it
           join invoices i on i.id = it.invoice_id
          where ${whereSql}
          group by it.gst_rate
          order by it.gst_rate asc`,
        values,
      ),
      query<MonthlyReport>(
        `select to_char(i.invoice_date,'YYYY-MM') as month,
                count(*)::int as invoices,
                sum(i.taxable_total)::text as taxable,
                sum(i.gst_total)::text as gst,
                sum(i.grand_total)::text as total,
                sum(i.balance_due)::text as due
           from invoices i
          where ${whereSql}
          group by 1
          order by 1 asc`,
        values,
      ),
      query<CustomerReport>(
        `select i.customer_name as name, coalesce(i.customer_gstin,'') as gstin,
                count(*)::int as invoices,
                sum(i.taxable_total)::text as taxable,
                sum(i.gst_total)::text as gst,
                sum(i.grand_total)::text as total,
                sum(i.balance_due)::text as due
           from invoices i
          where ${whereSql}
          group by i.customer_name, i.customer_gstin
          order by sum(i.grand_total) desc
          limit 60`,
        values,
      ),
      query<ProductReport>(
        `select it.description as name, it.article_number, it.size, it.colour,
                sum(it.quantity)::text as quantity,
                sum(it.taxable_amount)::text as taxable,
                sum(it.gst_amount)::text as gst,
                sum(it.line_total)::text as total
           from invoice_items it
           join invoices i on i.id = it.invoice_id
          where ${whereSql}
          group by it.description, it.article_number, it.size, it.colour
          order by sum(it.line_total) desc
          limit 100`,
        values,
      ),
      query<StockReport>(
        `select p.name as product, p.article_number, v.size, v.colour,
                v.stock_quantity::text as stock,
                v.wholesale_rate::text as rate,
                (v.stock_quantity * v.wholesale_rate)::text as value,
                coalesce(v.low_stock_level, p.low_stock_level, $2)::text as low_level
           from product_variants v
           join products p on p.id = v.product_id
          where v.company_id = $1
          order by p.name asc, p.article_number asc,
                   (v.size ~ '^[0-9]+$') desc, v.size asc`,
        [companyId, Number(session.settings.low_stock_threshold ?? 6) || 6],
      ),
    ]);
  }

  return (
    <ReportsWorkspace
      summary={
        summary ?? {
          invoice_count: 0,
          subtotal: "0",
          discount: "0",
          taxable: "0",
          cgst: "0",
          sgst: "0",
          igst: "0",
          gst: "0",
          additional: "0",
          total: "0",
          received: "0",
          due: "0",
          average: "0",
        }
      }
      rateWise={rateWise}
      monthly={monthly}
      customers={customers}
      products={products}
      stock={stock}
      extras={extras}
      from={from}
      to={to}
      company={{
        name: session.companyName,
        gstin: session.settings.gstin,
        city: session.settings.city,
        state: session.settings.state,
        logoUrl: session.settings.logo_url,
        addressLine1: session.settings.address_line1,
        addressLine2: session.settings.address_line2,
        phone: session.settings.phone,
        email: session.settings.email,
      }}
      salesLines={detailedReports.salesLines}
      purchaseLines={detailedReports.purchaseLines}
      stockCatalogues={detailedReports.stockCatalogues}
      stockMovements={detailedReports.stockMovements}
      dataWarnings={detailedReports.warnings}
    />
  );
}
