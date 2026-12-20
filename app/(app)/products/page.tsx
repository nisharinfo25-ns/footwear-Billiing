import { getSession } from "@/lib/auth/session";
import { query } from "@/lib/db";
import { ProductsManager, type HsnRow, type ProductRow, type VariantRow } from "@/components/products/products-manager";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Products" };

type ProductDb = Omit<ProductRow, "variants" | "total_stock">;
type VariantDb = VariantRow & { product_id: string };

export default async function ProductsPage() {
  const session = await getSession();
  if (!session) return null;
  const companyId = session.companyId;

  let products: ProductDb[] = [];
  let variants: VariantDb[] = [];
  let hsnRates: HsnRow[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const [prodRes, varRes, hsnRes] = await Promise.all([
      supabase
        .from("products")
        .select("id, name, article_number, brand, category, size_range, colour, hsn_code, mrp, purchase_rate, wholesale_rate, gst_rate, unit, low_stock_level, notes, active")
        .eq("company_id", companyId)
        .order("name", { ascending: true })
        .order("article_number", { ascending: true })
        .limit(2000),
      supabase
        .from("product_variants")
        .select("id, product_id, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity, opening_stock, low_stock_level, active")
        .eq("company_id", companyId)
        .limit(5000),
      supabase
        .from("hsn_tax_rates")
        .select("id, hsn_code, chapter, description, gst_rate, effective_from, effective_to, value_from, value_to, notes, active")
        .eq("company_id", companyId)
        .order("hsn_code", { ascending: true })
        .order("value_from", { ascending: true, nullsFirst: true }),
    ]);
    products = (prodRes.data ?? []) as ProductDb[];
    variants = ((varRes.data ?? []) as VariantDb[]).sort(
      (a, b) => a.size.localeCompare(b.size, undefined, { numeric: true }) || a.colour.localeCompare(b.colour),
    );
    hsnRates = (hsnRes.data ?? []) as HsnRow[];
  } else {
    [products, variants, hsnRates] = await Promise.all([
      query<ProductDb>(
        `select id, name, article_number, brand, category, size_range, colour, hsn_code,
                mrp, purchase_rate, wholesale_rate, gst_rate, unit, low_stock_level, notes, active
           from products where company_id=$1 order by name asc, article_number asc`,
        [companyId],
      ),
      query<VariantDb>(
        `select v.id, v.product_id, v.size, v.colour, v.sku, v.mrp, v.wholesale_rate, v.gst_rate,
                v.stock_quantity, v.opening_stock, v.low_stock_level, v.active
           from product_variants v
           join products p on p.id=v.product_id
          where v.company_id=$1 order by (v.size ~ '^[0-9]+$') desc, v.size asc, v.colour asc`,
        [companyId],
      ),
      query<HsnRow>(
        `select id, hsn_code, chapter, description, gst_rate, effective_from, effective_to,
                value_from, value_to, notes, active
           from hsn_tax_rates where company_id=$1 order by hsn_code asc, value_from asc nulls first`,
        [companyId],
      ),
    ]);
  }

  const variantsByProduct = new Map<string, VariantRow[]>();
  for (const variant of variants) {
    const list = variantsByProduct.get(variant.product_id) ?? [];
    list.push(variant);
    variantsByProduct.set(variant.product_id, list);
  }

  const rows: ProductRow[] = products.map((product) => {
    const list = variantsByProduct.get(product.id) ?? [];
    const total = list.reduce((sum, variant) => sum + Number(variant.stock_quantity ?? 0), 0);
    return { ...product, variants: list, total_stock: total };
  });

  return (
    <ProductsManager
      products={rows}
      hsnRates={hsnRates}
      units={{ box: session.settings.units?.box, carton: session.settings.units?.carton }}
    />
  );
}
