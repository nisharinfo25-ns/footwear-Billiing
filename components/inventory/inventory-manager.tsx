"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  Download,
  History,
  PackageSearch,
  Plus,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { formatDate, todayIST } from "@/lib/dates";
import { inr, num } from "@/lib/money";
import { downloadPdf } from "@/lib/pdf";
import { parseFootwearSizeRange } from "@/lib/size-range";
import { ManualStockEntryWorkspace, type StockEntryRecord } from "@/components/inventory/manual-stock-entry";

export type InventoryVariant = {
  id: string;
  product_id: string;
  series_id?: string | null;
  size_series?: string | null;
  hsn_code?: string | null;
  name: string;
  article_number: string;
  brand?: string | null;
  category?: string | null;
  size_range?: string | null;
  size: string;
  colour: string;
  sku: string | null;
  unit: string;
  purchase_rate?: string | number;
  wholesale_rate: string | number;
  stock_quantity: string | number;
  low_stock_level: string | number | null;
  active: boolean;
  updated_at?: string;
};

export type MovementRow = {
  id: string;
  movement_type: string;
  quantity: string | number;
  previous_stock?: string | number | null;
  balance_after: string | number | null;
  notes: string | null;
  reference_type: string | null;
  reference_number?: string | null;
  created_at: string;
  created_by_name: string | null;
  article_number: string;
  name: string;
  size: string;
  colour: string;
};

type GroupedArticle = {
  productId: string;
  articleNumber: string;
  name: string;
  brand: string;
  category: string;
  hsnCode: string;
  sizeRange: string;
  colours: string[];
  totalPairs: number;
  purchaseRate: number;
  salesRate: number;
  threshold: number;
  lastUpdated: string | null;
  variants: InventoryVariant[];
  byColour: Array<{ colour: string; total: number; variants: InventoryVariant[] }>;
};

export function InventoryManager({
  variants,
  movements,
  stockEntries = [],
  isAdmin,
  defaultThreshold,
}: {
  variants: InventoryVariant[];
  movements: MovementRow[];
  stockEntries?: StockEntryRecord[];
  isAdmin: boolean;
  defaultThreshold: number;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"stock" | "manual" | "movements">("stock");
  const [query, setQuery] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<InventoryVariant | null>(null);
  const [form, setForm] = useState({ quantity: "", movementType: "adjustment", notes: "" });
  const [busy, setBusy] = useState(false);
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [newProd, setNewProd] = useState({
    articleNumber: "",
    name: "",
    colour: "",
    sizeRange: "",
    hsnCode: "",
    purchaseRate: "",
    wholesaleRate: "",
    openingStock: "",
  });

  function openAddProductModal() {
    setNewProd({
      articleNumber: "",
      name: "",
      colour: "",
      sizeRange: "",
      hsnCode: "",
      purchaseRate: "",
      wholesaleRate: "",
      openingStock: "",
    });
    setProdModalOpen(true);
  }

  const parsedNewProdRange = useMemo(() => parseFootwearSizeRange(newProd.sizeRange), [newProd.sizeRange]);
  const isNewProdValid =
    newProd.articleNumber.trim().length > 0 &&
    newProd.name.trim().length > 0 &&
    newProd.colour.trim().length > 0 &&
    !parsedNewProdRange.error &&
    parsedNewProdRange.sizes.length > 0 &&
    newProd.hsnCode.trim().length >= 4 &&
    newProd.purchaseRate.trim() !== "" &&
    Number(newProd.purchaseRate) >= 0 &&
    newProd.wholesaleRate.trim() !== "" &&
    Number(newProd.wholesaleRate) > 0;

  async function saveNewProduct() {
    if (!isNewProdValid) {
      toast("Enter Article Number, Product Name, Colour, Size Series, HSN Code, Purchase Rate and Selling Price.", "error");
      return;
    }
    const dupExists = variants.some(
      (v) =>
        v.article_number.trim().toLowerCase() === newProd.articleNumber.trim().toLowerCase() &&
        (v.colour || "").trim().toLowerCase() === newProd.colour.trim().toLowerCase() &&
        (v.size_series || v.size_range || "").trim().toLowerCase() === newProd.sizeRange.trim().toLowerCase(),
    );
    if (dupExists) {
      toast("This catalogue already exists. Use Add Stock to update its stock.", "error");
      return;
    }
    const { sizes } = parsedNewProdRange;
    setBusy(true);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          articleNumber: newProd.articleNumber.trim(),
          name: newProd.name.trim(),
          category: "",
          colour: newProd.colour.trim(),
          sizeRange: newProd.sizeRange.trim(),
          hsnCode: newProd.hsnCode.trim(),
          purchaseRate: Number(newProd.purchaseRate) || 0,
          wholesaleRate: Number(newProd.wholesaleRate) || 0,
          mrp: 0,
          gstRate: 0,
          unit: "pairs",
          active: true,
          variants: sizes.map((sz) => ({
            size: sz,
            colour: newProd.colour.trim(),
            sku: `${newProd.articleNumber.trim()}-${newProd.colour.trim().slice(0, 3).toUpperCase()}-${newProd.sizeRange.trim()}-${sz}`,
            purchaseRate: Number(newProd.purchaseRate) || 0,
            wholesaleRate: Number(newProd.wholesaleRate) || 0,
            openingStock: Number(newProd.openingStock) || 0,
            active: true,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not create product.");
      toast("Product catalogue created in Inventory.");
      setProdModalOpen(false);
      setNewProd({
        articleNumber: "",
        name: "",
        colour: "",
        sizeRange: "",
        hsnCode: "",
        purchaseRate: "",
        wholesaleRate: "",
        openingStock: "",
      });
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create product.", "error");
    } finally {
      setBusy(false);
    }
  }

  const categories = useMemo(
    () => Array.from(new Set(variants.map((v) => v.category).filter(Boolean))).sort() as string[],
    [variants],
  );

  const grouped = useMemo<GroupedArticle[]>(() => {
    const map = new Map<string, InventoryVariant[]>();
    for (const v of variants) {
      const seriesKey = (v.size_series || v.size_range || "").trim().toLowerCase();
      const catKey = `${v.product_id}::${(v.colour || "").trim().toLowerCase()}::${seriesKey}`;
      const list = map.get(catKey) ?? [];
      list.push(v);
      map.set(catKey, list);
    }

    const result: GroupedArticle[] = [];
    for (const [catKey, list] of map.entries()) {
      const first = list[0];
      const totalPairs = list.reduce((s, v) => s + num(v.stock_quantity), 0);
      const threshold = num(first.low_stock_level ?? defaultThreshold);
      const colourMap = new Map<string, InventoryVariant[]>();
      for (const v of list) {
        const c = v.colour || "Default";
        const arr = colourMap.get(c) ?? [];
        arr.push(v);
        colourMap.set(c, arr);
      }
      const byColour = Array.from(colourMap.entries()).map(([colour, vars]) => ({
        colour,
        total: vars.reduce((s, x) => s + num(x.stock_quantity), 0),
        variants: vars.sort((a, b) => a.size.localeCompare(b.size, undefined, { numeric: true })),
      }));
      const sizes = Array.from(new Set(list.map((v) => v.size).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true }),
      );
      const sizeRange = first.size_series || first.size_range || (sizes.length > 1 ? `${sizes[0]}*${sizes[sizes.length - 1]}` : sizes[0] || "-");
      const lastUpdated = list.reduce<string | null>((latest, v) => {
        if (!v.updated_at) return latest;
        return !latest || v.updated_at > latest ? v.updated_at : latest;
      }, null);

      result.push({
        productId: catKey,
        articleNumber: first.article_number,
        name: first.name,
        brand: first.brand ?? "",
        category: first.category ?? "",
        hsnCode: first.hsn_code ?? "",
        sizeRange,
        colours: Array.from(colourMap.keys()),
        totalPairs,
        purchaseRate: num(first.purchase_rate ?? 0),
        salesRate: num(first.wholesale_rate ?? 0),
        threshold,
        lastUpdated,
        variants: list,
        byColour,
      });
    }
    return result.sort((a, b) => a.articleNumber.localeCompare(b.articleNumber) || a.sizeRange.localeCompare(b.sizeRange));
  }, [variants, defaultThreshold]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return grouped.filter((g) => {
      if (catFilter !== "all" && g.category !== catFilter) return false;
      if (stockFilter === "low" && (g.totalPairs <= 0 || g.totalPairs > g.threshold)) return false;
      if (stockFilter === "out" && g.totalPairs > 0) return false;
      if (!q) return true;
      return (
        g.articleNumber.toLowerCase().includes(q) ||
        g.name.toLowerCase().includes(q) ||
        g.brand.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.colours.some((c) => c.toLowerCase().includes(q)) ||
        g.variants.some((v) => v.size.toLowerCase().includes(q) || (v.sku ?? "").toLowerCase().includes(q))
      );
    });
  }, [grouped, query, catFilter, stockFilter]);

  const stats = useMemo(() => {
    const today = todayIST();
    const totalProducts = grouped.length;
    const totalPairs = grouped.reduce((s, g) => s + g.totalPairs, 0);
    const totalValue = variants.reduce((s, v) => s + num(v.stock_quantity) * num(v.wholesale_rate), 0);
    const lowStock = grouped.filter((g) => g.totalPairs > 0 && g.totalPairs <= g.threshold).length;
    const outOfStock = grouped.filter((g) => g.totalPairs <= 0).length;
    let todayIn = 0;
    let todayOut = 0;
    for (const m of movements) {
      if (String(m.created_at).slice(0, 10) === today) {
        const q = num(m.quantity);
        if (q > 0) todayIn += q;
        if (q < 0) todayOut += Math.abs(q);
      }
    }
    return { totalProducts, totalPairs, totalValue, lowStock, outOfStock, todayIn, todayOut };
  }, [grouped, variants, movements]);

  function toggleExpand(productId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }

  async function exportExcel() {
    const XLSX = await import("xlsx");
    if (tab === "movements") {
      const mRows = movements.map((m) => ({
        DateTime: m.created_at.slice(0, 16).replace("T", " "),
        Article: m.article_number,
        Product: m.name,
        Colour: m.colour || "-",
        Size: m.size || "-",
        Type: m.movement_type,
        Previous: m.previous_stock ?? "-",
        Quantity: num(m.quantity),
        Updated: m.balance_after ?? "-",
        Reference: m.reference_number || m.notes || m.reference_type || "-",
        By: m.created_by_name || "-",
      }));
      const sheet = XLSX.utils.json_to_sheet(mRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheet, "Stock Movements");
      XLSX.writeFile(wb, `stock-movements-${todayIST()}.xlsx`);
      return;
    }
    const filteredVariants = filtered.flatMap((g) => g.variants);
    const rows = filteredVariants.map((v) => ({
      Article: v.article_number,
      Product: v.name,
      Category: v.category ?? "",
      Series: v.size_series || v.size_range || "-",
      Colour: v.colour,
      Size: v.size,
      HSN: v.hsn_code || "6402",
      SKU: v.sku ?? "",
      "Available Pairs": num(v.stock_quantity),
      "Purchase Rate": num(v.purchase_rate ?? 0),
      "Sales Rate": num(v.wholesale_rate),
      Value: num(v.stock_quantity) * num(v.wholesale_rate),
    }));
    const sheet = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Inventory");
    XLSX.writeFile(wb, `inventory-${todayIST()}.xlsx`);
  }

  function openAdjust(variant: InventoryVariant) {
    setSelected(variant);
    setForm({ quantity: "", movementType: "adjustment", notes: "" });
    setOpen(true);
  }

  async function saveAdjustment() {
    if (!selected) return;
    const qty = Number(form.quantity);
    if (!qty) {
      toast("Enter a non-zero quantity.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/inventory/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variantId: selected.id,
          quantity: qty,
          movementType: form.movementType,
          notes: form.notes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not adjust the stock.");
      toast(`Stock updated for ${selected.article_number} / ${selected.size}.`);
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not adjust the stock.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-wrap">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Inventory</h1>
          <p className="page-subtitle">Article-grouped footwear inventory with colour &amp; size-wise pair breakdown and movement audit.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={openAddProductModal}
          >
            <Plus className="h-3.5 w-3.5" /> Add Product
          </button>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => setTab("manual")}
          >
            <Plus className="h-3.5 w-3.5" /> Add Stock
          </button>
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={() => void downloadPdf("inventory-stock-table", `available-stock-${todayIST()}.pdf`)}
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </button>
          <button type="button" className="btn-outline btn-sm" onClick={exportExcel}>
            <Download className="h-3.5 w-3.5" /> Excel
          </button>
          <div className="flex items-center gap-1 rounded-lg border border-ink-200 bg-white p-1">
            <button className={`btn-sm rounded-md ${tab === "stock" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("stock")}>
              <Boxes className="h-3.5 w-3.5" /> Stock ({grouped.length})
            </button>
            <button className={`btn-sm rounded-md ${tab === "manual" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("manual")}>
              <Plus className="h-3.5 w-3.5" /> Manual Entry ({stockEntries.length})
            </button>
            <button className={`btn-sm rounded-md ${tab === "movements" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("movements")}>
              <History className="h-3.5 w-3.5" /> Movements ({movements.length})
            </button>
          </div>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-7">
        <div className="stat-card"><div className="stat-label">Total Products</div><div className="stat-value">{stats.totalProducts}</div></div>
        <div className="stat-card"><div className="stat-label">Available Pairs</div><div className="stat-value">{stats.totalPairs.toLocaleString("en-IN")}</div></div>
        <div className="stat-card"><div className="stat-label">Stock Value</div><div className="stat-value">{inr(stats.totalValue, 0)}</div></div>
        <div className="stat-card"><div className="stat-label">Low Stock</div><div className="stat-value text-amber-700">{stats.lowStock}</div></div>
        <div className="stat-card"><div className="stat-label">Out of Stock</div><div className="stat-value text-red-700">{stats.outOfStock}</div></div>
        <div className="stat-card"><div className="stat-label">Today Stock In</div><div className="stat-value text-emerald-700">+{stats.todayIn}</div></div>
        <div className="stat-card"><div className="stat-label">Today Stock Out</div><div className="stat-value text-red-700">-{stats.todayOut}</div></div>
      </div>

      {tab === "manual" ? (
        <ManualStockEntryWorkspace
          variants={variants}
          entries={stockEntries}
          onSaved={() => setTab("stock")}
        />
      ) : null}

      {tab === "stock" ? (
        <>
          <div className="card mb-4 p-3">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
              <div className="relative md:col-span-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                <input className="input pl-8" placeholder="Search article, product, colour, size, or SKU" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <select className="select" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                <option value="all">All categories</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select className="select" value={stockFilter} onChange={(e) => setStockFilter(e.target.value)}>
                <option value="all">All stock levels</option>
                <option value="low">Low stock</option>
                <option value="out">Out of stock</option>
              </select>
            </div>
          </div>

          <section className="card">
            {filtered.length === 0 ? (
              <EmptyState icon={<PackageSearch className="h-5 w-5" />} title="No inventory items found" description="Adjust filters or record a purchase to add stock." />
            ) : (
              <div id="inventory-stock-table" className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th></th>
                      <th>Article No.</th>
                      <th>Product Name</th>
                      <th>Category</th>
                      <th>Colours</th>
                      <th>Size Range</th>
                      <th className="text-right">Total Pairs</th>
                      <th className="text-right">Pur. Rate</th>
                      <th className="text-right">Sales Rate</th>
                      <th>Status</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((g) => {
                      const isOpen = expanded.has(g.productId);
                      const statusTone = g.totalPairs <= 0 ? "danger" : g.totalPairs <= g.threshold ? "warning" : "success";
                      const statusLabel = g.totalPairs <= 0 ? "Out of Stock" : g.totalPairs <= g.threshold ? "Low Stock" : "In Stock";
                      return (
                        <>
                          <tr key={g.productId} className="cursor-pointer hover:bg-ink-50/70" onClick={() => toggleExpand(g.productId)}>
                            <td className="w-6">{isOpen ? <ChevronDown className="h-4 w-4 text-ink-500" /> : <ChevronRight className="h-4 w-4 text-ink-400" />}</td>
                            <td className="font-semibold text-ink-900">{g.articleNumber}</td>
                            <td className="font-medium text-ink-800">{g.name}</td>
                            <td className="text-[12px]">{g.category || "-"}</td>
                            <td className="text-[12px]">{g.colours.join(", ")}</td>
                            <td className="text-[12px]">{g.sizeRange}</td>
                            <td className={`text-right font-bold ${g.totalPairs < 0 ? "text-red-700" : ""}`}>{g.totalPairs.toLocaleString("en-IN")}</td>
                            <td className="text-right">{inr(g.purchaseRate, 0)}</td>
                            <td className="text-right">{inr(g.salesRate, 0)}</td>
                            <td><Badge tone={statusTone}>{statusLabel}</Badge></td>
                            <td className="text-[11px] text-ink-400">{g.lastUpdated ? formatDate(g.lastUpdated.slice(0, 10)) : "-"}</td>
                          </tr>
                          {isOpen ? (
                            <tr key={`${g.productId}-details`}>
                              <td colSpan={11} className="bg-ink-50/60 px-6 py-3">
                                <div className="space-y-2">
                                  {g.byColour.map((c) => (
                                    <div key={c.colour} className="rounded border border-ink-200 bg-white p-2.5">
                                      <div className="mb-1.5 flex items-center justify-between text-[12px] font-semibold text-ink-800">
                                        <span>Colour: {c.colour}</span>
                                        <span className="text-gold-700">{c.colour} Total: {c.total} pairs</span>
                                      </div>
                                      <div className="flex flex-wrap gap-2">
                                        {c.variants.map((v) => (
                                          <div key={v.id} className="flex items-center gap-2 rounded border border-ink-200 px-2.5 py-1 text-[11.5px]">
                                            <span>Size <strong>{v.size || "-"}</strong>: <strong className={num(v.stock_quantity) < 0 ? "text-red-700" : ""}>{num(v.stock_quantity)}</strong></span>
                                            {isAdmin ? (
                                              <button
                                                type="button"
                                                className="text-gold-700 hover:underline"
                                                onClick={(e) => { e.stopPropagation(); openAdjust(v); }}
                                              >
                                                <SlidersHorizontal className="h-3 w-3" />
                                              </button>
                                            ) : null}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      {tab === "movements" ? (
        <section className="card">
          {movements.length === 0 ? (
            <EmptyState icon={<History className="h-5 w-5" />} title="No stock movements recorded" description="Opening stock, purchases, sales, and adjustments appear here." />
          ) : (
            <div id="inventory-stock-table" className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date &amp; Time</th>
                    <th>Article / Product</th>
                    <th>Colour / Size</th>
                    <th>Type</th>
                    <th className="text-right">Prev</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Updated</th>
                    <th>Reference</th>
                    <th>By</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((m) => {
                    const q = num(m.quantity);
                    return (
                      <tr key={m.id}>
                        <td className="whitespace-nowrap text-[11.5px]">{m.created_at.slice(0, 16).replace("T", " ")}</td>
                        <td><span className="font-semibold">{m.article_number}</span> · {m.name}</td>
                        <td>{m.colour || "-"} / {m.size || "-"}</td>
                        <td><Badge tone={q > 0 ? "success" : q < 0 ? "warning" : "neutral"}>{m.movement_type.replace("_", " ")}</Badge></td>
                        <td className="text-right">{m.previous_stock ?? "-"}</td>
                        <td className={`text-right font-semibold ${q > 0 ? "text-emerald-700" : q < 0 ? "text-red-700" : ""}`}>
                          {q > 0 ? `+${q}` : q}
                        </td>
                        <td className="text-right font-semibold">{m.balance_after ?? "-"}</td>
                        <td className="text-[11.5px]">{m.reference_number || m.notes || m.reference_type || "-"}</td>
                        <td className="text-[11.5px] text-ink-500">{m.created_by_name || "-"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Adjust Stock · ${selected?.article_number ?? ""} (${selected?.colour ?? ""} / Size ${selected?.size ?? ""})`}
        subtitle="Every manual stock adjustment records an auditable stock movement."
        size="md"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={saveAdjustment} disabled={busy}>{busy ? <Spinner /> : null} Apply Adjustment</button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4">
          <div>
            <label className="label">Movement Type</label>
            <select className="select" value={form.movementType} onChange={(e) => setForm({ ...form, movementType: e.target.value })}>
              <option value="adjustment">Manual Adjustment</option>
              <option value="purchase">Purchase</option>
              <option value="return">Return</option>
            </select>
          </div>
          <div>
            <label className="label">Quantity (+ to add, - to remove) *</label>
            <input type="number" className="input" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          </div>
          <div>
            <label className="label">Reason / Notes</label>
            <input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>
      </Modal>

      <Modal
        open={prodModalOpen}
        onClose={() => setProdModalOpen(false)}
        title="Add Product Catalogue"
        subtitle="Create a new footwear product & size series directly from Inventory (no supplier transaction)."
        size="lg"
        footer={
          <>
            <button type="button" className="btn-outline btn-sm" onClick={() => setProdModalOpen(false)}>Cancel</button>
            <button type="button" className="btn-primary btn-sm" onClick={() => void saveNewProduct()} disabled={busy || !isNewProdValid}>
              {busy ? <Spinner /> : null} Create Product
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
          <div>
            <label className="label">Article Number *</label>
            <input
              className="input uppercase"
              placeholder="e.g. 0000 or 1001"
              value={newProd.articleNumber}
              onChange={(e) => {
                const art = e.target.value.toUpperCase();
                const existing = variants.find((v) => v.article_number.trim().toLowerCase() === art.trim().toLowerCase());
                setNewProd((p) => ({
                  ...p,
                  articleNumber: art,
                  name: existing ? existing.name : p.name,
                }));
              }}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Product Name *</label>
            <input
              className="input"
              placeholder="e.g. Walkaro Slipper"
              value={newProd.name}
              onChange={(e) => setNewProd({ ...newProd, name: e.target.value })}
            />
          </div>
          <div>
            <label className="label">Colour *</label>
            <input className="input" placeholder="e.g. Black" value={newProd.colour} onChange={(e) => setNewProd({ ...newProd, colour: e.target.value })} />
          </div>
          <div>
            <label className="label">Size Series (e.g. 7*10) *</label>
            <input className="input" placeholder="e.g. 7*10" value={newProd.sizeRange} onChange={(e) => setNewProd({ ...newProd, sizeRange: e.target.value })} />
          </div>
          <div>
            <label className="label">HSN Code *</label>
            <input className="input" placeholder="e.g. 6402" value={newProd.hsnCode} onChange={(e) => setNewProd({ ...newProd, hsnCode: e.target.value })} />
          </div>
          <div>
            <label className="label">Purchase Rate (₹) *</label>
            <input type="number" min="0" step="0.01" className="input" placeholder="0.00" value={newProd.purchaseRate} onChange={(e) => setNewProd({ ...newProd, purchaseRate: e.target.value })} />
          </div>
          <div>
            <label className="label">Selling Price (₹) *</label>
            <input type="number" min="0" step="0.01" className="input" placeholder="0.00" value={newProd.wholesaleRate} onChange={(e) => setNewProd({ ...newProd, wholesaleRate: e.target.value })} />
          </div>
          <div>
            <label className="label">Opening Stock / Size (Opt)</label>
            <input type="number" min="0" className="input" placeholder="0" value={newProd.openingStock} onChange={(e) => setNewProd({ ...newProd, openingStock: e.target.value })} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
