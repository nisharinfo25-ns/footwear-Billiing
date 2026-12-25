"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Download,
  Eye,
  PackagePlus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { FOOTWEAR_CATEGORIES } from "@/lib/constants";
import { formatDate, todayIST } from "@/lib/dates";
import { inr, num } from "@/lib/money";
import { downloadPdf } from "@/lib/pdf";
import { parseFootwearSizeRange } from "@/lib/size-range";
import type { InventoryVariant } from "@/components/inventory/inventory-manager";

export type StockEntryRecord = {
  id: string;
  entry_number: string;
  entry_date: string;
  reason: "opening" | "existing_physical" | "adjustment" | "other";
  remarks: string | null;
  total_pairs: string | number;
  total_value: string | number;
  status: "recorded" | "reversed";
  created_by_name: string | null;
  reverse_reason?: string | null;
  items?: Array<{
    id: string;
    article_number: string;
    product_name: string;
    colour: string;
    size: string;
    quantity: string | number;
    purchase_rate: string | number;
    sales_rate: string | number;
    mrp: string | number;
  }>;
};

type StockEntryLine = {
  key: string;
  productId: string | null;
  variantId: string | null;
  articleNumber: string;
  productName: string;
  brand: string;
  category: string;
  colour: string;
  size: string;
  quantity: string;
  purchaseRate: string;
  salesRate: string;
  mrp: string;
};

const REASON_LABELS: Record<string, string> = {
  opening: "Opening Stock",
  existing_physical: "Existing Physical Stock",
  adjustment: "Stock Adjustment",
  other: "Other",
};

export function ManualStockEntryWorkspace({
  variants,
  entries,
  onSaved,
}: {
  variants: InventoryVariant[];
  entries: StockEntryRecord[];
  onSaved: () => void;
}) {
  const router = useRouter();
  const [subTab, setSubTab] = useState<"entry" | "history">("entry");
  const [busy, setBusy] = useState(false);
  const [idemKey, setIdemKey] = useState(() => `stk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  // Entry header (NO supplier, invoice, payment, or tax fields)
  const [entryDate, setEntryDate] = useState(todayIST());
  const [reason, setReason] = useState<"opening" | "existing_physical" | "adjustment" | "other">("existing_physical");
  const [remarks, setRemarks] = useState("");
  const [updateMasterPrices, setUpdateMasterPrices] = useState(false);
  const [lines, setLines] = useState<StockEntryLine[]>([]);

  // Size-range builder
  const [prodQuery, setProdQuery] = useState("");
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedArticle, setSelectedArticle] = useState("");
  const [selectedProductName, setSelectedProductName] = useState("");
  const [selectedBrand, setSelectedBrand] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Men");
  const [selectedColour, setSelectedColour] = useState("");
  const [selectedSizeRange, setSelectedSizeRange] = useState("");
  const [selectedPurRate, setSelectedPurRate] = useState("0");
  const [selectedSalesRate, setSelectedSalesRate] = useState("0");
  const [selectedMrp, setSelectedMrp] = useState("0");
  const [sizeQuantities, setSizeQuantities] = useState<Array<{ size: string; variantId: string | null; currentStock: number; qty: string }>>([]);
  const [searchIdx, setSearchIdx] = useState(0);

  // Quick New Product Modal inside Manual Stock Entry
  const [quickProdOpen, setQuickProdOpen] = useState(false);
  const [quickProd, setQuickProd] = useState({
    name: "",
    articleNumber: "",
    brand: "",
    category: "Men",
    colour: "Black",
    sizeRange: "8*10",
    hsnCode: "6402",
    mrp: "",
    purchaseRate: "",
    wholesaleRate: "",
    gstRate: "12",
  });

  // View & Reversal modals
  const [viewEntry, setViewEntry] = useState<StockEntryRecord | null>(null);
  const [reverseEntry, setReverseEntry] = useState<StockEntryRecord | null>(null);
  const [reverseReason, setReverseReason] = useState("");

  const articleGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        productId: string;
        articleNumber: string;
        name: string;
        brand: string;
        category: string;
        colour: string;
        sizeSeries: string;
        purRate: string;
        salesRate: string;
        totalStock: number;
        variants: InventoryVariant[];
      }
    >();
    for (const v of variants) {
      const seriesLbl = (v.size_series || v.size_range || "").trim();
      const key = `${v.product_id}::${(v.colour || "").toLowerCase()}::${seriesLbl.toLowerCase()}`;
      const cur = map.get(key) ?? {
        productId: v.product_id,
        articleNumber: v.article_number,
        name: v.name,
        brand: v.brand || "",
        category: v.category || "",
        colour: v.colour || "",
        sizeSeries: seriesLbl,
        purRate: String(v.purchase_rate ?? 0),
        salesRate: String(v.wholesale_rate ?? 0),
        totalStock: 0,
        variants: [],
      };
      cur.totalStock += num(v.stock_quantity);
      cur.variants.push(v);
      map.set(key, cur);
    }
    return Array.from(map.values()).sort(
      (a, b) => a.articleNumber.localeCompare(b.articleNumber) || a.sizeSeries.localeCompare(b.sizeSeries),
    );
  }, [variants]);

  const matchingGroups = useMemo(() => {
    const term = prodQuery.trim().toLowerCase();
    if (!term) return [];
    return articleGroups
      .filter(
        (g) =>
          g.articleNumber.toLowerCase().includes(term) ||
          g.name.toLowerCase().includes(term) ||
          g.colour.toLowerCase().includes(term) ||
          g.sizeSeries.toLowerCase().includes(term) ||
          g.variants.some((v) => (v.sku ?? "").toLowerCase().includes(term)),
      )
      .slice(0, 20);
  }, [articleGroups, prodQuery]);

  function selectArticleGroup(g: (typeof articleGroups)[number]) {
    setSelectedProductId(g.productId);
    setSelectedArticle(g.articleNumber);
    setSelectedProductName(g.name);
    setSelectedBrand(g.brand);
    setSelectedCategory(g.category || "");
    setSelectedColour(g.colour);
    setSelectedPurRate(g.purRate);
    setSelectedSalesRate(g.salesRate);
    const sizes = g.variants
      .map((v) => ({ size: v.size || "-", variantId: v.id, currentStock: num(v.stock_quantity), qty: "0" }))
      .sort((a, b) => a.size.localeCompare(b.size, undefined, { numeric: true }));
    setSelectedSizeRange(g.sizeSeries || sizes.map((s) => s.size).join(","));
    setSizeQuantities(sizes);
    setProdQuery("");
  }

  function expandSizeRange(raw: string) {
    const { sizes, error } = parseFootwearSizeRange(raw);
    if (error) {
      toast(error, "error");
      return;
    }
    if (!sizes.length) return;
    const seriesNorm = raw.trim().toLowerCase();
    setSizeQuantities(
      sizes.map((s) => {
        const match = variants.find(
          (v) =>
            v.article_number.toLowerCase() === selectedArticle.toLowerCase() &&
            (v.colour || "").toLowerCase() === selectedColour.toLowerCase() &&
            (v.size_series || v.size_range || "").trim().toLowerCase() === seriesNorm &&
            (v.size || "").toLowerCase() === s.toLowerCase(),
        );
        return { size: s, variantId: match?.id ?? null, currentStock: num(match?.stock_quantity ?? 0), qty: "0" };
      }),
    );
  }

  function addGroupToEntry() {
    if (!selectedArticle.trim() || !selectedProductName.trim()) {
      toast("Select or create a product first.", "error");
      return;
    }
    const valid = sizeQuantities.filter((sq) => Number(sq.qty) > 0);
    if (valid.length === 0) {
      toast("Enter quantity (> 0) for at least one size.", "error");
      return;
    }
    const newLines: StockEntryLine[] = valid.map((sq) => ({
      key: `${selectedArticle}-${selectedColour}-${sq.size}-${Date.now()}-${Math.random()}`,
      productId: selectedProductId,
      variantId: sq.variantId,
      articleNumber: selectedArticle,
      productName: selectedProductName,
      brand: selectedBrand,
      category: selectedCategory,
      colour: selectedColour,
      size: sq.size,
      sizeSeries: selectedSizeRange || sq.size,
      seriesSizes: sizeQuantities.map((x) => x.size),
      quantity: sq.qty,
      purchaseRate: selectedPurRate || "0",
      salesRate: selectedSalesRate || "0",
      mrp: selectedMrp || "0",
    }));
    setLines((prev) => [...prev, ...newLines]);
    setSelectedProductId(null);
    setSelectedArticle("");
    setSelectedProductName("");
    setSelectedColour("");
    setSelectedSizeRange("");
    setSizeQuantities([]);
    toast(`Added ${valid.length} size line(s) to stock entry.`);
  }

  async function createQuickProduct() {
    if (!quickProd.name.trim() || !quickProd.articleNumber.trim()) {
      toast("Product name and article number are required.", "error");
      return;
    }
    const { sizes, error } = parseFootwearSizeRange(quickProd.sizeRange);
    if (error || sizes.length === 0) {
      toast(error || "Enter a valid size range (e.g. 8*10).", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: quickProd.name,
          articleNumber: quickProd.articleNumber,
          brand: quickProd.brand,
          category: quickProd.category,
          colour: quickProd.colour,
          sizeRange: quickProd.sizeRange,
          hsnCode: quickProd.hsnCode || "6402",
          mrp: Number(quickProd.mrp) || 0,
          purchaseRate: Number(quickProd.purchaseRate) || 0,
          wholesaleRate: Number(quickProd.wholesaleRate) || 0,
          gstRate: Number(quickProd.gstRate) || 12,
          unit: "pairs",
          active: true,
          variants: sizes.map((s) => ({
            size: s,
            colour: quickProd.colour,
            sku: `${quickProd.articleNumber}-${quickProd.colour.slice(0, 3).toUpperCase()}-${s}`,
            openingStock: 0,
            active: true,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not create product.");

      const searchRes = await fetch(`/api/products/search?q=${encodeURIComponent(quickProd.articleNumber)}`);
      const searchJson = await searchRes.json().catch(() => ({ items: [] }));
      const createdVars = (searchJson.items ?? []).filter(
        (x: any) => x.article_number.toLowerCase() === quickProd.articleNumber.toLowerCase(),
      );

      setSelectedProductId(data.id);
      setSelectedArticle(quickProd.articleNumber);
      setSelectedProductName(quickProd.name);
      setSelectedBrand(quickProd.brand);
      setSelectedCategory(quickProd.category);
      setSelectedColour(quickProd.colour);
      setSelectedPurRate(quickProd.purchaseRate || "0");
      setSelectedSalesRate(quickProd.wholesaleRate || "0");
      setSelectedMrp(quickProd.mrp || "0");
      setSelectedSizeRange(quickProd.sizeRange);
      setSizeQuantities(
        sizes.map((s) => {
          const m = createdVars.find((v: any) => v.size.toLowerCase() === s.toLowerCase());
          return { size: s, variantId: m?.variant_id ?? null, currentStock: 0, qty: "0" };
        }),
      );
      setQuickProdOpen(false);
      toast("Product created. Enter size quantities below and add to entry.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create product.", "error");
    } finally {
      setBusy(false);
    }
  }

  const totalPairs = useMemo(() => lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0), [lines]);
  const totalValue = useMemo(
    () => lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.purchaseRate) || 0), 0),
    [lines],
  );

  async function saveStockEntry() {
    if (lines.length === 0) {
      toast("Add at least one product line before saving.", "error");
      return;
    }
    if ((reason === "adjustment" || reason === "other") && remarks.trim().length < 3) {
      toast("Remarks are required for Stock Adjustment or Other reasons.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/inventory/stock-entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: idemKey,
          entryDate,
          reason,
          remarks,
          updateMasterPrices,
          items: lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            articleNumber: l.articleNumber,
            productName: l.productName,
            brand: l.brand,
            category: l.category,
            colour: l.colour,
            size: l.size,
            quantity: Number(l.quantity),
            purchaseRate: Number(l.purchaseRate || 0),
            salesRate: Number(l.salesRate || 0),
            mrp: Number(l.mrp || 0),
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save stock entry.");
      toast(data.duplicate ? "Stock entry already saved." : `Stock entry ${data.entryNumber} saved (+${totalPairs} pairs).`);
      setLines([]);
      setRemarks("");
      setIdemKey(`stk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      router.refresh();
      onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save stock entry.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function submitReversal() {
    if (!reverseEntry) return;
    if (reverseReason.trim().length < 3) {
      toast("Enter a reversal reason (min 3 characters).", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/inventory/stock-entries/reverse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entryId: reverseEntry.id, reason: reverseReason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not reverse stock entry.");
      toast(`Reversed ${reverseEntry.entry_number} and updated inventory.`);
      setReverseEntry(null);
      setReverseReason("");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not reverse stock entry.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function exportEntriesExcel() {
    const XLSX = await import("xlsx");
    const rows = entries.flatMap((e) =>
      (e.items ?? []).length > 0
        ? (e.items ?? []).map((it) => ({
            EntryNo: e.entry_number,
            Date: formatDate(e.entry_date),
            Reason: REASON_LABELS[e.reason] ?? e.reason,
            Article: it.article_number,
            Product: it.product_name,
            Colour: it.colour,
            Size: it.size,
            Quantity: num(it.quantity),
            PurchaseRate: num(it.purchase_rate),
            Status: e.status,
            CreatedBy: e.created_by_name || "-",
          }))
        : [
            {
              EntryNo: e.entry_number,
              Date: formatDate(e.entry_date),
              Reason: REASON_LABELS[e.reason] ?? e.reason,
              Article: "-",
              Product: "-",
              Colour: "-",
              Size: "-",
              Quantity: num(e.total_pairs),
              PurchaseRate: 0,
              Status: e.status,
              CreatedBy: e.created_by_name || "-",
            },
          ],
    );
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Manual Stock Entries");
    XLSX.writeFile(wb, `manual-stock-entries-${todayIST()}.xlsx`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-ink-200 bg-white p-1">
          <button
            type="button"
            className={`btn-sm rounded-md ${subTab === "entry" ? "btn-dark" : "btn-ghost"}`}
            onClick={() => setSubTab("entry")}
          >
            <Plus className="h-3.5 w-3.5" /> New Manual Stock Entry
          </button>
          <button
            type="button"
            className={`btn-sm rounded-md ${subTab === "history" ? "btn-dark" : "btn-ghost"}`}
            onClick={() => setSubTab("history")}
          >
            Stock Entry History ({entries.length})
          </button>
        </div>
        {subTab === "history" ? (
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-outline btn-sm"
              onClick={() => void downloadPdf("manual-stock-history-table", `manual-stock-history-${todayIST()}.pdf`)}
            >
              <Download className="h-3.5 w-3.5" /> PDF
            </button>
            <button type="button" className="btn-outline btn-sm" onClick={exportEntriesExcel}>
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            <button type="button" className="btn-outline btn-sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
          </div>
        ) : null}
      </div>

      {subTab === "entry" ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
          <div className="space-y-4">
            <section className="card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="card-title">Stock Entry Details</h2>
                  <p className="text-[11px] text-ink-400">
                    Direct inventory addition without supplier invoice, GST, or Cash &amp; Bank entries.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="label">Stock Entry Date *</label>
                  <input type="date" className="input" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
                </div>
                <div>
                  <label className="label">Stock Entry Reason *</label>
                  <select
                    className="select"
                    value={reason}
                    onChange={(e) => setReason(e.target.value as any)}
                  >
                    <option value="opening">Opening Stock</option>
                    <option value="existing_physical">Existing Physical Stock</option>
                    <option value="adjustment">Stock Adjustment</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="label">Remarks {reason === "adjustment" || reason === "other" ? "*" : ""}</label>
                  <input
                    className="input"
                    placeholder="Reason / shelf note"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                  />
                </div>
              </div>
            </section>

            <section className="card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="card-title">Add Products (Size Range e.g. 8*10)</h2>
                  <p className="text-[11px] text-ink-400">
                    Search article, product, or SKU; enter size-wise pairs and add multiple products to one entry.
                  </p>
                </div>
                <button type="button" className="btn-outline btn-xs" onClick={() => setQuickProdOpen(true)}>
                  <PackagePlus className="h-3.5 w-3.5" /> Add New Product
                </button>
              </div>

              <div className="relative mb-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gold-700" />
                <input
                  className="input h-10 pl-9"
                  placeholder="Search article number, product name, colour, or size series..."
                  value={prodQuery}
                  onChange={(e) => {
                    setProdQuery(e.target.value);
                    setSearchIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setSearchIdx((i) => Math.min(i + 1, Math.max(matchingGroups.length - 1, 0)));
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setSearchIdx((i) => Math.max(i - 1, 0));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const pick = matchingGroups[searchIdx];
                      if (pick) selectArticleGroup(pick);
                    }
                  }}
                />
                {matchingGroups.length > 0 ? (
                  <div className="absolute left-0 right-0 z-20 mt-1 max-h-60 overflow-y-auto rounded-md border border-ink-200 bg-white shadow-xl">
                    {matchingGroups.map((g, idx) => (
                      <button
                        key={`${g.productId}-${g.colour}-${g.sizeSeries}`}
                        type="button"
                        className={`flex w-full items-center justify-between border-b border-ink-100 px-3 py-2 text-left text-[12.5px] ${
                          idx === searchIdx ? "bg-gold-50" : "hover:bg-ink-50"
                        }`}
                        onMouseEnter={() => setSearchIdx(idx)}
                        onClick={() => selectArticleGroup(g)}
                      >
                        <span className="font-semibold text-ink-900">
                          {g.articleNumber} – {g.name} – {g.colour || "Default"} – {g.sizeSeries || "-"}
                        </span>
                        <span className={`text-[11px] font-semibold ${g.totalStock < 0 ? "text-red-600" : "text-ink-500"}`}>
                          Stock: {g.totalStock} pairs
                        </span>
                      </button>
                    ))}
                  </div>
                ) : prodQuery.trim() ? (
                  <div className="absolute left-0 right-0 z-20 mt-1 flex items-center justify-between rounded-md border border-ink-200 bg-white px-3 py-2.5 text-[12px] shadow-xl">
                    <span className="text-ink-500">Product not found in master.</span>
                    <button
                      type="button"
                      className="btn-primary btn-xs"
                      onClick={() => {
                        setQuickProd((prev) => ({
                          ...prev,
                          articleNumber: prodQuery.trim().toUpperCase(),
                          name: prodQuery.trim(),
                        }));
                        setQuickProdOpen(true);
                      }}
                    >
                      <Plus className="h-3 w-3" /> Add New Product
                    </button>
                  </div>
                ) : null}
              </div>

              {selectedArticle ? (
                <div className="rounded-lg border border-ink-200 bg-ink-50/70 p-3 space-y-3">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
                    <div>
                      <label className="label">Article</label>
                      <input className="input h-8 bg-white" value={selectedArticle} readOnly />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="label">Product</label>
                      <input className="input h-8 bg-white" value={selectedProductName} readOnly />
                    </div>
                    <div>
                      <label className="label">Colour</label>
                      <input
                        className="input h-8 bg-white"
                        value={selectedColour}
                        onChange={(e) => setSelectedColour(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label">Size (e.g. 8*10)</label>
                      <input
                        className="input h-8 bg-white"
                        value={selectedSizeRange}
                        onChange={(e) => setSelectedSizeRange(e.target.value)}
                        onBlur={(e) => expandSizeRange(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label">Pur. Rate (opt)</label>
                      <input
                        type="number"
                        className="input h-8 bg-white"
                        value={selectedPurRate}
                        onChange={(e) => setSelectedPurRate(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    {sizeQuantities.map((sq, idx) => {
                      const addVal = Math.max(0, Number(sq.qty) || 0);
                      const updated = sq.currentStock + addVal;
                      return (
                        <div key={sq.size} className="w-28 rounded border border-ink-200 bg-white p-1.5 text-center">
                          <div className="text-[11px] font-bold text-ink-800">Size {sq.size}</div>
                          <div className={`text-[10px] ${sq.currentStock < 0 ? "font-semibold text-red-600" : "text-ink-400"}`}>
                            Curr: {sq.currentStock}
                          </div>
                          <input
                            type="number"
                            min="0"
                            className="input mt-1 h-7 bg-white text-center text-[12px]"
                            placeholder="0"
                            value={sq.qty}
                            onChange={(e) =>
                              setSizeQuantities((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)),
                              )
                            }
                          />
                          <div className="mt-0.5 text-[10px] font-semibold text-emerald-700">
                            New: {updated}
                          </div>
                        </div>
                      );
                    })}
                    <button type="button" className="btn-primary btn-sm ml-auto" onClick={addGroupToEntry}>
                      <Plus className="h-3.5 w-3.5" /> Add to Entry
                    </button>
                  </div>
                </div>
              ) : null}

              {lines.length > 0 ? (
                <div className="table-wrap mt-4">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Article</th>
                        <th>Product</th>
                        <th>Colour</th>
                        <th>Size</th>
                        <th className="text-right">Qty (Pairs)</th>
                        <th className="text-right">Pur. Rate</th>
                        <th className="text-right">Value</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l) => (
                        <tr key={l.key}>
                          <td className="font-semibold">{l.articleNumber}</td>
                          <td>{l.productName}</td>
                          <td>{l.colour || "-"}</td>
                          <td>{l.size}</td>
                          <td className="text-right font-semibold">{l.quantity}</td>
                          <td className="text-right">{inr(l.purchaseRate)}</td>
                          <td className="text-right font-semibold">
                            {inr((Number(l.quantity) || 0) * (Number(l.purchaseRate) || 0))}
                          </td>
                          <td className="text-right">
                            <button
                              type="button"
                              className="btn-ghost btn-xs text-red-600"
                              onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>
          </div>

          <aside className="space-y-4">
            <section className="card p-4 space-y-3">
              <h2 className="card-title">Stock Entry Summary</h2>
              <div className="space-y-1.5 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-ink-500">Product Lines</span>
                  <strong>{lines.length}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-500">Total Pairs Added</span>
                  <strong className="text-emerald-700">+{totalPairs}</strong>
                </div>
                <div className="flex justify-between border-t border-ink-200 pt-2">
                  <span className="font-semibold">Stock Valuation</span>
                  <strong>{inr(totalValue)}</strong>
                </div>
              </div>
              <label className="flex items-center gap-2 text-[12px] text-ink-600 pt-1">
                <input
                  type="checkbox"
                  checked={updateMasterPrices}
                  onChange={(e) => setUpdateMasterPrices(e.target.checked)}
                />
                Update product master rates
              </label>
              <button
                type="button"
                className="btn-primary w-full"
                onClick={() => void saveStockEntry()}
                disabled={busy || lines.length === 0}
              >
                {busy ? <Spinner /> : <CheckCircle2 className="h-4 w-4" />} Save Stock
              </button>
            </section>
          </aside>
        </div>
      ) : (
        <section id="manual-stock-history-table" className="card">
          {entries.length === 0 ? (
            <EmptyState
              title="No manual stock entries yet"
              description="Use New Manual Stock Entry to add opening or physical stock without creating a purchase."
            />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Entry No</th>
                    <th>Date</th>
                    <th>Reason</th>
                    <th>Remarks</th>
                    <th className="text-right">Pairs Added</th>
                    <th>Created By</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id}>
                      <td className="font-semibold text-ink-900">{e.entry_number}</td>
                      <td className="whitespace-nowrap">{formatDate(e.entry_date)}</td>
                      <td><Badge tone="info">{REASON_LABELS[e.reason] ?? e.reason}</Badge></td>
                      <td className="max-w-[220px] truncate text-[12px] text-ink-500">{e.remarks || "-"}</td>
                      <td className="text-right font-semibold text-emerald-700">+{num(e.total_pairs)}</td>
                      <td className="text-[12px] text-ink-500">{e.created_by_name || "-"}</td>
                      <td>
                        <Badge tone={e.status === "recorded" ? "success" : "danger"}>
                          {e.status}
                        </Badge>
                      </td>
                      <td className="text-right">
                        <div className="flex justify-end gap-1">
                          <button type="button" className="btn-ghost btn-xs" onClick={() => setViewEntry(e)} title="View">
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {e.status === "recorded" ? (
                            <button
                              type="button"
                              className="btn-ghost btn-xs text-amber-700"
                              onClick={() => {
                                setReverseEntry(e);
                                setReverseReason("");
                              }}
                              title="Authorized Reversal"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Quick Product Modal */}
      <Modal
        open={quickProdOpen}
        onClose={() => setQuickProdOpen(false)}
        title="Add New Product (Manual Stock Entry)"
        subtitle="Creates product + size variants and loads them into this stock entry."
        size="lg"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setQuickProdOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary btn-sm" onClick={() => void createQuickProduct()} disabled={busy}>
              {busy ? <Spinner /> : null} Create &amp; Use
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2"><label className="label">Product Name *</label><input className="input" value={quickProd.name} onChange={(e) => setQuickProd({ ...quickProd, name: e.target.value })} /></div>
          <div><label className="label">Article Number *</label><input className="input uppercase" value={quickProd.articleNumber} onChange={(e) => setQuickProd({ ...quickProd, articleNumber: e.target.value.toUpperCase() })} /></div>
          <div><label className="label">Brand</label><input className="input" value={quickProd.brand} onChange={(e) => setQuickProd({ ...quickProd, brand: e.target.value })} /></div>
          <div>
            <label className="label">Category</label>
            <select className="select" value={quickProd.category} onChange={(e) => setQuickProd({ ...quickProd, category: e.target.value })}>
              {FOOTWEAR_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div><label className="label">Colour *</label><input className="input" value={quickProd.colour} onChange={(e) => setQuickProd({ ...quickProd, colour: e.target.value })} /></div>
          <div><label className="label">Size / Range (e.g. 8*10) *</label><input className="input" value={quickProd.sizeRange} onChange={(e) => setQuickProd({ ...quickProd, sizeRange: e.target.value })} /></div>
          <div><label className="label">Purchase Rate (opt)</label><input type="number" className="input" value={quickProd.purchaseRate} onChange={(e) => setQuickProd({ ...quickProd, purchaseRate: e.target.value })} /></div>
          <div><label className="label">Sales Rate (opt)</label><input type="number" className="input" value={quickProd.wholesaleRate} onChange={(e) => setQuickProd({ ...quickProd, wholesaleRate: e.target.value })} /></div>
          <div><label className="label">MRP (opt)</label><input type="number" className="input" value={quickProd.mrp} onChange={(e) => setQuickProd({ ...quickProd, mrp: e.target.value })} /></div>
        </div>
      </Modal>

      {/* View Entry Modal */}
      <Modal
        open={Boolean(viewEntry)}
        onClose={() => setViewEntry(null)}
        title={`Stock Entry · ${viewEntry?.entry_number ?? ""}`}
        subtitle={viewEntry ? `${formatDate(viewEntry.entry_date)} · ${REASON_LABELS[viewEntry.reason] ?? viewEntry.reason}` : ""}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setViewEntry(null)}>Close</button>
            {viewEntry ? (
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => void downloadPdf("view-stock-entry-pdf", `${viewEntry.entry_number.replace(/\//g, "-")}.pdf`)}
              >
                <Download className="h-3.5 w-3.5" /> Download PDF
              </button>
            ) : null}
          </>
        }
      >
        {viewEntry ? (
          <div id="view-stock-entry-pdf" className="p-4 space-y-3">
            <div className="text-[12px] text-ink-600">
              Remarks: <strong>{viewEntry.remarks || "-"}</strong> · Total Pairs: <strong>{num(viewEntry.total_pairs)}</strong>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Article</th>
                    <th>Product</th>
                    <th>Colour</th>
                    <th>Size</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Pur. Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {(viewEntry.items ?? []).map((it) => (
                    <tr key={it.id}>
                      <td className="font-semibold">{it.article_number}</td>
                      <td>{it.product_name}</td>
                      <td>{it.colour || "-"}</td>
                      <td>{it.size}</td>
                      <td className="text-right font-semibold">{num(it.quantity)}</td>
                      <td className="text-right">{inr(it.purchase_rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Authorized Reversal Modal */}
      <Modal
        open={Boolean(reverseEntry)}
        onClose={() => setReverseEntry(null)}
        title={`Reverse Stock Entry · ${reverseEntry?.entry_number ?? ""}`}
        subtitle="Deducts the added pairs from inventory (blocked if stock would become negative)."
        size="sm"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setReverseEntry(null)}>Cancel</button>
            <button type="button" className="btn-danger btn-sm" onClick={() => void submitReversal()} disabled={busy}>
              {busy ? <Spinner /> : <RotateCcw className="h-3.5 w-3.5" />} Confirm Reversal
            </button>
          </>
        }
      >
        <div className="p-4 space-y-3">
          <div>
            <label className="label">Reversal Reason *</label>
            <input
              className="input"
              placeholder="e.g. Wrong article or duplicate physical count"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
