import { getSession } from "@/lib/auth/session";
import { query } from "@/lib/db";
import {
  InventoryManager,
  type InventoryVariant,
  type MovementRow,
} from "@/components/inventory/inventory-manager";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inventory" };

type VariantDb = InventoryVariant;

type MovementDb = MovementRow;

export default async function InventoryPage() {
  const session = await getSession();
  if (!session) return null;
  const companyId = session.companyId;

  let variants: VariantDb[] = [];
  let movements: MovementDb[] = [];
  let stockEntries: any[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const [varRes, movRes, entryRes] = await Promise.all([
      supabase
        .from("product_variants")
        .select(
          "id, product_id, series_id, size_series, size, colour, sku, purchase_rate, wholesale_rate, stock_quantity, low_stock_level, active, updated_at, product:products!inner(name, article_number, brand, category, size_range, hsn_code, purchase_rate, unit, wholesale_rate)",
        )
        .eq("company_id", companyId)
        .limit(800),
      supabase
        .from("stock_movements")
        .select(
          "id, movement_type, quantity, previous_stock, balance_after, notes, reference_type, reference_number, created_at, creator:profiles!stock_movements_created_by_fkey(full_name), variant:product_variants!inner(size, colour, product:products!inner(article_number, name))",
        )
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(100),
      (async () => {
        try {
          return await supabase
            .from("stock_entries")
            .select("id, entry_number, entry_date, reason, remarks, status, total_pairs, total_value, created_at, items:stock_entry_items(id, article_number, product_name, colour, size, quantity, purchase_rate, sales_rate, mrp)")
            .eq("company_id", companyId)
            .order("entry_date", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(50);
        } catch {
          return { data: [] };
        }
      })(),
    ]);
    stockEntries = (entryRes as any)?.data ?? [];

    variants = (varRes.data ?? [])
      .map((v: any) => ({
        id: v.id,
        product_id: v.product_id,
        series_id: v.series_id ?? null,
        size_series: v.size_series ?? "",
        hsn_code: v.product.hsn_code ?? "",
        name: v.product.name,
        article_number: v.product.article_number,
        brand: v.product.brand,
        category: v.product.category,
        size_range: v.product.size_range,
        size: v.size,
        colour: v.colour,
        sku: v.sku,
        unit: v.product.unit,
        purchase_rate: String(v.purchase_rate ?? v.product.purchase_rate ?? 0),
        wholesale_rate: String(v.wholesale_rate ?? v.product.wholesale_rate),
        stock_quantity: String(v.stock_quantity),
        low_stock_level: v.low_stock_level === null ? null : String(v.low_stock_level),
        active: v.active,
        updated_at: v.updated_at,
      }))
      .sort(
        (a: any, b: any) =>
          a.name.localeCompare(b.name) ||
          a.article_number.localeCompare(b.article_number) ||
          a.size.localeCompare(b.size, undefined, { numeric: true }),
      );

    movements = (movRes.data ?? []).map((m: any) => ({
      id: m.id,
      movement_type: m.movement_type,
      quantity: String(m.quantity),
      previous_stock: m.previous_stock === null || m.previous_stock === undefined ? null : String(m.previous_stock),
      balance_after: m.balance_after === null ? null : String(m.balance_after),
      notes: m.notes,
      reference_type: m.reference_type,
      reference_number: m.reference_number ?? null,
      created_at: m.created_at,
      created_by_name: m.creator?.full_name ?? null,
      article_number: m.variant?.product?.article_number ?? "",
      name: m.variant?.product?.name ?? "",
      size: m.variant?.size ?? "",
      colour: m.variant?.colour ?? "",
    }));
  } else {
    [variants, movements] = await Promise.all([
      query<VariantDb>(
        `select v.id, v.product_id, p.name, p.article_number, v.size, v.colour, v.sku,
                p.unit, v.wholesale_rate, v.stock_quantity, v.low_stock_level, v.active
           from product_variants v
           join products p on p.id = v.product_id
          where v.company_id = $1
          order by p.name asc, p.article_number asc,
                   (v.size ~ '^[0-9]+$') desc, v.size asc, v.colour asc`,
        [companyId],
      ),
      query<MovementDb>(
        `select m.id, m.movement_type, m.quantity, m.balance_after, m.notes, m.reference_type,
                m.created_at, pr.full_name as created_by_name,
                p.article_number, p.name, v.size, v.colour
           from stock_movements m
           join product_variants v on v.id = m.variant_id
           join products p on p.id = v.product_id
           left join profiles pr on pr.id = m.created_by
          where m.company_id = $1
          order by m.created_at desc
          limit 150`,
        [companyId],
      ),
    ]);
  }

  return (
    <InventoryManager
      variants={variants}
      movements={movements}
      stockEntries={stockEntries}
      isAdmin={session.user.role === "admin"}
      defaultThreshold={Number(session.settings.low_stock_threshold ?? 6) || 6}
    />
  );
}
