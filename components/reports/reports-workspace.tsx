"use client";

import { useMemo } from "react";
import { BarChart3, CalendarRange, Download, FileSpreadsheet, Printer, TrendingUp } from "lucide-react";
import { StatCard } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { formatDate, todayIST } from "@/lib/dates";
import { inr, num } from "@/lib/money";
import { downloadPdf } from "@/lib/pdf";

export type ReportSummary = {
  invoice_count: number;
  subtotal: string;
  discount: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  gst: string;
  additional: string;
  total: string;
  received: string;
  due: string;
  average: string;
};

export type GstRateReport = {
  gst_rate: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  gst: string;
  total: string;
  quantity: string;
};

export type MonthlyReport = {
  month: string;
  invoices: number;
  taxable: string;
  gst: string;
  total: string;
  due: string;
};

export type CustomerReport = {
  name: string;
  gstin: string;
  invoices: number;
  taxable: string;
  gst: string;
  total: string;
  due: string;
};

export type ProductReport = {
  name: string;
  article_number: string;
  size: string;
  colour: string;
  quantity: string;
  taxable: string;
  gst: string;
  total: string;
};

export type StockReport = {
  product: string;
  article_number: string;
  size: string;
  colour: string;
  stock: string;
  rate: string;
  value: string;
  low_level: string;
};

function monthName(month: string) {
  const [year, m] = month.split("-").map(Number);
  if (!year || !m) return month;
  return new Date(Date.UTC(year, m - 1, 1)).toLocaleString("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function ReportsWorkspace({
  summary,
  rateWise,
  monthly,
  customers,
  products,
  stock,
  extras,
  from,
  to,
  company,
}: {
  summary: ReportSummary;
  rateWise: GstRateReport[];
  monthly: MonthlyReport[];
  customers: CustomerReport[];
  products: ProductReport[];
  stock: StockReport[];
  extras?: {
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
  };
  from: string;
  to: string;
  company: { name: string; gstin: string | null; city: string | null; state: string | null };
}) {
  const periodLabel = from || to
    ? `${from ? formatDate(from) : "Opening"} to ${to ? formatDate(to) : formatDate(todayIST())}`
    : "All time";

  const stockValue = useMemo(() => stock.reduce((sum, row) => sum + num(row.value), 0), [stock]);
  const lowStock = useMemo(
    () => stock.filter((row) => num(row.stock) <= num(row.low_level)).length,
    [stock],
  );
  const totalQuantity = useMemo(() => stock.reduce((sum, row) => sum + num(row.stock), 0), [stock]);

  async function exportExcel() {
    try {
      const XLSX = await import("xlsx");
      const workbook = XLSX.utils.book_new();

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet([
          { Particulars: "Business", Value: company.name },
          { Particulars: "GSTIN", Value: company.gstin ?? "" },
          { Particulars: "Period", Value: periodLabel },
          { Particulars: "Issued invoices", Value: summary.invoice_count },
          { Particulars: "Taxable value", Value: num(summary.taxable) },
          { Particulars: "CGST", Value: num(summary.cgst) },
          { Particulars: "SGST", Value: num(summary.sgst) },
          { Particulars: "IGST", Value: num(summary.igst) },
          { Particulars: "Total GST", Value: num(summary.gst) },
          { Particulars: "Invoice total", Value: num(summary.total) },
          { Particulars: "Amount received", Value: num(summary.received) },
          { Particulars: "Balance due", Value: num(summary.due) },
        ]),
        "Summary",
      );

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(
          rateWise.map((row) => ({
            "GST Rate %": num(row.gst_rate),
            Quantity: num(row.quantity),
            Taxable: num(row.taxable),
            CGST: num(row.cgst),
            SGST: num(row.sgst),
            IGST: num(row.igst),
            "Total GST": num(row.gst),
            "Line total": num(row.total),
          })),
        ),
        "GST Rate-wise",
      );

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(
          monthly.map((row) => ({
            Month: monthName(row.month),
            Invoices: row.invoices,
            Taxable: num(row.taxable),
            GST: num(row.gst),
            Total: num(row.total),
            Due: num(row.due),
          })),
        ),
        "Monthly Sales",
      );

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(
          customers.map((row) => ({
            Customer: row.name,
            GSTIN: row.gstin,
            Invoices: row.invoices,
            Taxable: num(row.taxable),
            GST: num(row.gst),
            Total: num(row.total),
            Due: num(row.due),
          })),
        ),
        "Customers",
      );

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(
          products.map((row) => ({
            Product: row.name,
            Article: row.article_number,
            Size: row.size,
            Colour: row.colour,
            Quantity: num(row.quantity),
            Taxable: num(row.taxable),
            GST: num(row.gst),
            Total: num(row.total),
          })),
        ),
        "Products",
      );

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(
          stock.map((row) => ({
            Product: row.product,
            Article: row.article_number,
            Size: row.size,
            Colour: row.colour,
            Stock: num(row.stock),
            "Wholesale rate": num(row.rate),
            "Stock value": num(row.value),
            "Low level": num(row.low_level),
          })),
        ),
        "Stock",
      );

      if (extras?.customerLedgers && extras.customerLedgers.length > 0) {
        XLSX.utils.book_append_sheet(
          workbook,
          XLSX.utils.json_to_sheet(
            extras.customerLedgers.map((c) => ({
              Customer: c.name,
              Opening_Balance: c.opening,
              Total_Billed: c.billed,
              Total_Received: c.received,
              Closing_Balance: c.closing,
            })),
          ),
          "All Customers Ledger",
        );
      }

      const suffix = `${from || "all"}_${to || "all"}`;
      XLSX.writeFile(workbook, `sales-report-${suffix}.xlsx`);
      toast("Excel report downloaded.");
    } catch {
      toast("Could not build the Excel workbook.", "error");
    }
  }

  return (
    <div className="page-wrap">
      <div className="no-print mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Reports</h1>
          <p className="page-subtitle">Sales, GST, customer, product and stock analysis for the selected period.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print
          </button>
          <button
            className="btn-outline"
            onClick={() => void downloadPdf("report-sheet-pdf", `report-${from || "all"}-${to || "all"}.pdf`)}
          >
            <Download className="h-4 w-4" /> Download PDF
          </button>
          <button className="btn-primary" onClick={exportExcel}>
            <FileSpreadsheet className="h-4 w-4" /> Download Excel
          </button>
        </div>
      </div>

      <div className="no-print grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Issued Invoices" value={summary.invoice_count.toLocaleString("en-IN")} hint={periodLabel} accent="blue" icon={<BarChart3 className="h-4 w-4" />} />
        <StatCard label="Invoice Value" value={inr(summary.total, 0)} hint={`Taxable ${inr(summary.taxable, 0)}`} accent="gold" icon={<TrendingUp className="h-4 w-4" />} />
        <StatCard label="GST Collected" value={inr(summary.gst, 0)} hint={`CGST ${inr(summary.cgst, 0)} · SGST ${inr(summary.sgst, 0)} · IGST ${inr(summary.igst, 0)}`} accent="green" />
        <StatCard label="Stock Value" value={inr(stockValue, 0)} hint={`${totalQuantity.toLocaleString("en-IN")} pairs · ${lowStock} low-stock variants`} accent={lowStock > 0 ? "red" : "neutral"} />
      </div>

      <form method="get" className="no-print card mt-4 flex flex-wrap items-end gap-2 p-3">
        <div className="flex items-center gap-2 text-[12px] font-semibold text-ink-500">
          <CalendarRange className="h-4 w-4 text-gold-600" /> Report period
        </div>
        <div>
          <label className="label">From</label>
          <input type="date" name="from" defaultValue={from} className="input" />
        </div>
        <div>
          <label className="label">To</label>
          <input type="date" name="to" defaultValue={to} className="input" />
        </div>
        <button type="submit" className="btn-dark btn-sm">Apply</button>
        <a href="/reports" className="btn-ghost btn-sm">All time</a>
        {(() => {
          const today = todayIST();
          const dt = new Date(`${today}T00:00:00Z`);
          const fmt = (x: Date) => x.toISOString().slice(0, 10);
          const yesterday = fmt(new Date(dt.getTime() - 86400000));
          const day = dt.getUTCDay();
          const weekStart = fmt(new Date(dt.getTime() - ((day === 0 ? 6 : day - 1) * 86400000)));
          const lastWeekEnd = fmt(new Date(new Date(`${weekStart}T00:00:00Z`).getTime() - 86400000));
          const lastWeekStart = fmt(new Date(new Date(`${lastWeekEnd}T00:00:00Z`).getTime() - 6 * 86400000));
          const monthStart = `${today.slice(0, 7)}-01`;
          const prevMonthEnd = fmt(new Date(new Date(`${monthStart}T00:00:00Z`).getTime() - 86400000));
          const prevMonthStart = `${prevMonthEnd.slice(0, 7)}-01`;
          const yr = Number(today.slice(0, 4));
          const mo = Number(today.slice(5, 7));
          const fyStart = `${mo >= 4 ? yr : yr - 1}-04-01`;
          const presets = [
            { label: "Today", f: today, t: today },
            { label: "Yesterday", f: yesterday, t: yesterday },
            { label: "This Week", f: weekStart, t: today },
            { label: "Last Week", f: lastWeekStart, t: lastWeekEnd },
            { label: "This Month", f: monthStart, t: today },
            { label: "Last Month", f: prevMonthStart, t: prevMonthEnd },
            { label: "Current FY", f: fyStart, t: today },
          ];
          return (
            <div className="flex flex-wrap items-center gap-1 basis-full pt-1">
              {presets.map((p) => (
                <a key={p.label} href={`/reports?from=${p.f}&to=${p.t}`} className="btn-outline btn-xs">
                  {p.label}
                </a>
              ))}
            </div>
          );
        })()}
        <div className="ml-auto flex items-center gap-2 text-[11.5px] text-ink-400">
          <Download className="h-3.5 w-3.5" /> Excel includes summary, GST, customers, products and stock.
        </div>
      </form>

      <div className="print-preview-scroll">
        <div id="report-sheet-pdf" className="report-sheet">
          <h1>{company.name}</h1>
          <div className="report-sub">
            {[company.city, company.state].filter(Boolean).join(", ")}
            {company.gstin ? ` · GSTIN ${company.gstin}` : ""}
            <br />
            <strong>Sales &amp; GST Summary Report</strong> · {periodLabel} · Generated {formatDate(todayIST())}
          </div>

          <table>
            <thead>
              <tr>
                <th>Summary</th>
                <th className="num">Amount (₹)</th>
                <th>Summary</th>
                <th className="num">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Issued invoices</td>
                <td className="num">{summary.invoice_count}</td>
                <td>Taxable value</td>
                <td className="num">{inr(summary.taxable)}</td>
              </tr>
              <tr>
                <td>Gross subtotal</td>
                <td className="num">{inr(summary.subtotal)}</td>
                <td>Discount</td>
                <td className="num">{inr(summary.discount)}</td>
              </tr>
              <tr>
                <td>CGST</td>
                <td className="num">{inr(summary.cgst)}</td>
                <td>SGST</td>
                <td className="num">{inr(summary.sgst)}</td>
              </tr>
              <tr>
                <td>IGST</td>
                <td className="num">{inr(summary.igst)}</td>
                <td>Total GST</td>
                <td className="num">{inr(summary.gst)}</td>
              </tr>
              <tr>
                <td>Invoice value</td>
                <td className="num"><strong>{inr(summary.total)}</strong></td>
                <td>Average invoice</td>
                <td className="num">{inr(summary.average)}</td>
              </tr>
              <tr>
                <td>Amount received</td>
                <td className="num">{inr(summary.received)}</td>
                <td>Balance due</td>
                <td className="num">{inr(summary.due)}</td>
              </tr>
            </tbody>
          </table>

          <h2 style={{ fontSize: "10pt", margin: "5mm 0 1.5mm" }}>GST rate-wise breakup</h2>
          {rateWise.length === 0 ? (
            <p style={{ fontSize: "8pt" }}>No issued invoices in this period.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th className="num">GST %</th>
                  <th className="num">Qty</th>
                  <th className="num">Taxable</th>
                  <th className="num">CGST</th>
                  <th className="num">SGST</th>
                  <th className="num">IGST</th>
                  <th className="num">Total GST</th>
                  <th className="num">Line total</th>
                </tr>
              </thead>
              <tbody>
                {rateWise.map((row) => (
                  <tr key={row.gst_rate}>
                    <td className="num">{num(row.gst_rate).toFixed(2)}%</td>
                    <td className="num">{num(row.quantity).toLocaleString("en-IN")}</td>
                    <td className="num">{inr(row.taxable)}</td>
                    <td className="num">{inr(row.cgst)}</td>
                    <td className="num">{inr(row.sgst)}</td>
                    <td className="num">{inr(row.igst)}</td>
                    <td className="num">{inr(row.gst)}</td>
                    <td className="num">{inr(row.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h2 style={{ fontSize: "10pt", margin: "5mm 0 1.5mm" }}>Month-wise sales</h2>
          {monthly.length === 0 ? (
            <p style={{ fontSize: "8pt" }}>No sales in this period.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">Invoices</th>
                  <th className="num">Taxable</th>
                  <th className="num">GST</th>
                  <th className="num">Invoice value</th>
                  <th className="num">Balance due</th>
                </tr>
              </thead>
              <tbody>
                {monthly.map((row) => (
                  <tr key={row.month}>
                    <td>{monthName(row.month)}</td>
                    <td className="num">{row.invoices}</td>
                    <td className="num">{inr(row.taxable)}</td>
                    <td className="num">{inr(row.gst)}</td>
                    <td className="num">{inr(row.total)}</td>
                    <td className="num">{inr(row.due)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h2 style={{ fontSize: "10pt", margin: "5mm 0 1.5mm" }}>Customer-wise sales</h2>
          {customers.length === 0 ? (
            <p style={{ fontSize: "8pt" }}>No customers in this period.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>GSTIN</th>
                  <th className="num">Invoices</th>
                  <th className="num">Taxable</th>
                  <th className="num">GST</th>
                  <th className="num">Total</th>
                  <th className="num">Due</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((row) => (
                  <tr key={`${row.name}-${row.gstin}`}>
                    <td>{row.name}</td>
                    <td>{row.gstin || "-"}</td>
                    <td className="num">{row.invoices}</td>
                    <td className="num">{inr(row.taxable)}</td>
                    <td className="num">{inr(row.gst)}</td>
                    <td className="num">{inr(row.total)}</td>
                    <td className="num">{inr(row.due)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h2 style={{ fontSize: "10pt", margin: "5mm 0 1.5mm" }}>Product-wise sales</h2>
          {products.length === 0 ? (
            <p style={{ fontSize: "8pt" }}>No products sold in this period.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Article</th>
                  <th>Size</th>
                  <th>Colour</th>
                  <th className="num">Qty</th>
                  <th className="num">Taxable</th>
                  <th className="num">GST</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {products.map((row, index) => (
                  <tr key={`${row.article_number}-${row.size}-${row.colour}-${index}`}>
                    <td>{row.name}</td>
                    <td>{row.article_number || "-"}</td>
                    <td>{row.size || "-"}</td>
                    <td>{row.colour || "-"}</td>
                    <td className="num">{num(row.quantity).toLocaleString("en-IN")}</td>
                    <td className="num">{inr(row.taxable)}</td>
                    <td className="num">{inr(row.gst)}</td>
                    <td className="num">{inr(row.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h2 style={{ fontSize: "10pt", margin: "5mm 0 1.5mm" }}>Stock summary (current)</h2>
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Article</th>
                <th>Size</th>
                <th>Colour</th>
                <th className="num">Stock</th>
                <th className="num">Rate</th>
                <th className="num">Value</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {stock.length === 0 ? (
                <tr><td colSpan={8}>No product variants yet.</td></tr>
              ) : (
                stock.map((row, index) => (
                  <tr key={`${row.article_number}-${row.size}-${row.colour}-${index}`}>
                    <td>{row.product}</td>
                    <td>{row.article_number}</td>
                    <td>{row.size || "-"}</td>
                    <td>{row.colour || "-"}</td>
                    <td className="num">{num(row.stock).toLocaleString("en-IN")}</td>
                    <td className="num">{inr(row.rate)}</td>
                    <td className="num">{inr(row.value)}</td>
                    <td>{num(row.stock) <= 0 ? "Out" : num(row.stock) <= num(row.low_level) ? "Low" : "OK"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          {extras ? (
            <>
              <h2 style={{ fontSize: "10pt", margin: "5mm 0 1.5mm" }}>Purchases, Collections &amp; Financial Summary</h2>
              <table>
                <thead>
                  <tr>
                    <th>Purchases ({extras.purchaseCount})</th>
                    <th>Supplier Payable</th>
                    <th>Customer Collections</th>
                    <th>Expenses</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><strong>{inr(extras.purchaseTotal)}</strong></td>
                    <td><strong>{inr(extras.purchaseDue)}</strong></td>
                    <td><strong>{inr(extras.collectionsTotal)}</strong></td>
                    <td><strong>{inr(extras.expensesTotal)}</strong></td>
                  </tr>
                </tbody>
              </table>

              <h2 style={{ fontSize: "10pt", margin: "5mm 0 1.5mm" }}>Stock Inward Breakdown (Purchase vs Manual vs Opening)</h2>
              <table>
                <thead>
                  <tr>
                    <th>Purchase Stock In (Pairs)</th>
                    <th>Manual Stock Entry (Pairs)</th>
                    <th>Opening Stock (Pairs)</th>
                    <th>Adjustments / Reversals</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><strong>{(extras.purchaseStockInPairs ?? 0).toLocaleString("en-IN")}</strong></td>
                    <td><strong>{(extras.manualStockPairs ?? 0).toLocaleString("en-IN")}</strong></td>
                    <td><strong>{(extras.openingStockPairs ?? 0).toLocaleString("en-IN")}</strong></td>
                    <td><strong>{(extras.adjustmentPairs ?? 0).toLocaleString("en-IN")}</strong></td>
                  </tr>
                </tbody>
              </table>

              {extras.customerLedgers && extras.customerLedgers.length > 0 ? (
                <>
                  <h2 style={{ fontSize: "10pt", margin: "5mm 0 1.5mm" }}>All Customers Ledger Summary</h2>
                  <table>
                    <thead>
                      <tr>
                        <th>Customer</th>
                        <th className="num">Opening</th>
                        <th className="num">Billed (Debit)</th>
                        <th className="num">Received (Credit)</th>
                        <th className="num">Closing Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {extras.customerLedgers.map((c, i) => (
                        <tr key={`${c.name}-${i}`}>
                          <td>{c.name}</td>
                          <td className="num">{inr(c.opening)}</td>
                          <td className="num">{inr(c.billed)}</td>
                          <td className="num">{inr(c.received)}</td>
                          <td className="num"><strong>{inr(c.closing)}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : null}

              <h2 style={{ fontSize: "10pt", margin: "5mm 0 1.5mm" }}>Recent Stock Movement Activity</h2>
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Article</th>
                    <th>Product</th>
                    <th>Type</th>
                    <th className="num">Qty Delta</th>
                    <th>Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {extras.movements.length === 0 ? (
                    <tr><td colSpan={6}>No stock movements recorded in this period.</td></tr>
                  ) : (
                    extras.movements.slice(0, 40).map((m, idx) => (
                      <tr key={`${m.article}-${m.date}-${idx}`}>
                        <td>{formatDate(m.date)}</td>
                        <td>{m.article}</td>
                        <td>{m.product}</td>
                        <td>{m.type}</td>
                        <td className="num">{m.qty > 0 ? `+${m.qty}` : m.qty}</td>
                        <td>{m.ref}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </>
          ) : null}

          <p style={{ marginTop: "6mm", fontSize: "7pt", textAlign: "center", color: "#444" }}>
            Computer-generated report · {company.name} · Figures in Indian Rupees (₹)
          </p>
        </div>
      </div>
    </div>
  );
}
