"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Boxes,
  Layers,
  Pencil,
  Plus,
  Power,
  Search,
  Tag,
  Trash2,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { FOOTWEAR_CATEGORIES } from "@/lib/constants";
import { inr, num, plainINR } from "@/lib/money";
import { parseFootwearSizeRange } from "@/lib/size-range";

export type VariantRow = {
  id: string;
  size: string;
  colour: string;
  sku: string | null;
  mrp: string | number | null;
  wholesale_rate: string | number | null;
  gst_rate: string | number | null;
  stock_quantity: string | number;
  opening_stock: string | number;
  low_stock_level: string | number | null;
  active: boolean;
};

export type ProductRow = {
  id: string;
  name: string;
  article_number: string;
  brand: string | null;
  category: string | null;
  size_range: string | null;
  colour: string | null;
  hsn_code: string;
  mrp: string | number;
  purchase_rate?: string | number;
  wholesale_rate: string | number;
  gst_rate: string | number;
  unit: string;
  low_stock_level: string | number | null;
  notes: string | null;
  active: boolean;
  total_stock: string | number;
  variants: VariantRow[];
};

export type HsnRow = {
  id: string;
  hsn_code: string;
  chapter: string | null;
  description: string | null;
  gst_rate: string | number;
  effective_from: string;
  effective_to: string | null;
  value_from: string | number | null;
  value_to: string | number | null;
  notes: string | null;
  active: boolean;
};

type VariantForm = {
  id: string | null;
  size: string;
  colour: string;
  sku: string;
  mrp: string;
  rate: string;
  gst: string;
  openingStock: string;
  lowStock: string;
  active: boolean;
};

type ProductForm = {
  id: string | null;
  name: string;
  articleNumber: string;
  brand: string;
  category: string;
  sizeRange: string;
  colour: string;
  hsnCode: string;
  mrp: string;
  purchaseRate: string;
  wholesaleRate: string;
  gstRate: string;
  unit: string;
  lowStockLevel: string;
  notes: string;
  active: boolean;
  variants: VariantForm[];
};

type HsnForm = {
  id: string | null;
  hsnCode: string;
  chapter: string;
  description: string;
  gstRate: string;
  effectiveFrom: string;
  effectiveTo: string;
  valueFrom: string;
  valueTo: string;
  notes: string;
  active: boolean;
};

function emptyVariant(): VariantForm {
  return { id: null, size: "", colour: "", sku: "", mrp: "", rate: "", gst: "", openingStock: "0", lowStock: "", active: true };
}

function productToForm(product: ProductRow | null, defaultGst: string): ProductForm {
  if (!product) {
    return {
      id: null,
      name: "",
      articleNumber: "",
      brand: "",
      category: FOOTWEAR_CATEGORIES[0],
      sizeRange: "",
      colour: "",
      hsnCode: "6402",
      mrp: "",
      purchaseRate: "",
      wholesaleRate: "",
      gstRate: defaultGst,
      unit: "pairs",
      lowStockLevel: "",
      notes: "",
      active: true,
      variants: [emptyVariant()],
    };
  }
  return {
    id: product.id,
    name: product.name,
    articleNumber: product.article_number,
    brand: product.brand ?? "",
    category: product.category ?? "",
    sizeRange: product.size_range ?? "",
    colour: product.colour ?? "",
    hsnCode: product.hsn_code,
    mrp: String(product.mrp ?? ""),
    purchaseRate: String(product.purchase_rate ?? ""),
    wholesaleRate: String(product.wholesale_rate ?? ""),
    gstRate: String(product.gst_rate ?? ""),
    unit: product.unit || "pairs",
    lowStockLevel: product.low_stock_level === null ? "" : String(product.low_stock_level),
    notes: product.notes ?? "",
    active: product.active,
    variants: product.variants.length
      ? product.variants.map((variant) => ({
          id: variant.id,
          size: variant.size,
          colour: variant.colour,
          sku: variant.sku ?? "",
          mrp: variant.mrp === null ? "" : String(variant.mrp),
          rate: variant.wholesale_rate === null ? "" : String(variant.wholesale_rate),
          gst: variant.gst_rate === null ? "" : String(variant.gst_rate),
          openingStock: String(variant.opening_stock ?? 0),
          lowStock: variant.low_stock_level === null ? "" : String(variant.low_stock_level),
          active: variant.active,
        }))
      : [emptyVariant()],
  };
}

function emptyHsn(): HsnForm {
  return {
    id: null,
    hsnCode: "",
    chapter: "",
    description: "",
    gstRate: "5",
    effectiveFrom: new Date().toISOString().slice(0, 10),
    effectiveTo: "",
    valueFrom: "",
    valueTo: "",
    notes: "",
    active: true,
  };
}

export function ProductsManager({
  products,
  hsnRates,
  units,
}: {
  products: ProductRow[];
  hsnRates: HsnRow[];
  units: { box?: string; carton?: string };
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"products" | "hsn">("products");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [category, setCategory] = useState("all");

  const [productOpen, setProductOpen] = useState(false);
  const [productForm, setProductForm] = useState<ProductForm>(() => productToForm(null, "5"));
  const [busy, setBusy] = useState<string | null>(null);

  const [hsnOpen, setHsnOpen] = useState(false);
  const [hsnForm, setHsnForm] = useState<HsnForm>(emptyHsn);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort() as string[],
    [products],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((product) => {
      if (status === "active" && !product.active) return false;
      if (status === "inactive" && product.active) return false;
      if (category !== "all" && product.category !== category) return false;
      if (!q) return true;
      return (
        product.name.toLowerCase().includes(q) ||
        product.article_number.toLowerCase().includes(q) ||
        (product.brand ?? "").toLowerCase().includes(q) ||
        product.hsn_code.includes(q) ||
        product.variants.some(
          (v) =>
            (v.sku ?? "").toLowerCase().includes(q) ||
            v.size.toLowerCase().includes(q) ||
            v.colour.toLowerCase().includes(q),
        )
      );
    });
  }, [products, query, status, category]);

  const totals = useMemo(() => {
    const stock = products.reduce((sum, product) => sum + num(product.total_stock), 0);
    const low = products.filter((product) =>
      product.variants.some(
        (variant) => num(variant.stock_quantity) <= num(product.low_stock_level ?? 6),
      ),
    ).length;
    return { stock, low };
  }, [products]);

  function openNew() {
    setProductForm(productToForm(null, "5"));
    setProductOpen(true);
  }

  function applySizeRange(rawRange: string, colourOverride?: string) {
    const { sizes, error } = parseFootwearSizeRange(rawRange);
    if (error) {
      toast(error, "error");
      return;
    }
    if (!sizes.length) return;
    const col = (colourOverride ?? productForm.colour).trim();
    const art = productForm.articleNumber.trim();
    setProductForm((prev) => {
      const existing = prev.variants.filter((v) => v.size.trim() || v.id);
      const existingKeys = new Set(existing.map((v) => `${v.size.toLowerCase()}|${v.colour.toLowerCase()}`));
      const added: VariantForm[] = [];
      for (const s of sizes) {
        const key = `${s.toLowerCase()}|${col.toLowerCase()}`;
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          added.push({
            id: null,
            size: s,
            colour: col,
            sku: art ? `${art}-${col ? `${col.slice(0, 3).toUpperCase()}-` : ""}${s}` : "",
            mrp: "",
            rate: "",
            gst: "",
            openingStock: "0",
            lowStock: "",
            active: true,
          });
        }
      }
      return { ...prev, variants: [...existing, ...added] };
    });
  }

  function openEdit(product: ProductRow) {
    setProductForm(productToForm(product, String(product.gst_rate)));
    setProductOpen(true);
  }

  function updateVariant(index: number, patch: Partial<VariantForm>) {
    setProductForm((prev) => ({
      ...prev,
      variants: prev.variants.map((variant, i) => (i === index ? { ...variant, ...patch } : variant)),
    }));
  }

  async function saveProduct() {
    if (!productForm.name.trim() || !productForm.articleNumber.trim()) {
      toast("Product name and article number are required.", "error");
      return;
    }
    if (!productForm.hsnCode.trim()) {
      toast("Enter the HSN code for this product.", "error");
      return;
    }
    if (!productForm.variants.length) {
      toast("Add at least one size/colour variant.", "error");
      return;
    }
    setBusy("product");
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: productForm.id,
          name: productForm.name,
          articleNumber: productForm.articleNumber,
          brand: productForm.brand,
          category: productForm.category,
          sizeRange: productForm.sizeRange,
          colour: productForm.colour,
          hsnCode: productForm.hsnCode,
          mrp: Number(productForm.mrp) || 0,
          purchaseRate: Number(productForm.purchaseRate) || 0,
          wholesaleRate: Number(productForm.wholesaleRate) || 0,
          gstRate: Number(productForm.gstRate) || 0,
          unit: productForm.unit || "pairs",
          lowStockLevel: productForm.lowStockLevel === "" ? null : Number(productForm.lowStockLevel),
          notes: productForm.notes,
          active: productForm.active,
          variants: productForm.variants.map((variant) => ({
            id: variant.id,
            size: variant.size,
            colour: variant.colour,
            sku: variant.sku,
            mrp: variant.mrp === "" ? null : Number(variant.mrp),
            wholesaleRate: variant.rate === "" ? null : Number(variant.rate),
            gstRate: variant.gst === "" ? null : Number(variant.gst),
            openingStock: Number(variant.openingStock) || 0,
            lowStockLevel: variant.lowStock === "" ? null : Number(variant.lowStock),
            active: variant.active,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save the product.");
      toast(productForm.id ? "Product updated." : "Product created with opening stock.");
      setProductOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the product.", "error");
    } finally {
      setBusy(null);
    }
  }

  async function toggleProduct(product: ProductRow) {
    setBusy(product.id);
    try {
      const res = await fetch(`/api/products/${product.id}/active`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !product.active }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not update the product.");
      toast(product.active ? "Product deactivated." : "Product activated.");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update the product.", "error");
    } finally {
      setBusy(null);
    }
  }

  function openHsn(row?: HsnRow) {
    setHsnForm(
      row
        ? {
            id: row.id,
            hsnCode: row.hsn_code,
            chapter: row.chapter ?? "",
            description: row.description ?? "",
            gstRate: String(row.gst_rate),
            effectiveFrom: row.effective_from?.slice(0, 10) ?? "",
            effectiveTo: row.effective_to?.slice(0, 10) ?? "",
            valueFrom: row.value_from === null ? "" : String(row.value_from),
            valueTo: row.value_to === null ? "" : String(row.value_to),
            notes: row.notes ?? "",
            active: row.active,
          }
        : emptyHsn(),
    );
    setHsnOpen(true);
  }

  async function saveHsn() {
    if (!hsnForm.hsnCode.trim()) {
      toast("Enter an HSN code.", "error");
      return;
    }
    setBusy("hsn");
    try {
      const res = await fetch("/api/hsn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: hsnForm.id,
          hsnCode: hsnForm.hsnCode,
          chapter: hsnForm.chapter,
          description: hsnForm.description,
          gstRate: Number(hsnForm.gstRate) || 0,
          effectiveFrom: hsnForm.effectiveFrom,
          effectiveTo: hsnForm.effectiveTo || null,
          valueFrom: hsnForm.valueFrom === "" ? null : Number(hsnForm.valueFrom),
          valueTo: hsnForm.valueTo === "" ? null : Number(hsnForm.valueTo),
          notes: hsnForm.notes,
          active: hsnForm.active,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Could not save the HSN rate.");
      toast(hsnForm.id ? "HSN rate updated." : "HSN rate added.");
      setHsnOpen(false);
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the HSN rate.", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page-wrap">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Products</h1>
          <p className="page-subtitle">Footwear articles, size/colour variants, wholesale rates and HSN GST master.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-outline btn-sm" onClick={() => openHsn()}>
            <Plus className="h-3.5 w-3.5" /> Add HSN rate
          </button>
          <button type="button" className="btn-primary btn-sm" onClick={openNew}>
            <Plus className="h-3.5 w-3.5" /> New Product
          </button>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="stat-card"><div className="stat-label">Articles</div><div className="stat-value">{products.length}</div><div className="mt-1 text-[11px] text-ink-400">{products.filter((p) => p.active).length} active</div></div>
        <div className="stat-card"><div className="stat-label">Sellable Variants</div><div className="stat-value">{products.reduce((sum, p) => sum + p.variants.length, 0)}</div><div className="mt-1 text-[11px] text-ink-400">Size / colour combinations</div></div>
        <div className="stat-card"><div className="stat-label">Total Stock</div><div className="stat-value">{totals.stock.toLocaleString("en-IN")}</div><div className="mt-1 text-[11px] text-ink-400">Across all variants</div></div>
        <div className="stat-card"><div className="stat-label">Low Stock Articles</div><div className="stat-value text-amber-700">{totals.low}</div><div className="mt-1 text-[11px] text-ink-400">At or below low-stock level</div></div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-1 rounded-lg border border-ink-200 bg-white p-1">
        <button type="button" className={`btn-sm rounded-md ${tab === "products" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("products")}>
          <Layers className="h-3.5 w-3.5" /> Products &amp; Variants
        </button>
        <button type="button" className={`btn-sm rounded-md ${tab === "hsn" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("hsn")}>
          <Tag className="h-3.5 w-3.5" /> HSN &amp; GST Rates
        </button>
      </div>

      {tab === "products" ? (
        <>
          <div className="card mb-3 p-3">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
              <div className="relative md:col-span-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                <input className="input pl-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, article, brand, SKU, size or colour" />
              </div>
              <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="all">All categories</option>
                {categories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="active">Active products</option>
                <option value="inactive">Inactive products</option>
                <option value="all">All products</option>
              </select>
            </div>
          </div>

          <section className="card">
            {filtered.length === 0 ? (
              <EmptyState icon={<Boxes className="h-5 w-5" />} title="No products found" description="Adjust the search or add a new footwear article with its size variants." action={<button className="btn-primary btn-sm" onClick={openNew}><Plus className="h-3.5 w-3.5" /> New Product</button>} />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Article</th>
                      <th>Product</th>
                      <th>Category</th>
                      <th>HSN</th>
                      <th className="text-right">MRP</th>
                      <th className="text-right">Wholesale</th>
                      <th className="text-center">GST</th>
                      <th className="text-center">Variants</th>
                      <th className="text-right">Stock</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((product) => {
                      const low = product.variants.some(
                        (variant) => num(variant.stock_quantity) <= num(product.low_stock_level ?? 6),
                      );
                      return (
                        <tr key={product.id}>
                          <td className="font-semibold text-ink-900">{product.article_number}</td>
                          <td className="max-w-[230px]">
                            <div className="truncate font-medium text-ink-800">{product.name}</div>
                            <div className="text-[10.5px] text-ink-400">{[product.brand, product.size_range, product.colour].filter(Boolean).join(" · ") || "No brand details"}</div>
                          </td>
                          <td className="text-[12px]">{product.category || "-"}</td>
                          <td>{product.hsn_code}</td>
                          <td className="text-right">{inr(product.mrp, 0)}</td>
                          <td className="text-right font-semibold">{inr(product.wholesale_rate, 0)}</td>
                          <td className="text-center">{num(product.gst_rate)}%</td>
                          <td className="text-center">{product.variants.length}</td>
                          <td className={`text-right font-semibold ${low ? "text-amber-700" : "text-emerald-700"}`}>
                            {num(product.total_stock).toLocaleString("en-IN")}
                          </td>
                          <td><Badge tone={product.active ? "success" : "neutral"}>{product.active ? "Active" : "Inactive"}</Badge></td>
                          <td>
                            <div className="flex justify-end gap-1">
                              <button className="btn-ghost btn-xs" onClick={() => openEdit(product)} title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                              <button className="btn-ghost btn-xs" onClick={() => toggleProduct(product)} disabled={busy === product.id} title={product.active ? "Deactivate" : "Activate"}>
                                {busy === product.id ? <Spinner /> : <Power className={`h-3.5 w-3.5 ${product.active ? "text-red-500" : "text-emerald-600"}`} />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">HSN &amp; GST rate master</h2>
              <p className="mt-0.5 text-[11.5px] text-ink-400">Illustrative reference rates. Verify the current notified rate before invoicing.</p>
            </div>
            <button className="btn-primary btn-xs" onClick={() => openHsn()}><Plus className="h-3 w-3" /> Add rate</button>
          </div>
          {hsnRates.length === 0 ? (
            <EmptyState icon={<Tag className="h-5 w-5" />} title="No HSN rates" description="Add footwear HSN classifications with GST rates." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>HSN</th>
                    <th>Description</th>
                    <th className="text-center">GST</th>
                    <th>Effective</th>
                    <th className="text-right">Value band</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {hsnRates.map((row) => (
                    <tr key={row.id}>
                      <td className="font-semibold text-ink-900">{row.hsn_code}</td>
                      <td className="max-w-[380px]">
                        <div className="text-[12.5px] text-ink-700">{row.description || "-"}</div>
                        <div className="text-[10.5px] text-ink-400">Chapter {row.chapter || row.hsn_code.slice(0, 2)}</div>
                      </td>
                      <td className="text-center font-semibold">{num(row.gst_rate)}%</td>
                      <td className="whitespace-nowrap text-[11.5px]">{row.effective_from?.slice(0, 10)}{row.effective_to ? ` → ${row.effective_to.slice(0, 10)}` : ""}</td>
                      <td className="text-right text-[11.5px]">
                        {row.value_from === null && row.value_to === null
                          ? "All values"
                          : `${row.value_from === null ? "0" : plainINR(row.value_from, 0)} – ${row.value_to === null ? "above" : plainINR(row.value_to, 0)}`}
                      </td>
                      <td><Badge tone={row.active ? "success" : "neutral"}>{row.active ? "Active" : "Inactive"}</Badge></td>
                      <td className="text-right"><button className="btn-ghost btn-xs" onClick={() => openHsn(row)}><Pencil className="h-3.5 w-3.5" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="border-t border-ink-100 px-4 py-2.5 text-[10.5px] leading-relaxed text-ink-400">
            Reference classifications are not legal determinations. Footwear GST rates can depend on material, price and notification changes.
          </div>
        </section>
      )}

      <Modal
        open={productOpen}
        onClose={() => setProductOpen(false)}
        title={productForm.id ? "Edit product" : "New product"}
        subtitle="Each size/colour combination is a sellable variant with its own stock."
        size="xl"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setProductOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={saveProduct} disabled={busy === "product"}>
              {busy === "product" ? <Spinner /> : null} Save product
            </button>
          </>
        }
      >
        <div className="space-y-4 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2"><label className="label">Product name *</label><input className="input" value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} /></div>
            <div><label className="label">Article number *</label><input className="input uppercase" value={productForm.articleNumber} onChange={(e) => setProductForm({ ...productForm, articleNumber: e.target.value.toUpperCase() })} /></div>
            <div><label className="label">Brand</label><input className="input" value={productForm.brand} onChange={(e) => setProductForm({ ...productForm, brand: e.target.value })} /></div>
            <div><label className="label">Category</label><select className="select" value={productForm.category} onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}><option value="">Select</option>{FOOTWEAR_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</select></div>
            <div>
              <label className="label">Size (e.g. 8*10, 6*10, 8)</label>
              <div className="flex gap-1.5">
                <input
                  className="input"
                  value={productForm.sizeRange}
                  onChange={(e) => setProductForm({ ...productForm, sizeRange: e.target.value })}
                  onBlur={(e) => {
                    if (e.target.value.trim()) applySizeRange(e.target.value);
                  }}
                  placeholder="8*10"
                />
                <button
                  type="button"
                  className="btn-outline btn-xs shrink-0"
                  onClick={() => applySizeRange(productForm.sizeRange)}
                >
                  Generate
                </button>
              </div>
            </div>
            <div><label className="label">Colour</label><input className="input" value={productForm.colour} onChange={(e) => setProductForm({ ...productForm, colour: e.target.value })} /></div>
            <div><label className="label">HSN code *</label><input className="input" value={productForm.hsnCode} onChange={(e) => setProductForm({ ...productForm, hsnCode: e.target.value })} /></div>
            <div><label className="label">Default MRP</label><input type="number" min="0" step="0.01" className="input" value={productForm.mrp} onChange={(e) => setProductForm({ ...productForm, mrp: e.target.value })} /></div>
            <div><label className="label">Purchase rate</label><input type="number" min="0" step="0.01" className="input" value={productForm.purchaseRate} onChange={(e) => setProductForm({ ...productForm, purchaseRate: e.target.value })} /></div>
            <div><label className="label">Sales rate</label><input type="number" min="0" step="0.01" className="input" value={productForm.wholesaleRate} onChange={(e) => setProductForm({ ...productForm, wholesaleRate: e.target.value })} /></div>
            <div><label className="label">GST rate %</label><input type="number" min="0" max="50" step="0.01" className="input" value={productForm.gstRate} onChange={(e) => setProductForm({ ...productForm, gstRate: e.target.value })} /></div>
            <div><label className="label">Unit</label><select className="select" value={productForm.unit} onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}><option value="pairs">pairs</option><option value={units.box || "box"}>{units.box || "box"}</option><option value={units.carton || "carton"}>{units.carton || "carton"}</option></select></div>
            <div><label className="label">Low-stock level</label><input type="number" min="0" className="input" value={productForm.lowStockLevel} onChange={(e) => setProductForm({ ...productForm, lowStockLevel: e.target.value })} placeholder="Use global default" /></div>
            <div className="sm:col-span-2"><label className="label">Notes</label><input className="input" value={productForm.notes} onChange={(e) => setProductForm({ ...productForm, notes: e.target.value })} /></div>
            <label className="flex items-center gap-2 pt-5 text-[13px] font-medium text-ink-700"><input type="checkbox" checked={productForm.active} onChange={(e) => setProductForm({ ...productForm, active: e.target.checked })} /> Active</label>
          </div>

          <div className="rounded-lg border border-ink-200">
            <div className="flex items-center justify-between border-b border-ink-100 px-3 py-2">
              <div>
                <div className="text-[13px] font-semibold text-ink-800">Size / colour variants</div>
                <div className="text-[10.5px] text-ink-400">Opening stock is applied when a new variant is created. Use Inventory for later adjustments.</div>
              </div>
              <button type="button" className="btn-outline btn-xs" onClick={() => setProductForm((prev) => ({ ...prev, variants: [...prev.variants, emptyVariant()] }))}>
                <Plus className="h-3 w-3" /> Add variant
              </button>
            </div>
            <div className="table-wrap">
              <table className="w-full min-w-[900px] border-collapse text-left text-[12px]">
                <thead>
                  <tr className="bg-ink-50 text-[10px] uppercase tracking-wide text-ink-500">
                    <th className="px-2 py-2">Size</th><th className="px-2 py-2">Colour</th><th className="px-2 py-2">SKU</th>
                    <th className="px-2 py-2">MRP</th><th className="px-2 py-2">Rate</th><th className="px-2 py-2">GST %</th>
                    <th className="px-2 py-2">Opening</th><th className="px-2 py-2">Low stock</th><th className="px-2 py-2">Active</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {productForm.variants.map((variant, index) => (
                    <tr key={index} className="border-b border-ink-100">
                      <td className="px-1 py-1"><input className="input h-8 w-[70px] px-1.5 text-[11px]" value={variant.size} onChange={(e) => updateVariant(index, { size: e.target.value })} /></td>
                      <td className="px-1 py-1"><input className="input h-8 w-[90px] px-1.5 text-[11px]" value={variant.colour} onChange={(e) => updateVariant(index, { colour: e.target.value })} /></td>
                      <td className="px-1 py-1"><input className="input h-8 w-[110px] px-1.5 text-[11px]" value={variant.sku} onChange={(e) => updateVariant(index, { sku: e.target.value })} /></td>
                      <td className="px-1 py-1"><input type="number" min="0" step="0.01" className="input h-8 w-[80px] px-1.5 text-[11px]" value={variant.mrp} onChange={(e) => updateVariant(index, { mrp: e.target.value })} placeholder={productForm.mrp} /></td>
                      <td className="px-1 py-1"><input type="number" min="0" step="0.01" className="input h-8 w-[80px] px-1.5 text-[11px]" value={variant.rate} onChange={(e) => updateVariant(index, { rate: e.target.value })} placeholder={productForm.wholesaleRate} /></td>
                      <td className="px-1 py-1"><input type="number" min="0" max="50" step="0.01" className="input h-8 w-[64px] px-1.5 text-[11px]" value={variant.gst} onChange={(e) => updateVariant(index, { gst: e.target.value })} placeholder={productForm.gstRate} /></td>
                      <td className="px-1 py-1"><input type="number" min="0" step="1" className="input h-8 w-[72px] px-1.5 text-[11px] disabled:bg-ink-50" value={variant.openingStock} disabled={Boolean(variant.id)} onChange={(e) => updateVariant(index, { openingStock: e.target.value })} /></td>
                      <td className="px-1 py-1"><input type="number" min="0" step="1" className="input h-8 w-[72px] px-1.5 text-[11px]" value={variant.lowStock} onChange={(e) => updateVariant(index, { lowStock: e.target.value })} /></td>
                      <td className="px-1 py-1 text-center"><input type="checkbox" checked={variant.active} onChange={(e) => updateVariant(index, { active: e.target.checked })} /></td>
                      <td className="px-1 py-1 text-center">
                        <button type="button" className="rounded p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600" onClick={() => setProductForm((prev) => ({ ...prev, variants: prev.variants.filter((_, i) => i !== index) }))} disabled={productForm.variants.length === 1}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={hsnOpen}
        onClose={() => setHsnOpen(false)}
        title={hsnForm.id ? "Edit HSN rate" : "New HSN rate"}
        subtitle="Maintain an illustrative HSN/GST rate reference for your billing team."
        size="lg"
        footer={
          <>
            <button className="btn-outline btn-sm" onClick={() => setHsnOpen(false)}>Cancel</button>
            <button className="btn-primary btn-sm" onClick={saveHsn} disabled={busy === "hsn"}>{busy === "hsn" ? <Spinner /> : null} Save HSN rate</button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div><label className="label">HSN code *</label><input className="input" value={hsnForm.hsnCode} onChange={(e) => setHsnForm({ ...hsnForm, hsnCode: e.target.value })} /></div>
          <div><label className="label">Chapter</label><input className="input" value={hsnForm.chapter} onChange={(e) => setHsnForm({ ...hsnForm, chapter: e.target.value })} /></div>
          <div><label className="label">GST rate % *</label><input type="number" min="0" max="50" step="0.01" className="input" value={hsnForm.gstRate} onChange={(e) => setHsnForm({ ...hsnForm, gstRate: e.target.value })} /></div>
          <div className="sm:col-span-2 lg:col-span-3"><label className="label">Description</label><input className="input" value={hsnForm.description} onChange={(e) => setHsnForm({ ...hsnForm, description: e.target.value })} /></div>
          <div><label className="label">Effective from</label><input type="date" className="input" value={hsnForm.effectiveFrom} onChange={(e) => setHsnForm({ ...hsnForm, effectiveFrom: e.target.value })} /></div>
          <div><label className="label">Effective to</label><input type="date" className="input" value={hsnForm.effectiveTo} onChange={(e) => setHsnForm({ ...hsnForm, effectiveTo: e.target.value })} /></div>
          <div><label className="label">Value from</label><input type="number" min="0" step="0.01" className="input" value={hsnForm.valueFrom} onChange={(e) => setHsnForm({ ...hsnForm, valueFrom: e.target.value })} /></div>
          <div><label className="label">Value to</label><input type="number" min="0" step="0.01" className="input" value={hsnForm.valueTo} onChange={(e) => setHsnForm({ ...hsnForm, valueTo: e.target.value })} /></div>
          <label className="flex items-center gap-2 pt-5 text-[13px] font-medium text-ink-700"><input type="checkbox" checked={hsnForm.active} onChange={(e) => setHsnForm({ ...hsnForm, active: e.target.checked })} /> Active</label>
          <div className="sm:col-span-2 lg:col-span-3"><label className="label">Notes</label><textarea className="textarea" rows={2} value={hsnForm.notes} onChange={(e) => setHsnForm({ ...hsnForm, notes: e.target.value })} placeholder="Illustrative rate. Verify the current notified rate before use." /></div>
        </div>
      </Modal>
    </div>
  );
}
