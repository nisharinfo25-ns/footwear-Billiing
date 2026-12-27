import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/db";
import { apiSession, handleApiError } from "@/lib/api";
import { escapeLike } from "@/lib/validation";
import { parseFootwearSizeRange } from "@/lib/size-range";
import type { ProductSearchRow } from "@/lib/types";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function sortSizes(sizes: string[]) {
  return [...sizes].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function buildSeriesFromItems(
  items: ProductSearchRow[],
  registeredSeries: Array<{
    product_id: string;
    article_number: string;
    product_name: string;
    colour: string | null;
    size_series: string;
    sizes: string[] | null;
    selling_price: string | number | null;
    mrp: string | number | null;
  }>,
  productSizeRanges: Map<string, string>,
) {
  const seriesMap = new Map<string, any>();

  const expandSizes = (seriesLabel: string, explicitSizes: string[] | null | undefined, matchingVars: ProductSearchRow[]) => {
    const parsedFromLabel = parseFootwearSizeRange(seriesLabel || "").sizes;
    const explicit = Array.isArray(explicitSizes) ? explicitSizes.map(String).filter(Boolean) : [];
    const varSizes = matchingVars.map((v) => v.size).filter(Boolean);
    // If seriesLabel is a range like "8*10", its inclusive expansion is authoritative
    if (parsedFromLabel.length > 1) {
      return sortSizes(Array.from(new Set(parsedFromLabel)));
    }
    const base = explicit.length > 0 ? explicit : parsedFromLabel.length > 0 ? parsedFromLabel : varSizes;
    return sortSizes(Array.from(new Set(base)));
  };

  for (const s of registeredSeries) {
    const colourNorm = (s.colour || "").trim().toLowerCase();
    const key = `${s.product_id}-${colourNorm}-${(s.size_series || "").trim().toLowerCase()}`;
    const matchingVars = items.filter((v: any) => {
      if (v.product_id !== s.product_id || (v.colour || "").trim().toLowerCase() !== colourNorm) return false;
      const vSeries = (v.size_series || "").trim().toLowerCase();
      const sSeries = (s.size_series || "").trim().toLowerCase();
      if (v.series_id && (s as any).id) return v.series_id === (s as any).id;
      if (vSeries) return vSeries === sSeries;
      return true;
    });
    const sizeList = expandSizes(s.size_series, s.sizes, matchingVars);

    const seriesPrice = Number(s.selling_price ?? 0);
    const varWithPrice = matchingVars.find((v) => Number(v.wholesale_rate ?? 0) > 0);
    const effectivePrice = seriesPrice > 0 ? seriesPrice : Number(varWithPrice?.wholesale_rate ?? 0);
    const seriesMrp = Number(s.mrp ?? 0);
    const varWithMrp = matchingVars.find((v) => Number(v.mrp ?? 0) > 0);
    const effectiveMrp = seriesMrp > 0 ? seriesMrp : Number(varWithMrp?.mrp ?? 0);
    const effectiveHsn = matchingVars.find((v) => v.hsn_code)?.hsn_code || "6402";

    seriesMap.set(key, {
      key,
      series_id: (s as any).id ?? null,
      product_id: s.product_id,
      article_number: s.article_number,
      name: s.product_name,
      colour: s.colour || "",
      size_series: s.size_series,
      hsn_code: effectiveHsn,
      selling_price: String(effectivePrice),
      mrp: String(effectiveMrp),
      sizes: sizeList.map((sz) => {
        const mv = matchingVars.find((v) => v.size.trim().toLowerCase() === sz.trim().toLowerCase());
        return {
          size: sz,
          variant_id: mv?.variant_id ?? null,
          stock_quantity: Number(mv?.stock_quantity ?? 0),
        };
      }),
    });
  }

  for (const v of items as Array<ProductSearchRow & { size_series?: string }>) {
    const colourNorm = (v.colour || "").trim().toLowerCase();
    const seriesNorm = (v.size_series || "").trim().toLowerCase();
    const hasRegistered = Array.from(seriesMap.values()).some((sr) => {
      if (sr.product_id !== v.product_id || (sr.colour || "").trim().toLowerCase() !== colourNorm) return false;
      if (!seriesNorm) return true;
      return (sr.size_series || "").trim().toLowerCase() === seriesNorm;
    });
    if (!hasRegistered) {
      const existingRange = seriesNorm ? v.size_series || "" : productSizeRanges.get(v.product_id) || "";
      const fallbackKey = `${v.product_id}-${colourNorm}-${(existingRange || "default").trim().toLowerCase()}`;
      const cur = seriesMap.get(fallbackKey) ?? {
        key: fallbackKey,
        series_id: (v as any).series_id ?? null,
        product_id: v.product_id,
        article_number: v.article_number,
        name: v.name,
        colour: v.colour || "",
        size_series: existingRange || v.size || "STD",
        hsn_code: v.hsn_code || "6402",
        selling_price: String(Number(v.wholesale_rate ?? 0)),
        mrp: String(Number(v.mrp ?? 0)),
        sizes: [],
      };
      if (Number(cur.selling_price) <= 0 && Number(v.wholesale_rate ?? 0) > 0) {
        cur.selling_price = String(Number(v.wholesale_rate));
      }
      if (Number(cur.mrp) <= 0 && Number(v.mrp ?? 0) > 0) {
        cur.mrp = String(Number(v.mrp));
      }
      if (!cur.sizes.some((x: any) => x.size.toLowerCase() === v.size.toLowerCase())) {
        cur.sizes.push({ size: v.size, variant_id: v.variant_id, stock_quantity: Number(v.stock_quantity ?? 0) });
      }
      seriesMap.set(fallbackKey, cur);
    }
  }

  return Array.from(seriesMap.values()).map((sr) => {
    const matchingVars = items.filter((v: any) => {
      if (v.product_id !== sr.product_id || (v.colour || "").trim().toLowerCase() !== (sr.colour || "").trim().toLowerCase()) {
        return false;
      }
      if (sr.series_id && v.series_id) return v.series_id === sr.series_id;
      const vSeries = (v.size_series || "").trim().toLowerCase();
      const sSeries = (sr.size_series || "").trim().toLowerCase();
      if (vSeries && sSeries) return vSeries === sSeries;
      return true;
    });
    const parsed = parseFootwearSizeRange(sr.size_series || "").sizes;
    if (parsed.length > 1) {
      sr.sizes = parsed.map((sz) => {
        const existing = sr.sizes.find((x: any) => String(x.size).trim().toLowerCase() === sz.trim().toLowerCase());
        const mv = matchingVars.find((v) => v.size.trim().toLowerCase() === sz.trim().toLowerCase());
        return {
          size: sz,
          variant_id: existing?.variant_id ?? mv?.variant_id ?? null,
          stock_quantity: Number(existing?.stock_quantity ?? mv?.stock_quantity ?? 0),
        };
      });
    } else {
      sr.sizes.sort((a: any, b: any) => String(a.size).localeCompare(String(b.size), undefined, { numeric: true }));
    }
    if (sr.size_series === "STD" || (sr.sizes.length > 1 && !sr.size_series.includes("*"))) {
      const nums = sr.sizes
        .map((x: any) => Number(x.size))
        .filter((n: number) => Number.isFinite(n))
        .sort((a: number, b: number) => a - b);
      if (nums.length > 1 && nums[nums.length - 1] - nums[0] === nums.length - 1) {
        sr.size_series = `${nums[0]}*${nums[nums.length - 1]}`;
      }
    }
    return sr;
  });
}

export async function GET(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();

  try {
    if (isSupabaseConfigured()) {
      const supabase = await createSupabaseServerClient();
      const companyId = auth.session.companyId;
      const byVariant = new Map<string, ProductSearchRow>();
      const productSizeRanges = new Map<string, string>();

      const addVariant = (v: any, p: any) => {
        if (!v || !p || v.active === false || p.active === false) return;
        if (p.size_range) productSizeRanges.set(p.id, String(p.size_range));
        if (byVariant.has(v.id)) return;
        byVariant.set(v.id, {
          variant_id: v.id,
          product_id: p.id,
          series_id: v.series_id ?? null,
          size_series: v.size_series ?? "",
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
        } as any);
      };

      let series: any[] = [];
      const clean = q.replace(/[,%()]/g, " ").trim();

      if (!q) {
        const [prodRes, seriesRes] = await Promise.all([
          supabase
            .from("products")
            .select(
              `id, name, article_number, brand, category, size_range, hsn_code, mrp, wholesale_rate, gst_rate, unit, active,
               product_variants(id, series_id, size_series, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity, active)`,
            )
            .eq("company_id", companyId)
            .eq("active", true)
            .order("name", { ascending: true })
            .limit(300),
          supabase
            .from("product_size_series")
            .select("id, product_id, article_number, product_name, colour, size_series, sizes, purchase_rate, selling_price, mrp")
            .eq("company_id", companyId)
            .eq("active", true)
            .limit(500),
        ]);
        if (prodRes.error) throw new Error(prodRes.error.message);
        for (const p of prodRes.data ?? []) {
          for (const v of (p as any).product_variants ?? []) addVariant(v, p);
        }
        if (!seriesRes.error && Array.isArray(seriesRes.data)) {
          series = seriesRes.data;
        }
      } else if (clean) {
        const [prodRes, varRes, seriesRes] = await Promise.all([
          supabase
            .from("products")
            .select(
              `id, name, article_number, brand, category, size_range, hsn_code, mrp, wholesale_rate, gst_rate, unit, active,
               product_variants(id, series_id, size_series, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity, active)`,
            )
            .eq("company_id", companyId)
            .eq("active", true)
            .or(
              `name.ilike.%${clean}%,article_number.ilike.%${clean}%,brand.ilike.%${clean}%,category.ilike.%${clean}%,size_range.ilike.%${clean}%`,
            )
            .limit(40),
          supabase
            .from("product_variants")
            .select(
              `id, product_id, series_id, size_series, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity, active,
               product:products!inner(id, name, article_number, brand, category, size_range, hsn_code, mrp, wholesale_rate, gst_rate, unit, active)`,
            )
            .eq("company_id", companyId)
            .eq("active", true)
            .or(`sku.ilike.%${clean}%,size.ilike.%${clean}%,colour.ilike.%${clean}%`)
            .limit(40),
          supabase
            .from("product_size_series")
            .select("id, product_id, article_number, product_name, colour, size_series, sizes, purchase_rate, selling_price, mrp")
            .eq("company_id", companyId)
            .eq("active", true)
            .or(`article_number.ilike.%${clean}%,product_name.ilike.%${clean}%,size_series.ilike.%${clean}%,colour.ilike.%${clean}%`)
            .limit(150),
        ]);
        if (prodRes.error) throw new Error(prodRes.error.message);
        if (varRes.error) throw new Error(varRes.error.message);
        for (const p of prodRes.data ?? []) {
          for (const v of (p as any).product_variants ?? []) addVariant(v, p);
        }
        for (const v of varRes.data ?? []) addVariant(v, (v as any).product);
        if (!seriesRes.error && Array.isArray(seriesRes.data)) {
          series = seriesRes.data;
        }

        // Ensure ALL variants for any matched series or variant-matched products are loaded
        const neededProductIds = Array.from(
          new Set([
            ...series.map((s) => s.product_id),
            ...Array.from(byVariant.values()).map((v) => v.product_id),
          ]),
        ).filter(Boolean);
        if (neededProductIds.length > 0) {
          const { data: allVars } = await supabase
            .from("product_variants")
            .select(
              `id, product_id, series_id, size_series, size, colour, sku, mrp, wholesale_rate, gst_rate, stock_quantity, active,
               product:products!inner(id, name, article_number, brand, category, size_range, hsn_code, mrp, wholesale_rate, gst_rate, unit, active)`,
            )
            .eq("company_id", companyId)
            .eq("active", true)
            .in("product_id", neededProductIds);
          for (const v of allVars ?? []) addVariant(v, (v as any).product);

          // Always load ALL registered size series for matched products and merge by id
          const { data: extraSeries } = await supabase
            .from("product_size_series")
            .select("id, product_id, article_number, product_name, colour, size_series, sizes, purchase_rate, selling_price, mrp")
            .eq("company_id", companyId)
            .eq("active", true)
            .in("product_id", neededProductIds);
          if (Array.isArray(extraSeries) && extraSeries.length > 0) {
            const byId = new Map<string, any>();
            for (const s of [...series, ...extraSeries]) {
              byId.set(s.id, s);
            }
            series = Array.from(byId.values());
          }
        }
      }

      const items = Array.from(byVariant.values())
        .sort((a, b) => a.name.localeCompare(b.name) || a.size.localeCompare(b.size, undefined, { numeric: true }));

      const seriesList = buildSeriesFromItems(items, series, productSizeRanges);

      return NextResponse.json(
        {
          items: items.slice(0, q ? 120 : 300),
          series: seriesList,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } },
      );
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
        limit 120`,
      [auth.session.companyId, q, pattern],
    );
    let seriesRows: any[] = [];
    try {
      seriesRows = await query<any>(
        `select product_id, article_number, product_name, colour, size_series, sizes, selling_price, mrp
           from product_size_series
          where company_id=$1 and active=true
            and ($2 = '' or article_number ilike $3 or product_name ilike $3 or size_series ilike $3 or colour ilike $3)
          limit 80`,
        [auth.session.companyId, q, pattern],
      );
    } catch {
      seriesRows = [];
    }
    const seriesList = buildSeriesFromItems(rows, seriesRows, new Map());
    return NextResponse.json({ items: rows, series: seriesList });
  } catch (err) {
    return handleApiError(err);
  }
}
