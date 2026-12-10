"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownUp, Boxes, History, PackageSearch, Search, SlidersHorizontal } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Badge, EmptyState, Spinner } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { inr, num } from "@/lib/money";

export type InventoryVariant = {
  id: string;
  product_id: string;
  name: string;
  article_number: string;
  size: string;
  colour: string;
  sku: string | null;
  unit: string;
  wholesale_rate: string | number;
  stock_quantity: string | number;
  low_stock_level: string | number | null;
  active: boolean;
};

export type MovementRow = {
  id: string;
  movement_type: string;
  quantity: string | number;
  balance_after: string | number | null;
  notes: string | null;
  reference_type: string | null;
  created_at: string;
  created_by_name: string | null;
  article_number: string;
  name: string;
  size: string;
  colour: string;
};

export function InventoryManager({
  variants,
  movements,
  isAdmin,
  defaultThreshold,
}: {
  variants: InventoryVariant[];
  movements: MovementRow[];
  isAdmin: boolean;
  defaultThreshold: number;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"stock" | "movements">("stock");
  const [query, setQuery] = useState("");
  const [stockFilter, setStockFilter] = useState("all");
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<InventoryVariant | null>(null);
  const [form, setForm] = useState({ quantity: "", movementType: "adjustment", notes: "" });
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return variants.filter((variant) => {
      const stock = num(variant.stock_quantity);
      const threshold = num(variant.low_stock_level ?? defaultThreshold);
      if (stockFilter === "low" && stock > threshold) return false;
      if (stockFilter === "out" && stock !== 0) return false;
      if (stockFilter === "negative" && stock >= 0) return false;
      if (!q) return true;
      return (
        variant.name.toLowerCase().includes(q) ||
        variant.article_number.toLowerCase().includes(q) ||
        (variant.sku ?? "").toLowerCase().includes(q) ||
        variant.size.toLowerCase().includes(q) ||
        variant.colour.toLowerCase().includes(q)
      );
    });
  }, [variants, query, stockFilter, defaultThreshold]);

  const stats = useMemo(() => {
    const stock = variants.reduce((sum, variant) => sum + num(variant.stock_quantity), 0);
    const value = variants.reduce((sum, variant) => sum + num(variant.stock_quantity) * num(variant.wholesale_rate), 0);
    const low = variants.filter((variant) => num(variant.stock_quantity) <= num(variant.low_stock_level ?? defaultThreshold)).length;
    const out = variants.filter((variant) => num(variant.stock_quantity) <= 0).length;
    return { stock, value, low, out };
  }, [variants, defaultThreshold]);

  function openAdjust(variant: InventoryVariant) {
    setSelected(variant);
    setForm({ quantity: "", movementType: "adjustment", notes: "" });
    setOpen(true);
  }

  async function saveAdjustment() {
    if (!selected) return;
    const qty = Number(form.quantity);
    if (!qty) {
      toast("Enter a non-zero quantity. Use a negative value to reduce stock.", "error");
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
          <p className="page-subtitle">Variant-wise stock, valuation, low-stock alerts and the complete movement ledger.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-ink-200 bg-white p-1">
          <button className={`btn-sm rounded-md ${tab === "stock" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("stock")}><Boxes className="h-3.5 w-3.5" /> Stock</button>
          <button className={`btn-sm rounded-md ${tab === "movements" ? "btn-dark" : "btn-ghost"}`} onClick={() => setTab("movements")}><History className="h-3.5 w-3.5" /> Movements</button>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="stat-card"><div className="stat-label">Total Stock</div><div className="stat-value">{stats.stock.toLocaleString("en-IN")}</div><div className="mt-1 text-[11px] text-ink-400">Pairs across active variants</div></div>
        <div className="stat-card"><div className="stat-label">Stock Value</div><div className="stat-value">{inr(stats.value, 0)}</div><div className="mt-1 text-[11px] text-ink-400">At wholesale rates</div></div>
        <div className="stat-card"><div className="stat-label">Low Stock</div><div className="stat-value text-amber-700">{stats.low}</div><div className="mt-1 text-[11px] text-ink-400">At or below configured level</div></div>
        <div className="stat-card"><div className="stat-label">Out of Stock</div><div className="stat-value text-red-700">{stats.out}</div><div className="mt-1 text-[11px] text-ink-400">Zero or negative stock</div></div>
      </div>

      {tab === "stock" ? (
        <>
          <div className="card mb-3 p-3">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
              <div className="relative md:col-span-3">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                <input className="input pl-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search product, article, SKU, size or colour" />
              </div>
              <select className="select" value={stockFilter} onChange={(e) => setStockFilter(e.target.value)}>
                <option value="all">All variants</option>
                <option value="low">Low stock</option>
                <option value="out">Zero stock</option>
                <option value="negative">Negative stock</option>
              </select>
            </div>
          </div>

          <section className="card">
            {filtered.length === 0 ? (
              <EmptyState icon={<PackageSearch className="h-5 w-5" />} title="No variants match" description="Adjust the filters or add products with size/colour variants." />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Variant</th>
                      <th>SKU</th>
                      <th className="text-right">Stock</th>
                      <th className="text-right">Low level</th>
                      <th className="text-right">Wholesale</th>
                      <th className="text-right">Stock value</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((variant) => {
                      const stock = num(variant.stock_quantity);
                      const threshold = num(variant.low_stock_level ?? defaultThreshold);
                      const value = stock * num(variant.wholesale_rate);
                      return (
                        <tr key={variant.id}>
                          <td className="max-w-[230px]">
                            <div className="truncate font-medium text-ink-800">{variant.name}</div>
                            <div className="text-[10.5px] text-ink-400">{variant.article_number}</div>
                          </td>
                          <td className="whitespace-nowrap text-[12px]">Size {variant.size || "-"} · {variant.colour || "-"}</td>
                          <td className="text-[11.5px] text-ink-500">{variant.sku || "-"}</td>
                          <td className={`text-right font-bold ${stock <= 0 ? "text-red-700" : stock <= threshold ? "text-amber-700" : "text-ink-900"}`}>{stock.toLocaleString("en-IN")}</td>
                          <td className="text-right text-[11.5px] text-ink-500">{threshold}</td>
                          <td className="text-right">{inr(variant.wholesale_rate, 0)}</td>
                          <td className="text-right">{inr(value, 0)}</td>
                          <td><Badge tone={!variant.active ? "neutral" : stock <= 0 ? "danger" : stock <= threshold ? "warning" : "success"}>{!variant.active ? "Inactive" : stock <= 0 ? "Out" : stock <= threshold ? "Low" : "In stock"}</Badge></td>
                          <td className="text-right">
                            {isAdmin ? (
                              <button className="btn-outline btn-xs" onClick={() => openAdjust(variant)}><SlidersHorizontal className="h-3 w-3" /> Adjust</button>
                            ) : (
                              <span className="text-[10.5px] text-ink-400">Admin only</span>
                            )}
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
            <h2 className="card-title">Stock movement ledger</h2>
            <Badge tone="neutral">{movements.length} recent entries</Badge>
          </div>
          {movements.length === 0 ? (
            <EmptyState icon={<History className="h-5 w-5" />} title="No stock movements" description="Opening stock, sales, cancellations and manual adjustments appear here." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Product</th>
                    <th>Type</th>
                    <th className="text-right">Quantity</th>
                    <th className="text-right">Balance</th>
                    <th>Reference / notes</th>
                    <th>By</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((row) => {
                    const qty = num(row.quantity);
                    return (
                      <tr key={row.id}>
                        <td className="whitespace-nowrap text-[11.5px]">{new Date(row.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td>
                        <td className="max-w-[230px]">
                          <div className="truncate font-medium text-ink-800">{row.name}</div>
                          <div className="text-[10.5px] text-ink-400">{row.article_number} · {row.size} / {row.colour}</div>
                        </td>
                        <td><MovementBadge type={row.movement_type} /></td>
                        <td className={`text-right font-semibold ${qty < 0 ? "text-red-700" : "text-emerald-700"}`}>{qty > 0 ? "+" : ""}{qty.toLocaleString("en-IN")}</td>
                        <td className="text-right">{row.balance_after === null ? "-" : num(row.balance_after).toLocaleString("en-IN")}</td>
                        <td className="max-w-[260px]">
                          <div className="truncate text-[11.5px] text-ink-600">{row.notes || row.reference_type || "-"}</div>
                        </td>
                        <td className="max-w-[110px] truncate text-[11px] text-ink-500">{row.created_by_name ?? "System"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Adjust stock"
        subtitle={selected ? `${selected.name} · ${selected.article_number} · Size ${selected.size || "-"} / ${selected.colour || "-"}` : ""}
        size="sm"
        footer={<><button className="btn-outline btn-sm" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary btn-sm" onClick={saveAdjustment} disabled={busy}>{busy ? <Spinner /> : <ArrowDownUp className="h-3.5 w-3.5" />} Save adjustment</button></>}
      >
        <div className="space-y-3 p-4">
          <div className="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-[12px] text-ink-600">
            Current stock: <strong className="text-ink-900">{selected ? num(selected.stock_quantity).toLocaleString("en-IN") : 0}</strong> {selected?.unit || "pairs"}
          </div>
          <div>
            <label className="label">Quantity change *</label>
            <input type="number" step="1" className="input" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder="e.g. 24 to add, -3 to reduce" />
            <p className="mt-1 text-[10.5px] text-ink-400">Use a negative number to reduce stock. Zero is not allowed.</p>
          </div>
          <div>
            <label className="label">Movement type</label>
            <select className="select" value={form.movementType} onChange={(e) => setForm({ ...form, movementType: e.target.value })}>
              <option value="adjustment">Adjustment</option>
              <option value="purchase">Purchase / stock in</option>
              <option value="return">Customer return</option>
            </select>
          </div>
          <div>
            <label className="label">Notes</label>
            <input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Reason or supplier reference" />
          </div>
        </div>
      </Modal>
    </div>
  );
}

function MovementBadge({ type }: { type: string }) {
  const tone = type === "sale" ? "danger" : type === "cancellation" || type === "return" || type === "purchase" ? "success" : "info";
  return <Badge tone={tone}>{type.charAt(0).toUpperCase() + type.slice(1)}</Badge>;
}
