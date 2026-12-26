"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  FileSpreadsheet,
  FileText,
  Printer,
  RotateCcw,
  Search,
  BarChart3,
  ShoppingBag,
  Package,
  Users,
} from "lucide-react";
import { downloadPdf } from "@/lib/pdf";
import { formatDate, todayIST } from "@/lib/dates";
import { inr, num } from "@/lib/money";
import type {
  PurchaseReportLine,
  ReportCompanyInfo,
  SalesReportLine,
  StockCatalogueBase,
  StockMovementEntry,
} from "@/lib/reports-data";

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

export type ReportsExtras = {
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

type ReportTab = "sales" | "purchase" | "stock" | "ledger";
type DatePreset =
  | "all"
  | "today"
  | "yesterday"
  | "this_week"
  | "this_month"
  | "last_month"
  | "this_fy"
  | "custom";

function formatFileDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}-${m}-${y}`;
}

function addDays(isoDate: string, delta: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function resolveDateRange(
  preset: DatePreset,
  customFrom: string,
  customTo: string,
  today: string
): { from: string; to: string; label: string } {
  const [ty, tm, td] = today.split("-").map(Number);
  switch (preset) {
    case "today":
      return { from: today, to: today, label: `Today (${formatDate(today)})` };
    case "yesterday": {
      const yest = addDays(today, -1);
      return { from: yest, to: yest, label: `Yesterday (${formatDate(yest)})` };
    }
    case "this_week": {
      const dt = new Date(Date.UTC(ty, tm - 1, td));
      const day = dt.getUTCDay(); // 0=Sun..6=Sat
      const diffToMon = day === 0 ? -6 : 1 - day;
      const mon = addDays(today, diffToMon);
      return { from: mon, to: today, label: `This Week (${formatDate(mon)} - ${formatDate(today)})` };
    }
    case "this_month": {
      const first = `${ty}-${String(tm).padStart(2, "0")}-01`;
      return { from: first, to: today, label: `This Month (${formatDate(first)} - ${formatDate(today)})` };
    }
    case "last_month": {
      const firstThis = new Date(Date.UTC(ty, tm - 1, 1));
      const lastPrev = new Date(firstThis.getTime() - 86400000);
      const firstPrev = new Date(Date.UTC(lastPrev.getUTCFullYear(), lastPrev.getUTCMonth(), 1));
      const f = firstPrev.toISOString().slice(0, 10);
      const t = lastPrev.toISOString().slice(0, 10);
      return { from: f, to: t, label: `Last Month (${formatDate(f)} - ${formatDate(t)})` };
    }
    case "this_fy": {
      const fyStartYear = tm >= 4 ? ty : ty - 1;
      const f = `${fyStartYear}-04-01`;
      return { from: f, to: today, label: `This FY (${formatDate(f)} - ${formatDate(today)})` };
    }
    case "custom": {
      const f = customFrom || "";
      const t = customTo || "";
      const label =
        f && t
          ? `${formatDate(f)} - ${formatDate(t)}`
          : f
            ? `From ${formatDate(f)}`
            : t
              ? `Up to ${formatDate(t)}`
              : "Custom Range";
      return { from: f, to: t, label };
    }
    case "all":
    default:
      return { from: "", to: "", label: "All Records" };
  }
}

function formatNowDisplay(): string {
  const now = new Date();
  return now.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function DatePresetBar({
  preset,
  onPresetChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
}: {
  preset: DatePreset;
  onPresetChange: (p: DatePreset) => void;
  customFrom: string;
  customTo: string;
  onCustomFromChange: (v: string) => void;
  onCustomToChange: (v: string) => void;
}) {
  const presets: Array<{ key: DatePreset; label: string }> = [
    { key: "all", label: "All Records" },
    { key: "today", label: "Today" },
    { key: "yesterday", label: "Yesterday" },
    { key: "this_week", label: "This Week" },
    { key: "this_month", label: "This Month" },
    { key: "last_month", label: "Last Month" },
    { key: "this_fy", label: "This FY" },
    { key: "custom", label: "Custom" },
  ];

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {presets.map((p) => (
        <button
          key={p.key}
          type="button"
          onClick={() => onPresetChange(p.key)}
          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            preset === p.key
              ? "bg-[#155EEF] text-white"
              : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          {p.label}
        </button>
      ))}
      {preset === "custom" && (
        <div className="flex items-center gap-1.5 pl-1">
          <input
            type="date"
            value={customFrom}
            onChange={(e) => onCustomFromChange(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={customTo}
            onChange={(e) => onCustomToChange(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
          />
        </div>
      )}
    </div>
  );
}

function ReportHeader({
  company,
  title,
  periodLabel,
  filterSummary,
}: {
  company: ReportCompanyInfo;
  title: string;
  periodLabel: string;
  filterSummary: string;
}) {
  const addressParts = [company.addressLine1, company.addressLine2, company.city, company.state]
    .map((s) => (s ?? "").trim())
    .filter(Boolean);
  const contactParts = [
    company.phone ? `Ph: ${company.phone}` : "",
    company.email ? `Email: ${company.email}` : "",
  ].filter(Boolean);

  return (
    <div className="mb-4 border-b border-slate-200 pb-3">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          {company.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={company.logoUrl}
              alt={company.name}
              className="h-12 w-12 rounded-md border border-slate-200 object-contain bg-white p-0.5"
            />
          ) : null}
          <div>
            <h2 className="text-base font-bold text-[#081A38]">{company.name || "Footwear Billing Software"}</h2>
            {addressParts.length > 0 && (
              <p className="text-xs text-slate-600">{addressParts.join(", ")}</p>
            )}
            {contactParts.length > 0 && (
              <p className="text-xs text-slate-500">{contactParts.join(" • ")}</p>
            )}
          </div>
        </div>
        <div className="text-right">
          <div className="text-sm font-bold tracking-wide text-[#155EEF] uppercase">{title}</div>
          <div className="text-xs text-slate-700">Period: {periodLabel}</div>
          {filterSummary && <div className="text-xs text-slate-500">Filters: {filterSummary}</div>}
          <div className="text-[11px] text-slate-400">Generated: {formatNowDisplay()}</div>
        </div>
      </div>
    </div>
  );
}

export function ReportsWorkspace({
  customers,
  extras,
  company,
  salesLines = [],
  purchaseLines = [],
  stockCatalogues = [],
  stockMovements = [],
  dataWarnings = [],
}: {
  summary?: ReportSummary;
  rateWise?: GstRateReport[];
  monthly?: MonthlyReport[];
  customers: CustomerReport[];
  products?: ProductReport[];
  stock?: StockReport[];
  extras: ReportsExtras;
  from?: string;
  to?: string;
  company: ReportCompanyInfo;
  salesLines?: SalesReportLine[];
  purchaseLines?: PurchaseReportLine[];
  stockCatalogues?: StockCatalogueBase[];
  stockMovements?: StockMovementEntry[];
  dataWarnings?: string[];
}) {
  const today = useMemo(() => todayIST(), []);
  const fileDate = useMemo(() => formatFileDate(today), [today]);

  const [activeTab, setActiveTab] = useState<ReportTab>("sales");
  const [pdfGenerating, setPdfGenerating] = useState<ReportTab | null>(null);
  const [excelGenerating, setExcelGenerating] = useState<ReportTab | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // ================= 1. SALES REPORT STATE =================
  const [salesPreset, setSalesPreset] = useState<DatePreset>("all");
  const [salesFrom, setSalesFrom] = useState<string>("");
  const [salesTo, setSalesTo] = useState<string>("");
  const [salesCustomer, setSalesCustomer] = useState<string>("all");
  const [salesProduct, setSalesProduct] = useState<string>("all");
  const [salesSearch, setSalesSearch] = useState<string>("");

  const salesRange = useMemo(
    () => resolveDateRange(salesPreset, salesFrom, salesTo, today),
    [salesPreset, salesFrom, salesTo, today]
  );

  const salesCustomerOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of salesLines) {
      if (r.customerName) set.add(r.customerName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [salesLines]);

  const salesProductOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of salesLines) {
      if (r.articleNumber && r.articleNumber !== "—") {
        set.add(`${r.articleNumber} — ${r.productName}`);
      } else if (r.productName && r.productName !== "—") {
        set.add(r.productName);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [salesLines]);

  const filteredSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    return salesLines.filter((r) => {
      if (salesRange.from && r.invoiceDate < salesRange.from) return false;
      if (salesRange.to && r.invoiceDate > salesRange.to) return false;
      if (salesCustomer !== "all" && r.customerName !== salesCustomer) return false;
      if (salesProduct !== "all") {
        const label =
          r.articleNumber && r.articleNumber !== "—"
            ? `${r.articleNumber} — ${r.productName}`
            : r.productName;
        if (label !== salesProduct) return false;
      }
      if (q) {
        const hay = `${r.invoiceNumber} ${r.customerName} ${r.articleNumber} ${r.productName} ${r.colour} ${r.sizeSeries} ${r.hsnCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [salesLines, salesRange, salesCustomer, salesProduct, salesSearch]);

  const salesDisplayRows = useMemo(() => {
    const seenBills = new Set<string>();
    return filteredSales.map((r) => {
      const showBillAmounts = !seenBills.has(r.invoiceId);
      seenBills.add(r.invoiceId);
      return { ...r, showBillAmounts };
    });
  }, [filteredSales]);

  const salesTotals = useMemo(() => {
    const seenBills = new Set<string>();
    let totalBills = 0;
    let totalPairs = 0;
    let totalSalesAmount = 0;
    let totalDiscount = 0;
    let totalReceived = 0;
    let totalOutstanding = 0;

    for (const r of filteredSales) {
      totalPairs += r.quantity;
      totalSalesAmount += r.netAmount;
      totalDiscount += r.discountAmount;
      if (!seenBills.has(r.invoiceId)) {
        seenBills.add(r.invoiceId);
        totalBills += 1;
        totalReceived += r.billReceivedAmount;
        totalOutstanding += r.billOutstandingAmount;
      }
    }
    return {
      totalBills,
      totalPairs,
      totalSalesAmount,
      totalDiscount,
      totalReceived,
      totalOutstanding,
    };
  }, [filteredSales]);

  function resetSalesFilters() {
    setSalesPreset("all");
    setSalesFrom("");
    setSalesTo("");
    setSalesCustomer("all");
    setSalesProduct("all");
    setSalesSearch("");
  }

  // ================= 2. PURCHASE REPORT STATE =================
  const [purchasePreset, setPurchasePreset] = useState<DatePreset>("all");
  const [purchaseFrom, setPurchaseFrom] = useState<string>("");
  const [purchaseTo, setPurchaseTo] = useState<string>("");
  const [purchaseSupplier, setPurchaseSupplier] = useState<string>("all");
  const [purchaseProduct, setPurchaseProduct] = useState<string>("all");
  const [purchaseSearch, setPurchaseSearch] = useState<string>("");

  const purchaseRange = useMemo(
    () => resolveDateRange(purchasePreset, purchaseFrom, purchaseTo, today),
    [purchasePreset, purchaseFrom, purchaseTo, today]
  );

  const purchaseSupplierOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of purchaseLines) {
      if (r.supplierName) set.add(r.supplierName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [purchaseLines]);

  const purchaseProductOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of purchaseLines) {
      if (r.articleNumber && r.articleNumber !== "—") {
        set.add(`${r.articleNumber} — ${r.productName}`);
      } else if (r.productName && r.productName !== "—") {
        set.add(r.productName);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [purchaseLines]);

  const filteredPurchases = useMemo(() => {
    const q = purchaseSearch.trim().toLowerCase();
    return purchaseLines.filter((r) => {
      if (purchaseRange.from && r.purchaseDate < purchaseRange.from) return false;
      if (purchaseRange.to && r.purchaseDate > purchaseRange.to) return false;
      if (purchaseSupplier !== "all" && r.supplierName !== purchaseSupplier) return false;
      if (purchaseProduct !== "all") {
        const label =
          r.articleNumber && r.articleNumber !== "—"
            ? `${r.articleNumber} — ${r.productName}`
            : r.productName;
        if (label !== purchaseProduct) return false;
      }
      if (q) {
        const hay = `${r.purchaseNumber} ${r.supplierInvoiceNo} ${r.supplierName} ${r.articleNumber} ${r.productName} ${r.colour} ${r.sizeSeries} ${r.hsnCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [purchaseLines, purchaseRange, purchaseSupplier, purchaseProduct, purchaseSearch]);

  const purchaseDisplayRows = useMemo(() => {
    const seenPurchases = new Set<string>();
    return filteredPurchases.map((r) => {
      const showInvoiceAmounts = !seenPurchases.has(r.purchaseId);
      seenPurchases.add(r.purchaseId);
      return { ...r, showInvoiceAmounts };
    });
  }, [filteredPurchases]);

  const purchaseTotals = useMemo(() => {
    const seenPurchases = new Set<string>();
    let totalInvoices = 0;
    let totalPairs = 0;
    let totalPurchaseAmount = 0;
    let totalPaid = 0;
    let totalPayable = 0;

    for (const r of filteredPurchases) {
      totalPairs += r.quantity;
      totalPurchaseAmount += r.netPurchaseAmount;
      if (!seenPurchases.has(r.purchaseId)) {
        seenPurchases.add(r.purchaseId);
        totalInvoices += 1;
        totalPaid += r.invoicePaidAmount;
        totalPayable += r.invoiceBalancePayable;
      }
    }
    return {
      totalInvoices,
      totalPairs,
      totalPurchaseAmount,
      totalPaid,
      totalPayable,
    };
  }, [filteredPurchases]);

  function resetPurchaseFilters() {
    setPurchasePreset("all");
    setPurchaseFrom("");
    setPurchaseTo("");
    setPurchaseSupplier("all");
    setPurchaseProduct("all");
    setPurchaseSearch("");
  }

  // ================= 3. STOCK REPORT STATE =================
  const [stockPreset, setStockPreset] = useState<DatePreset>("all");
  const [stockFrom, setStockFrom] = useState<string>("");
  const [stockTo, setStockTo] = useState<string>("");
  const [stockStatus, setStockStatus] = useState<"all" | "available" | "zero" | "negative">("all");
  const [stockArticle, setStockArticle] = useState<string>("all");
  const [stockColour, setStockColour] = useState<string>("all");
  const [stockSeries, setStockSeries] = useState<string>("all");
  const [stockSearch, setStockSearch] = useState<string>("");

  const stockRange = useMemo(
    () => resolveDateRange(stockPreset, stockFrom, stockTo, today),
    [stockPreset, stockFrom, stockTo, today]
  );

  const movementsByVariant = useMemo(() => {
    const map = new Map<string, StockMovementEntry[]>();
    for (const m of stockMovements) {
      const arr = map.get(m.variantId) ?? [];
      arr.push(m);
      map.set(m.variantId, arr);
    }
    return map;
  }, [stockMovements]);

  const computedStockRows = useMemo(() => {
    const fromDate = stockRange.from;
    const toDate = stockRange.to;

    return stockCatalogues.map((cat) => {
      let openingStock = 0;
      let purchasedQty = 0;
      let soldQty = 0;
      let manualAddQty = 0;
      let returnsAdjQty = 0;
      let closingStock = 0;

      const sizeDetails: string[] = [];

      for (const v of cat.variants) {
        const moves = movementsByVariant.get(v.variantId) ?? [];
        let afterToNet = 0;
        let periodNet = 0;

        for (const m of moves) {
          if (toDate && m.date > toDate) {
            afterToNet += m.quantity;
            continue;
          }
          if (fromDate && m.date < fromDate) {
            continue;
          }
          periodNet += m.quantity;
          if (m.movementType === "purchase") {
            purchasedQty += Math.max(0, m.quantity);
          } else if (m.movementType === "sale") {
            soldQty += Math.abs(m.quantity);
          } else if (m.movementType === "manual_add" || m.movementType === "opening") {
            manualAddQty += m.quantity;
          } else {
            returnsAdjQty += m.quantity;
          }
        }

        const variantClosing = v.currentStock - afterToNet;
        const variantOpening = variantClosing - periodNet;
        openingStock += variantOpening;
        closingStock += variantClosing;
        sizeDetails.push(`${v.size}:${variantClosing}`);
      }

      const stockValue = closingStock * cat.purchaseRate;

      return {
        ...cat,
        openingStock,
        purchasedQty,
        soldQty,
        manualAddQty,
        returnsAdjQty,
        closingStock,
        sizeWiseStockText: sizeDetails.length > 0 ? sizeDetails.join(", ") : "—",
        stockValue,
      };
    });
  }, [stockCatalogues, movementsByVariant, stockRange]);

  const stockArticleOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of stockCatalogues) {
      if (r.articleNumber) set.add(r.articleNumber);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [stockCatalogues]);

  const stockColourOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of stockCatalogues) {
      if (r.colour) set.add(r.colour);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [stockCatalogues]);

  const stockSeriesOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of stockCatalogues) {
      if (r.sizeSeries) set.add(r.sizeSeries);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [stockCatalogues]);

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return computedStockRows.filter((r) => {
      if (stockStatus === "available" && r.closingStock <= 0) return false;
      if (stockStatus === "zero" && r.closingStock !== 0) return false;
      if (stockStatus === "negative" && r.closingStock >= 0) return false;
      if (stockArticle !== "all" && r.articleNumber !== stockArticle) return false;
      if (stockColour !== "all" && r.colour !== stockColour) return false;
      if (stockSeries !== "all" && r.sizeSeries !== stockSeries) return false;
      if (q) {
        const hay = `${r.articleNumber} ${r.productName} ${r.colour} ${r.sizeSeries} ${r.hsnCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [computedStockRows, stockStatus, stockArticle, stockColour, stockSeries, stockSearch]);

  const stockTotals = useMemo(() => {
    let totalCatalogues = 0;
    let positivePairs = 0;
    let zeroCatalogues = 0;
    let negativePairs = 0;
    let netStockQty = 0;
    let totalStockValue = 0;

    for (const r of filteredStock) {
      totalCatalogues += 1;
      netStockQty += r.closingStock;
      totalStockValue += r.stockValue;
      if (r.closingStock > 0) positivePairs += r.closingStock;
      else if (r.closingStock === 0) zeroCatalogues += 1;
      else negativePairs += r.closingStock;
    }
    return {
      totalCatalogues,
      positivePairs,
      zeroCatalogues,
      negativePairs,
      netStockQty,
      totalStockValue,
    };
  }, [filteredStock]);

  function resetStockFilters() {
    setStockPreset("all");
    setStockFrom("");
    setStockTo("");
    setStockStatus("all");
    setStockArticle("all");
    setStockColour("all");
    setStockSeries("all");
    setStockSearch("");
  }

  // ================= EXPORT HANDLERS =================
  async function handlePdfDownload(tab: "sales" | "purchase" | "stock") {
    if (pdfGenerating) return;
    setExportError(null);
    setPdfGenerating(tab);
    try {
      const elementId =
        tab === "sales"
          ? "report-pdf-sales"
          : tab === "purchase"
            ? "report-pdf-purchase"
            : "report-pdf-stock";
      const filename =
        tab === "sales"
          ? `Sales_Report_${fileDate}.pdf`
          : tab === "purchase"
            ? `Purchase_Report_${fileDate}.pdf`
            : `Stock_Report_${fileDate}.pdf`;
      await downloadPdf(elementId, filename);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Failed to generate PDF. Please try again.");
    } finally {
      setPdfGenerating(null);
    }
  }

  async function handleExcelDownload(tab: "sales" | "purchase" | "stock") {
    if (excelGenerating) return;
    setExportError(null);
    setExcelGenerating(tab);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();

      if (tab === "sales") {
        const filterText = [
          salesCustomer !== "all" ? `Customer: ${salesCustomer}` : "",
          salesProduct !== "all" ? `Product: ${salesProduct}` : "",
          salesSearch.trim() ? `Search: ${salesSearch.trim()}` : "",
        ]
          .filter(Boolean)
          .join(", ") || "None";

        const rows: (string | number)[][] = [
          [company.name || "Footwear Billing Software"],
          ["SALES REPORT"],
          [`Period: ${salesRange.label}`, `Filters: ${filterText}`, `Generated: ${formatNowDisplay()}`],
          [],
          [
            "Bill Number",
            "Date",
            "Customer Name",
            "Article Number",
            "Product Name",
            "Colour",
            "Size Series",
            "HSN Code",
            "Size-wise Qty",
            "Total Qty",
            "Selling Rate",
            "Discount",
            "Net Amount",
            "Received Amount",
            "Outstanding Amount",
          ],
          ...salesDisplayRows.map((r) => [
            r.invoiceNumber,
            formatDate(r.invoiceDate),
            r.customerName,
            r.articleNumber,
            r.productName,
            r.colour,
            r.sizeSeries,
            r.hsnCode,
            r.sizeWiseText,
            r.quantity,
            r.sellingRate,
            r.discountAmount,
            r.netAmount,
            r.showBillAmounts ? r.billReceivedAmount : 0,
            r.showBillAmounts ? r.billOutstandingAmount : 0,
          ]),
          [
            "GRAND TOTAL",
            "",
            `Bills: ${salesTotals.totalBills}`,
            "",
            "",
            "",
            "",
            "",
            "",
            salesTotals.totalPairs,
            "",
            salesTotals.totalDiscount,
            salesTotals.totalSalesAmount,
            salesTotals.totalReceived,
            salesTotals.totalOutstanding,
          ],
        ];
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws["!cols"] = [
          { wch: 16 },
          { wch: 12 },
          { wch: 24 },
          { wch: 14 },
          { wch: 24 },
          { wch: 12 },
          { wch: 12 },
          { wch: 10 },
          { wch: 22 },
          { wch: 10 },
          { wch: 12 },
          { wch: 12 },
          { wch: 14 },
          { wch: 14 },
          { wch: 14 },
        ];
        XLSX.utils.book_append_sheet(wb, ws, "Sales Report");
        XLSX.writeFile(wb, `Sales_Report_${fileDate}.xlsx`);
      } else if (tab === "purchase") {
        const filterText = [
          purchaseSupplier !== "all" ? `Supplier: ${purchaseSupplier}` : "",
          purchaseProduct !== "all" ? `Product: ${purchaseProduct}` : "",
          purchaseSearch.trim() ? `Search: ${purchaseSearch.trim()}` : "",
        ]
          .filter(Boolean)
          .join(", ") || "None";

        const rows: (string | number)[][] = [
          [company.name || "Footwear Billing Software"],
          ["PURCHASE REPORT"],
          [`Period: ${purchaseRange.label}`, `Filters: ${filterText}`, `Generated: ${formatNowDisplay()}`],
          [],
          [
            "Purchase Invoice No.",
            "Date",
            "Supplier Name",
            "Article Number",
            "Product Name",
            "Colour",
            "Size Series",
            "HSN Code",
            "Size Quantities",
            "Total Qty",
            "Purchase Rate",
            "Selling Price",
            "Discount",
            "Net Purchase Amount",
            "Paid Amount",
            "Balance Payable",
          ],
          ...purchaseDisplayRows.map((r) => [
            r.purchaseNumber,
            formatDate(r.purchaseDate),
            r.supplierName,
            r.articleNumber,
            r.productName,
            r.colour,
            r.sizeSeries,
            r.hsnCode,
            r.sizeWiseText,
            r.quantity,
            r.purchaseRate,
            r.sellingPrice,
            r.discountAmount,
            r.netPurchaseAmount,
            r.showInvoiceAmounts ? r.invoicePaidAmount : 0,
            r.showInvoiceAmounts ? r.invoiceBalancePayable : 0,
          ]),
          [
            "GRAND TOTAL",
            "",
            `Invoices: ${purchaseTotals.totalInvoices}`,
            "",
            "",
            "",
            "",
            "",
            "",
            purchaseTotals.totalPairs,
            "",
            "",
            "",
            purchaseTotals.totalPurchaseAmount,
            purchaseTotals.totalPaid,
            purchaseTotals.totalPayable,
          ],
        ];
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws["!cols"] = [
          { wch: 18 },
          { wch: 12 },
          { wch: 24 },
          { wch: 14 },
          { wch: 24 },
          { wch: 12 },
          { wch: 12 },
          { wch: 10 },
          { wch: 20 },
          { wch: 10 },
          { wch: 13 },
          { wch: 13 },
          { wch: 12 },
          { wch: 16 },
          { wch: 14 },
          { wch: 14 },
        ];
        XLSX.utils.book_append_sheet(wb, ws, "Purchase Report");
        XLSX.writeFile(wb, `Purchase_Report_${fileDate}.xlsx`);
      } else {
        const filterText = [
          stockStatus !== "all" ? `Status: ${stockStatus}` : "",
          stockArticle !== "all" ? `Article: ${stockArticle}` : "",
          stockColour !== "all" ? `Colour: ${stockColour}` : "",
          stockSeries !== "all" ? `Series: ${stockSeries}` : "",
          stockSearch.trim() ? `Search: ${stockSearch.trim()}` : "",
        ]
          .filter(Boolean)
          .join(", ") || "None";

        const rows: (string | number)[][] = [
          [company.name || "Footwear Billing Software"],
          ["STOCK REPORT"],
          [`Period: ${stockRange.label}`, `Filters: ${filterText}`, `Generated: ${formatNowDisplay()}`],
          [],
          [
            "Article Number",
            "Product Name",
            "Colour",
            "Size Series",
            "HSN Code",
            "Opening Stock",
            "Purchased Qty",
            "Sold Qty",
            "Manual Additions",
            "Returns & Adj.",
            "Size-wise Available Stock",
            "Closing Stock",
            "Purchase Rate",
            "Selling Price",
            "Stock Value",
          ],
          ...filteredStock.map((r) => [
            r.articleNumber,
            r.productName,
            r.colour,
            r.sizeSeries,
            r.hsnCode,
            r.openingStock,
            r.purchasedQty,
            r.soldQty,
            r.manualAddQty,
            r.returnsAdjQty,
            r.sizeWiseStockText,
            r.closingStock,
            r.purchaseRate,
            r.sellingPrice,
            r.stockValue,
          ]),
          [
            "GRAND TOTAL",
            `Catalogues: ${stockTotals.totalCatalogues}`,
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            `+ve: ${stockTotals.positivePairs} | -ve: ${stockTotals.negativePairs}`,
            stockTotals.netStockQty,
            "",
            "",
            stockTotals.totalStockValue,
          ],
        ];
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws["!cols"] = [
          { wch: 14 },
          { wch: 24 },
          { wch: 12 },
          { wch: 12 },
          { wch: 10 },
          { wch: 13 },
          { wch: 13 },
          { wch: 11 },
          { wch: 14 },
          { wch: 13 },
          { wch: 26 },
          { wch: 13 },
          { wch: 13 },
          { wch: 13 },
          { wch: 15 },
        ];
        XLSX.utils.book_append_sheet(wb, ws, "Stock Report");
        XLSX.writeFile(wb, `Stock_Report_${fileDate}.xlsx`);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Failed to generate Excel file.");
    } finally {
      setExcelGenerating(null);
    }
  }

  function handlePrint() {
    window.print();
  }

  const salesFilterSummary = [
    salesCustomer !== "all" ? `Customer: ${salesCustomer}` : "",
    salesProduct !== "all" ? `Product: ${salesProduct}` : "",
    salesSearch.trim() ? `Search: "${salesSearch.trim()}"` : "",
  ]
    .filter(Boolean)
    .join(" | ");

  const purchaseFilterSummary = [
    purchaseSupplier !== "all" ? `Supplier: ${purchaseSupplier}` : "",
    purchaseProduct !== "all" ? `Product: ${purchaseProduct}` : "",
    purchaseSearch.trim() ? `Search: "${purchaseSearch.trim()}"` : "",
  ]
    .filter(Boolean)
    .join(" | ");

  const stockFilterSummary = [
    stockStatus !== "all" ? `Status: ${stockStatus}` : "",
    stockArticle !== "all" ? `Article: ${stockArticle}` : "",
    stockColour !== "all" ? `Colour: ${stockColour}` : "",
    stockSeries !== "all" ? `Series: ${stockSeries}` : "",
    stockSearch.trim() ? `Search: "${stockSearch.trim()}"` : "",
  ]
    .filter(Boolean)
    .join(" | ");

  return (
    <div className="space-y-4">
      {/* Page Header & Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs print:hidden">
        <div>
          <h1 className="text-lg font-bold text-[#081A38]">Business Reports</h1>
          <p className="text-xs text-slate-500">
            Independent Sales, Purchase, and Stock reports with dedicated PDF, Excel, and Print exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("sales")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === "sales"
                ? "bg-[#081A38] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Sales Report
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("purchase")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === "purchase"
                ? "bg-[#081A38] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            Purchase Report
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("stock")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === "stock"
                ? "bg-[#081A38] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            Stock Report
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("ledger")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === "ledger"
                ? "bg-[#081A38] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Customer Ledger
          </button>
        </div>
      </div>

      {dataWarnings.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 print:hidden">
          Some report datasets had loading warnings: {dataWarnings.join(" | ")}
        </div>
      )}

      {exportError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 print:hidden">
          {exportError}
        </div>
      )}

      {/* ==================== 1. SALES REPORT ==================== */}
      {activeTab === "sales" && (
        <div className="space-y-4">
          {/* Controls */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <DatePresetBar
                preset={salesPreset}
                onPresetChange={setSalesPreset}
                customFrom={salesFrom}
                customTo={salesTo}
                onCustomFromChange={setSalesFrom}
                onCustomToChange={setSalesTo}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={resetSalesFilters}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Filters
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  disabled={pdfGenerating === "sales"}
                  onClick={() => handlePdfDownload("sales")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#155EEF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {pdfGenerating === "sales" ? "Generating PDF..." : "Download PDF"}
                </button>
                <button
                  type="button"
                  disabled={excelGenerating === "sales"}
                  onClick={() => handleExcelDownload("sales")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {excelGenerating === "sales" ? "Exporting..." : "Download Excel"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={salesSearch}
                  onChange={(e) => setSalesSearch(e.target.value)}
                  placeholder="Search bill no, customer, article, product, HSN..."
                  className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
                />
              </div>
              <select
                value={salesCustomer}
                onChange={(e) => setSalesCustomer(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
              >
                <option value="all">All Customers</option>
                {salesCustomerOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={salesProduct}
                onChange={(e) => setSalesProduct(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
              >
                <option value="all">All Products</option>
                {salesProductOptions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Printable / PDF Container */}
          <div id="report-pdf-sales" className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
            <ReportHeader
              company={company}
              title="Sales Report"
              periodLabel={salesRange.label}
              filterSummary={salesFilterSummary}
            />

            {/* Summary Totals */}
            <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Bills</div>
                <div className="mt-0.5 text-base font-bold text-[#081A38]">{num(salesTotals.totalBills)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Pairs Sold</div>
                <div className="mt-0.5 text-base font-bold text-[#081A38]">{num(salesTotals.totalPairs)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Sales Amount</div>
                <div className="mt-0.5 text-base font-bold text-[#155EEF]">{inr(salesTotals.totalSalesAmount)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Discount</div>
                <div className="mt-0.5 text-base font-bold text-slate-800">{inr(salesTotals.totalDiscount)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Received</div>
                <div className="mt-0.5 text-base font-bold text-emerald-700">{inr(salesTotals.totalReceived)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Outstanding</div>
                <div className="mt-0.5 text-base font-bold text-amber-700">{inr(salesTotals.totalOutstanding)}</div>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-slate-700">
                    <th className="px-2 py-2 whitespace-nowrap">Bill No.</th>
                    <th className="px-2 py-2 whitespace-nowrap">Date</th>
                    <th className="px-2 py-2">Customer Name</th>
                    <th className="px-2 py-2 whitespace-nowrap">Article No.</th>
                    <th className="px-2 py-2">Product Name</th>
                    <th className="px-2 py-2">Colour</th>
                    <th className="px-2 py-2 whitespace-nowrap">Series</th>
                    <th className="px-2 py-2 whitespace-nowrap">HSN</th>
                    <th className="px-2 py-2">Size-wise Qty</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Total Qty</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Rate</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Discount</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Net Amount</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Received</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {salesDisplayRows.length === 0 ? (
                    <tr>
                      <td colSpan={15} className="px-3 py-8 text-center text-slate-500">
                        No sales records found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    salesDisplayRows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-2 py-1.5 font-medium text-[#081A38] whitespace-nowrap">{r.invoiceNumber}</td>
                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{formatDate(r.invoiceDate)}</td>
                        <td className="px-2 py-1.5 text-slate-800">{r.customerName}</td>
                        <td className="px-2 py-1.5 font-mono text-slate-700 whitespace-nowrap">{r.articleNumber}</td>
                        <td className="px-2 py-1.5 text-slate-800">{r.productName}</td>
                        <td className="px-2 py-1.5 text-slate-600">{r.colour}</td>
                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{r.sizeSeries}</td>
                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{r.hsnCode}</td>
                        <td className="px-2 py-1.5 text-[11px] text-slate-600">{r.sizeWiseText}</td>
                        <td className="px-2 py-1.5 text-right font-medium text-slate-800">{num(r.quantity)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-700">{inr(r.sellingRate)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-700">{inr(r.discountAmount)}</td>
                        <td className="px-2 py-1.5 text-right font-semibold text-slate-900">{inr(r.netAmount)}</td>
                        <td className="px-2 py-1.5 text-right text-emerald-700">
                          {r.showBillAmounts ? inr(r.billReceivedAmount) : "—"}
                        </td>
                        <td className="px-2 py-1.5 text-right text-amber-700">
                          {r.showBillAmounts ? inr(r.billOutstandingAmount) : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {salesDisplayRows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-[#F8FAFC] font-bold text-[#081A38]">
                      <td colSpan={9} className="px-2 py-2">
                        GRAND TOTAL ({num(salesTotals.totalBills)} Bills / {num(salesDisplayRows.length)} Lines)
                      </td>
                      <td className="px-2 py-2 text-right">{num(salesTotals.totalPairs)}</td>
                      <td className="px-2 py-2 text-right">—</td>
                      <td className="px-2 py-2 text-right">{inr(salesTotals.totalDiscount)}</td>
                      <td className="px-2 py-2 text-right text-[#155EEF]">{inr(salesTotals.totalSalesAmount)}</td>
                      <td className="px-2 py-2 text-right text-emerald-700">{inr(salesTotals.totalReceived)}</td>
                      <td className="px-2 py-2 text-right text-amber-700">{inr(salesTotals.totalOutstanding)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 2. PURCHASE REPORT ==================== */}
      {activeTab === "purchase" && (
        <div className="space-y-4">
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <DatePresetBar
                preset={purchasePreset}
                onPresetChange={setPurchasePreset}
                customFrom={purchaseFrom}
                customTo={purchaseTo}
                onCustomFromChange={setPurchaseFrom}
                onCustomToChange={setPurchaseTo}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={resetPurchaseFilters}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Filters
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  disabled={pdfGenerating === "purchase"}
                  onClick={() => handlePdfDownload("purchase")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#155EEF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {pdfGenerating === "purchase" ? "Generating PDF..." : "Download PDF"}
                </button>
                <button
                  type="button"
                  disabled={excelGenerating === "purchase"}
                  onClick={() => handleExcelDownload("purchase")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {excelGenerating === "purchase" ? "Exporting..." : "Download Excel"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={purchaseSearch}
                  onChange={(e) => setPurchaseSearch(e.target.value)}
                  placeholder="Search invoice no, supplier, article, product, HSN..."
                  className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
                />
              </div>
              <select
                value={purchaseSupplier}
                onChange={(e) => setPurchaseSupplier(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
              >
                <option value="all">All Suppliers</option>
                {purchaseSupplierOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                value={purchaseProduct}
                onChange={(e) => setPurchaseProduct(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
              >
                <option value="all">All Products</option>
                {purchaseProductOptions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div id="report-pdf-purchase" className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
            <ReportHeader
              company={company}
              title="Purchase Report"
              periodLabel={purchaseRange.label}
              filterSummary={purchaseFilterSummary}
            />

            <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Purchase Invoices</div>
                <div className="mt-0.5 text-base font-bold text-[#081A38]">{num(purchaseTotals.totalInvoices)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Pairs Purchased</div>
                <div className="mt-0.5 text-base font-bold text-[#081A38]">{num(purchaseTotals.totalPairs)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Purchase Amount</div>
                <div className="mt-0.5 text-base font-bold text-[#155EEF]">
                  {inr(purchaseTotals.totalPurchaseAmount)}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Paid</div>
                <div className="mt-0.5 text-base font-bold text-emerald-700">{inr(purchaseTotals.totalPaid)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Outstanding Payable</div>
                <div className="mt-0.5 text-base font-bold text-amber-700">{inr(purchaseTotals.totalPayable)}</div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-slate-700">
                    <th className="px-2 py-2 whitespace-nowrap">Purchase Inv No.</th>
                    <th className="px-2 py-2 whitespace-nowrap">Date</th>
                    <th className="px-2 py-2">Supplier Name</th>
                    <th className="px-2 py-2 whitespace-nowrap">Article No.</th>
                    <th className="px-2 py-2">Product Name</th>
                    <th className="px-2 py-2">Colour</th>
                    <th className="px-2 py-2 whitespace-nowrap">Series</th>
                    <th className="px-2 py-2 whitespace-nowrap">HSN</th>
                    <th className="px-2 py-2">Size Quantities</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Total Qty</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Pur. Rate</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Sell Price</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Discount</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Net Amount</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Paid</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Balance Payable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchaseDisplayRows.length === 0 ? (
                    <tr>
                      <td colSpan={16} className="px-3 py-8 text-center text-slate-500">
                        No purchase records found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    purchaseDisplayRows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-2 py-1.5 font-medium text-[#081A38] whitespace-nowrap">
                          {r.purchaseNumber}
                          {r.supplierInvoiceNo ? (
                            <span className="block text-[10px] font-normal text-slate-400">
                              Ref: {r.supplierInvoiceNo}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{formatDate(r.purchaseDate)}</td>
                        <td className="px-2 py-1.5 text-slate-800">{r.supplierName}</td>
                        <td className="px-2 py-1.5 font-mono text-slate-700 whitespace-nowrap">{r.articleNumber}</td>
                        <td className="px-2 py-1.5 text-slate-800">{r.productName}</td>
                        <td className="px-2 py-1.5 text-slate-600">{r.colour}</td>
                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{r.sizeSeries}</td>
                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{r.hsnCode}</td>
                        <td className="px-2 py-1.5 text-[11px] text-slate-600">{r.sizeWiseText}</td>
                        <td className="px-2 py-1.5 text-right font-medium text-slate-800">{num(r.quantity)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-700">{inr(r.purchaseRate)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-700">{inr(r.sellingPrice)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-700">{inr(r.discountAmount)}</td>
                        <td className="px-2 py-1.5 text-right font-semibold text-slate-900">
                          {inr(r.netPurchaseAmount)}
                        </td>
                        <td className="px-2 py-1.5 text-right text-emerald-700">
                          {r.showInvoiceAmounts ? inr(r.invoicePaidAmount) : "—"}
                        </td>
                        <td className="px-2 py-1.5 text-right text-amber-700">
                          {r.showInvoiceAmounts ? inr(r.invoiceBalancePayable) : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {purchaseDisplayRows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-[#F8FAFC] font-bold text-[#081A38]">
                      <td colSpan={9} className="px-2 py-2">
                        GRAND TOTAL ({num(purchaseTotals.totalInvoices)} Invoices / {num(purchaseDisplayRows.length)} Lines)
                      </td>
                      <td className="px-2 py-2 text-right">{num(purchaseTotals.totalPairs)}</td>
                      <td className="px-2 py-2 text-right">—</td>
                      <td className="px-2 py-2 text-right">—</td>
                      <td className="px-2 py-2 text-right">—</td>
                      <td className="px-2 py-2 text-right text-[#155EEF]">
                        {inr(purchaseTotals.totalPurchaseAmount)}
                      </td>
                      <td className="px-2 py-2 text-right text-emerald-700">{inr(purchaseTotals.totalPaid)}</td>
                      <td className="px-2 py-2 text-right text-amber-700">{inr(purchaseTotals.totalPayable)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 3. STOCK REPORT ==================== */}
      {activeTab === "stock" && (
        <div className="space-y-4">
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <DatePresetBar
                preset={stockPreset}
                onPresetChange={setStockPreset}
                customFrom={stockFrom}
                customTo={stockTo}
                onCustomFromChange={setStockFrom}
                onCustomToChange={setStockTo}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={resetStockFilters}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Filters
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  disabled={pdfGenerating === "stock"}
                  onClick={() => handlePdfDownload("stock")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#155EEF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {pdfGenerating === "stock" ? "Generating PDF..." : "Download PDF"}
                </button>
                <button
                  type="button"
                  disabled={excelGenerating === "stock"}
                  onClick={() => handleExcelDownload("stock")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {excelGenerating === "stock" ? "Exporting..." : "Download Excel"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                  placeholder="Search article, product, colour, series..."
                  className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
                />
              </div>
              <select
                value={stockStatus}
                onChange={(e) => setStockStatus(e.target.value as "all" | "available" | "zero" | "negative")}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
              >
                <option value="all">All Stock</option>
                <option value="available">Available Stock (&gt; 0)</option>
                <option value="zero">Zero Stock (= 0)</option>
                <option value="negative">Negative Stock (&lt; 0)</option>
              </select>
              <select
                value={stockArticle}
                onChange={(e) => setStockArticle(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
              >
                <option value="all">All Articles</option>
                {stockArticleOptions.map((a) => (
                  <option key={a} value={a}>
                    Article: {a}
                  </option>
                ))}
              </select>
              <select
                value={stockColour}
                onChange={(e) => setStockColour(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
              >
                <option value="all">All Colours</option>
                {stockColourOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={stockSeries}
                onChange={(e) => setStockSeries(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#155EEF] focus:outline-none"
              >
                <option value="all">All Size Series</option>
                {stockSeriesOptions.map((s) => (
                  <option key={s} value={s}>
                    Series: {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div id="report-pdf-stock" className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
            <ReportHeader
              company={company}
              title="Stock Report"
              periodLabel={stockRange.label}
              filterSummary={stockFilterSummary}
            />

            <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Catalogues</div>
                <div className="mt-0.5 text-base font-bold text-[#081A38]">{num(stockTotals.totalCatalogues)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Positive Stock Pairs</div>
                <div className="mt-0.5 text-base font-bold text-emerald-700">{num(stockTotals.positivePairs)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Zero Stock Catalogues</div>
                <div className="mt-0.5 text-base font-bold text-slate-700">{num(stockTotals.zeroCatalogues)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Negative Stock Pairs</div>
                <div className="mt-0.5 text-base font-bold text-red-600">{num(stockTotals.negativePairs)}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Net Stock Quantity</div>
                <div
                  className={`mt-0.5 text-base font-bold ${
                    stockTotals.netStockQty < 0 ? "text-red-600" : "text-[#081A38]"
                  }`}
                >
                  {num(stockTotals.netStockQty)}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] font-medium text-slate-500">Total Stock Value</div>
                <div className="mt-0.5 text-base font-bold text-[#155EEF]">{inr(stockTotals.totalStockValue)}</div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-slate-700">
                    <th className="px-2 py-2 whitespace-nowrap">Article No.</th>
                    <th className="px-2 py-2">Product Name</th>
                    <th className="px-2 py-2">Colour</th>
                    <th className="px-2 py-2 whitespace-nowrap">Size Series</th>
                    <th className="px-2 py-2 whitespace-nowrap">HSN</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Opening</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Purchased</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Sold</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Manual Add</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Returns/Adj</th>
                    <th className="px-2 py-2">Size-wise Available</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Closing Stock</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Pur. Rate</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Sell Price</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Stock Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStock.length === 0 ? (
                    <tr>
                      <td colSpan={15} className="px-3 py-8 text-center text-slate-500">
                        No stock catalogues found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredStock.map((r) => (
                      <tr key={r.catalogueKey} className="hover:bg-slate-50/70">
                        <td className="px-2 py-1.5 font-mono font-medium text-[#081A38] whitespace-nowrap">
                          {r.articleNumber}
                        </td>
                        <td className="px-2 py-1.5 text-slate-800">{r.productName}</td>
                        <td className="px-2 py-1.5 text-slate-600">{r.colour}</td>
                        <td className="px-2 py-1.5 font-medium text-slate-700 whitespace-nowrap">{r.sizeSeries}</td>
                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{r.hsnCode}</td>
                        <td
                          className={`px-2 py-1.5 text-right ${
                            r.openingStock < 0 ? "font-semibold text-red-600" : "text-slate-700"
                          }`}
                        >
                          {num(r.openingStock)}
                        </td>
                        <td className="px-2 py-1.5 text-right text-emerald-700">{num(r.purchasedQty)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-700">{num(r.soldQty)}</td>
                        <td className="px-2 py-1.5 text-right text-blue-700">{num(r.manualAddQty)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-700">{num(r.returnsAdjQty)}</td>
                        <td className="px-2 py-1.5 text-[11px] text-slate-600">{r.sizeWiseStockText}</td>
                        <td
                          className={`px-2 py-1.5 text-right font-bold ${
                            r.closingStock < 0
                              ? "text-red-600"
                              : r.closingStock === 0
                                ? "text-slate-400"
                                : "text-[#081A38]"
                          }`}
                        >
                          {num(r.closingStock)}
                        </td>
                        <td className="px-2 py-1.5 text-right text-slate-700">{inr(r.purchaseRate)}</td>
                        <td className="px-2 py-1.5 text-right text-slate-700">{inr(r.sellingPrice)}</td>
                        <td
                          className={`px-2 py-1.5 text-right font-semibold ${
                            r.stockValue < 0 ? "text-red-600" : "text-slate-900"
                          }`}
                        >
                          {inr(r.stockValue)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {filteredStock.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-[#F8FAFC] font-bold text-[#081A38]">
                      <td colSpan={11} className="px-2 py-2">
                        GRAND TOTAL ({num(stockTotals.totalCatalogues)} Catalogues | Positive:{" "}
                        {num(stockTotals.positivePairs)} | Zero: {num(stockTotals.zeroCatalogues)} | Negative:{" "}
                        <span className="text-red-600">{num(stockTotals.negativePairs)}</span>)
                      </td>
                      <td
                        className={`px-2 py-2 text-right ${
                          stockTotals.netStockQty < 0 ? "text-red-600" : "text-[#081A38]"
                        }`}
                      >
                        {num(stockTotals.netStockQty)}
                      </td>
                      <td className="px-2 py-2 text-right">—</td>
                      <td className="px-2 py-2 text-right">—</td>
                      <td className="px-2 py-2 text-right text-[#155EEF]">{inr(stockTotals.totalStockValue)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 4. CUSTOMER LEDGER (PRESERVED) ==================== */}
      {activeTab === "ledger" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
              <div className="text-xs text-slate-500">Total Purchases</div>
              <div className="mt-1 text-base font-bold text-[#081A38]">{inr(extras.purchaseTotal)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
              <div className="text-xs text-slate-500">Supplier Payable</div>
              <div className="mt-1 text-base font-bold text-amber-700">{inr(extras.purchaseDue)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
              <div className="text-xs text-slate-500">Payments Received</div>
              <div className="mt-1 text-base font-bold text-emerald-700">{inr(extras.collectionsTotal)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
              <div className="text-xs text-slate-500">Expenses</div>
              <div className="mt-1 text-base font-bold text-slate-800">{inr(extras.expensesTotal)}</div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#081A38]">All Customers Ledger</h2>
              <Link
                href="/accounts"
                className="text-xs font-medium text-[#155EEF] hover:underline"
              >
                Open Full Accounts &amp; Ledger →
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-slate-700">
                    <th className="px-2.5 py-2">Customer Name</th>
                    <th className="px-2.5 py-2 text-right">Bills</th>
                    <th className="px-2.5 py-2 text-right">Total Sales</th>
                    <th className="px-2.5 py-2 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customers.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                        No customer ledger entries found.
                      </td>
                    </tr>
                  ) : (
                    customers.map((c, idx) => (
                      <tr key={`${c.name}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="px-2.5 py-1.5 font-medium text-[#081A38]">{c.name}</td>
                        <td className="px-2.5 py-1.5 text-right text-slate-700">{num(c.invoices)}</td>
                        <td className="px-2.5 py-1.5 text-right text-slate-800">{inr(c.total)}</td>
                        <td className="px-2.5 py-1.5 text-right font-semibold text-amber-700">
                          {inr(c.due)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
