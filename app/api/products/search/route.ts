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
      const companyId = auth.session.companyId;
      const byVariant = new Map<string, ProductSearchRow>();

      const addVariant = (v: any, p: any) => {
        if (!v || !p || v.active === false || p.active === false) return;
        if (byVariant.has(v.id)) return;
        byVariant.set(v.id, {
          variant_id: v.id,
          product_id: p.id,
          name: p.name,
          article_number: p.article_number,
          brand: p.brand,
          category: p.category,
          size: v.size ?? "",
          colour: v.colour ?? "",
          sku: v.sku,
          hsn_code: p.hsn_code,
          mrp: String(v.mrp ?? p.mrp ?? 0),
          wholesale_rate: String(v.wholesale_rate ?? p.wholesale_rate ?? 0),
          gst_rate: String(v.gst_rate ?? p.gst_rate ?? 0),
          unit: p.unit ?? "pairs",
          stock_quantity: String(v.stock_quantity ?? 0),
        });
      };

      if (!q) {
        const { data, error } = await supabase
          .from("product_variants")
          .select(
            `id, product_id, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity, active,
             product:products!inner(id, name, article_number, brand, category, hsn_code, mrp, wholesale_rate, gst_rate, unit, active)`,
          )
          .eq("company_id", companyId)
          .eq("active", true)
          .limit(150);
        if (error) throw new Error(error.message);
        for (const v of data ?? []) addVariant(v, (v as any).product);
      } else {
        const clean = q.replace(/[,%()]/g, " ").trim();
        if (clean) {
          const [prodRes, varRes] = await Promise.all([
            supabase
              .from("products")
              .select(
                `id, name, article_number, brand, category, hsn_code, mrp, wholesale_rate, gst_rate, unit, active,
                 product_variants(id, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity, active)`,
              )
              .eq("company_id", companyId)
              .eq("active", true)
              .or(
                `name.ilike.%${clean}%,article_number.ilike.%${clean}%,brand.ilike.%${clean}%,category.ilike.%${clean}%`,
              )
              .limit(40),
            supabase
              .from("product_variants")
              .select(
                `id, product_id, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity, active,
                 product:products!inner(id, name, article_number, brand, category, hsn_code, mrp, wholesale_rate, gst_rate, unit, active)`,
              )
              .eq("company_id", companyId)
              .eq("active", true)
              .or(`sku.ilike.%${clean}%,size.ilike.%${clean}%,colour.ilike.%${clean}%`)
              .limit(40),
          ]);
          if (prodRes.error) throw new Error(prodRes.error.message);
          if (varRes.error) throw new Error(varRes.error.message);
          for (const p of prodRes.data ?? []) {
            for (const v of (p as any).product_variants ?? []) addVariant(v, p);
          }
          for (const v of varRes.data ?? []) addVariant(v, (v as any).product);
        }
      }

      const items = Array.from(byVariant.values())
        .sort((a, b) => a.name.localeCompare(b.name) || a.size.localeCompare(b.size, undefined, { numeric: true }))
        .slice(0, q ? 80 : 150);

      // Fetch registered size series (graceful fallback if V6 table not yet applied)
      let series: any[] = [];
      try {
        let sReq = supabase
          .from("product_size_series")
          .select("id, product_id, article_number, product_name, colour, size_series, sizes, purchase_rate, selling_price, mrp")
          .eq("company_id", companyId)
          .eq("active", true)
          .limit(q ? 40 : 120);
        if (q) {
          const clean = q.replace(/[,%()]/g, " ").trim();
          if (clean) {
            sReq = sReq.or(`article_number.ilike.%${clean}%,product_name.ilike.%${clean}%,size_series.ilike.%${clean}%,colour.ilike.%${clean}%`);
          }
        }
        const { data: sData } = await sReq;
        if (Array.isArray(sData)) series = sData;
      } catch {
        series = [];
      }

      // Fallback / merge series from product variants so existing products always appear series-wise
      const seriesMap = new Map<string, any>();
      for (const s of series) {
        const key = `${s.product_id}-${(s.colour || "").toLowerCase()}-${(s.size_series || "").toLowerCase()}`;
        const matchingVars = items.filter(
          (v) => v.product_id === s.product_id && (v.colour || "").toLowerCase() === (s.colour || "").toLowerCase(),
        );
        const sizeList: string[] = Array.isArray(s.sizes) && s.sizes.length > 0 ? s.sizes : matchingVars.map((v) => v.size);
        seriesMap.set(key, {
          key,
          product_id: s.product_id,
          article_number: s.article_number,
          name: s.product_name,
          colour: s.colour || "",
          size_series: s.size_series,
          selling_price: String(s.selling_price || matchingVars[0]?.wholesale_rate || 0),
          mrp: String(s.mrp || matchingVars[0]?.mrp || 0),
          sizes: sizeList.map((sz) => {
            const mv = matchingVars.find((v) => v.size.toLowerCase() === String(sz).toLowerCase());
            return {
              size: String(sz),
              variant_id: mv?.variant_id ?? null,
              stock_quantity: Number(mv?.stock_quantity ?? 0),
            };
          }),
        });
      }

      for (const v of items) {
        const hasRegistered = Array.from(seriesMap.values()).some(
          (sr) => sr.product_id === v.product_id && (sr.colour || "").toLowerCase() === (v.colour || "").toLowerCase(),
        );
        if (!hasRegistered) {
          const fallbackKey = `${v.product_id}-${(v.colour || "").toLowerCase()}-default`;
          const cur = seriesMap.get(fallbackKey) ?? {
            key: fallbackKey,
            product_id: v.product_id,
            article_number: v.article_number,
            name: v.name,
            colour: v.colour || "",
            size_series: v.size || "STD",
            selling_price: String(v.wholesale_rate ?? 0),
            mrp: String(v.mrp ?? 0),
            sizes: [],
          };
          if (!cur.sizes.some((x: any) => x.size === v.size)) {
            cur.sizes.push({ size: v.size, variant_id: v.variant_id, stock_quantity: Number(v.stock_quantity ?? 0) });
          }
          seriesMap.set(fallbackKey, cur);
        }
      }

      const seriesList = Array.from(seriesMap.values()).map((sr) => {
        if (sr.size_series === "STD" || (sr.sizes.length > 1 && !sr.size_series.includes("*"))) {
          const nums = sr.sizes.map((x: any) => Number(x.size)).filter((n: number) => Number.isFinite(n)).sort((a: number, b: number) => a - b);
          if (nums.length > 1 && nums[nums.length - 1] - nums[0] === nums.length - 1) {
            sr.size_series = `${nums[0]}*${nums[nums.length - 1]}`;
          }
        }
        return sr;
      });

      return NextResponse.json({ items, series: seriesList });
    }

    const pattern = `%${escapeLike(q)}%`;
    const rows = await query<ProductSearchRow>(
      `select v.id as variant_id, p.id as product_id, p.name, p.article_number, p.brand, p.category,
              v.size, v.colour, v.sku, p.hsn_code,
              coalesce(v.mrp, p.mrp) as mrp,
              coalesce(v.wholesale_rate, p.wholesale_rate) as wholesale_rate,
              coalesce(v.gst_rate, p.gst_rate) as gst_rate,
              p.unit, v.stock_quantity
         from product_variants v
         join products p on p.id = v.product_id
        where v.company_id=$1 and v.active=true and p.active=true
          and ($2 = '' or p.name ilike $3 or p.article_number ilike $3 or coalesce(p.brand,'') ilike $3
               or coalesce(p.category,'') ilike $3 or coalesce(v.sku,'') ilike $3 or v.size ilike $3 or v.colour ilike $3)
        order by p.name asc, (v.size ~ '^[0-9]+$') desc, v.size asc
        limit 40`,
      [auth.session.companyId, q, pattern],
    );
    return NextResponse.json({ items: rows });
  } catch (err) {
    return handleApiError(err);
  }
}
