import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/db";
import { apiSession, handleApiError } from "@/lib/api";
import { escapeLike } from "@/lib/validation";
import type { ProductSearchRow } from "@/lib/types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();

  try {
    if (isSupabaseConfigured()) {
      const supabase = await createSupabaseServerClient();
      let req = supabase
        .from("product_variants")
        .select(
          `id, product_id, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity,
           product:products!inner(id, name, article_number, brand, category, hsn_code, mrp, wholesale_rate, gst_rate, unit, active)`,
        )
        .eq("company_id", auth.session.companyId)
        .eq("active", true)
        .eq("products.active", true)
        .limit(q ? 60 : 120);

      if (q) {
        const clean = q.replace(/[,%()]/g, " ").trim();
        if (clean) {
          req = req.or(
            `sku.ilike.%${clean}%,size.ilike.%${clean}%,colour.ilike.%${clean}%,products.name.ilike.%${clean}%,products.article_number.ilike.%${clean}%,products.brand.ilike.%${clean}%,products.category.ilike.%${clean}%`,
          );
        }
      }

      const { data, error } = await req;
      if (error) throw new Error(error.message);

      const items: ProductSearchRow[] = (data ?? [])
        .map((v: any) => ({
          variant_id: v.id,
          product_id: v.product_id,
          name: v.product.name,
          article_number: v.product.article_number,
          brand: v.product.brand,
          category: v.product.category,
          size: v.size,
          colour: v.colour,
          sku: v.sku,
          hsn_code: v.product.hsn_code,
          mrp: String(v.mrp ?? v.product.mrp),
          wholesale_rate: String(v.wholesale_rate ?? v.product.wholesale_rate),
          gst_rate: String(v.gst_rate ?? v.product.gst_rate),
          unit: v.product.unit,
          stock_quantity: String(v.stock_quantity),
        }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.size.localeCompare(b.size, undefined, { numeric: true }))
        .slice(0, q ? 40 : 120);

      return NextResponse.json({ items });
    }

    const pattern = `%${escapeLike(q)}%`;
    const rows = await query<ProductSearchRow>(
      `select v.id as variant_id, p.id as product_id, p.name, p.article_number, p.brand,
              v.size, v.colour, v.sku, p.hsn_code,
              coalesce(v.mrp, p.mrp) as mrp,
              coalesce(v.wholesale_rate, p.wholesale_rate) as wholesale_rate,
              coalesce(v.gst_rate, p.gst_rate) as gst_rate,
              p.unit, v.stock_quantity
         from product_variants v
         join products p on p.id = v.product_id
        where v.company_id=$1 and v.active=true and p.active=true
          and ($2 = '' or p.name ilike $3 or p.article_number ilike $3 or coalesce(p.brand,'') ilike $3
               or coalesce(v.sku,'') ilike $3 or v.size ilike $3 or v.colour ilike $3)
        order by p.name asc, (v.size ~ '^[0-9]+$') desc, v.size asc
        limit 40`,
      [auth.session.companyId, q, pattern],
    );
    return NextResponse.json({ items: rows });
  } catch (err) {
    return handleApiError(err);
  }
}
