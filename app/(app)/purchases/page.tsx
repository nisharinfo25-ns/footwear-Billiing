import { getSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PurchasesManager, type PurchaseRow, type SupplierOption } from "@/components/purchases/purchases-manager";
import type { ProductSearchRow } from "@/lib/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Purchases" };

export default async function PurchasesPage() {
  const session = await getSession();
  if (!session) return null;

  const supabase = await createSupabaseServerClient();
  const [purRes, supRes, varRes] = await Promise.all([
    supabase
      .from("purchases")
      .select("id, purchase_number, purchase_date, supplier_id, supplier_name, supplier_gstin, supplier_invoice_no, supplier_invoice_date, supply_type, total_pairs, subtotal, discount_total, taxable_total, cgst_total, sgst_total, igst_total, gst_total, round_off, grand_total, paid_amount, balance_due, payment_mode, payment_status, status, remarks, created_at")
      .eq("company_id", session.companyId)
      .order("purchase_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("suppliers")
      .select("id, name, gstin, state_code")
      .eq("company_id", session.companyId)
      .eq("active", true)
      .order("name", { ascending: true })
      .limit(200),
    supabase
      .from("product_variants")
      .select(
        `id, product_id, size_series, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity, active,
         product:products!inner(id, name, article_number, brand, category, hsn_code, mrp, wholesale_rate, gst_rate, unit, active)`,
      )
      .eq("company_id", session.companyId)
      .eq("active", true)
      .eq("products.active", true)
      .limit(500),
  ]);

  if (purRes.error) {
    console.error("[PurchasesPage] Failed to load purchases:", purRes.error.message);
  }
  const purRows = purRes.data;
  const supRows = supRes.data;
  const varRows = varRes.data;

  const variants: ProductSearchRow[] = (varRows ?? []).map((v: any) => ({
    variant_id: v.id,
    product_id: v.product_id,
    size_series: v.size_series ?? "",
    name: v.product.name,
    article_number: v.product.article_number,
    brand: v.product.brand,
    category: v.product.category,
    size: v.size ?? "",
    colour: v.colour ?? "",
    sku: v.sku,
    hsn_code: v.product.hsn_code,
    mrp: String(v.mrp ?? v.product.mrp ?? 0),
    wholesale_rate: String(v.wholesale_rate ?? v.product.wholesale_rate ?? 0),
    gst_rate: String(v.gst_rate ?? v.product.gst_rate ?? 5),
    unit: v.product.unit ?? "pairs",
    stock_quantity: String(v.stock_quantity ?? 0),
  }));

  return (
    <PurchasesManager
      purchases={(purRows ?? []) as PurchaseRow[]}
      suppliers={(supRows ?? []) as SupplierOption[]}
      variants={variants}
      companyStateCode={session.settings.state_code}
      companyName={session.companyName}
      initialLoadError={purRes.error ? purRes.error.message : null}
    />
  );
}
