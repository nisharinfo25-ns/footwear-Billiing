import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson } from "@/lib/api";
import { ServiceError } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;

  const id = request.nextUrl.searchParams.get("id");
  try {
    const supabase = await createSupabaseServerClient();
    if (id) {
      const { data, error } = await supabase
        .from("stock_entries")
        .select("*, items:stock_entry_items(*)")
        .eq("id", id)
        .eq("company_id", auth.session.companyId)
        .maybeSingle();
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      if (!data) return NextResponse.json({ error: "Stock entry not found." }, { status: 404 });
      return NextResponse.json(data);
    }

    const { data, error } = await supabase
      .from("stock_entries")
      .select("*, items:stock_entry_items(id, article_number, product_name, colour, size, quantity, purchase_rate, sales_rate, mrp)")
      .eq("company_id", auth.session.companyId)
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(150);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ rows: data ?? [] });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;

  const raw = (await readJson(request)) as any;
  if (!raw || !Array.isArray(raw.items) || raw.items.length === 0) {
    return NextResponse.json({ error: "Add at least one product line to save stock." }, { status: 400 });
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("rpc_save_manual_stock_entry", {
      p_payload: {
        idempotencyKey: raw.idempotencyKey || null,
        entryDate: raw.entryDate || new Date().toISOString().slice(0, 10),
        reason: raw.reason || "existing_physical",
        remarks: raw.remarks || "",
        updateMasterPrices: Boolean(raw.updateMasterPrices),
        items: raw.items.map((it: any) => ({
          productId: it.productId || null,
          variantId: it.variantId || null,
          articleNumber: it.articleNumber || "",
          productName: it.productName || "",
          brand: it.brand || "",
          category: it.category || "",
          colour: it.colour || "",
          size: it.size || "",
          sizeSeries: it.sizeSeries || it.size || "",
          seriesSizes: Array.isArray(it.seriesSizes) ? it.seriesSizes : it.size ? [it.size] : [],
          quantity: Number(it.quantity || 0),
          purchaseRate: Number(it.purchaseRate || 0),
          salesRate: Number(it.salesRate || 0),
          mrp: Number(it.mrp || 0),
        })),
      },
    });
    if (error) throw new ServiceError(error.message, 400);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
