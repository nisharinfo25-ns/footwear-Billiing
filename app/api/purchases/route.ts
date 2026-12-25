import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson } from "@/lib/api";
import { savePurchase } from "@/lib/services/purchases";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const id = request.nextUrl.searchParams.get("id");
  try {
    const supabase = await createSupabaseServerClient();
    if (id) {
      const [{ data: purchase }, { data: items }] = await Promise.all([
        supabase.from("purchases").select("*").eq("id", id).eq("company_id", auth.session.companyId).maybeSingle(),
        supabase.from("purchase_items").select("*").eq("purchase_id", id).eq("company_id", auth.session.companyId).order("line_no", { ascending: true }),
      ]);
      if (!purchase) return NextResponse.json({ error: "Purchase not found." }, { status: 404 });
      return NextResponse.json({ ...purchase, items: items ?? [] });
    }
    const { data, error } = await supabase
      .from("purchases")
      .select("*")
      .eq("company_id", auth.session.companyId)
      .order("purchase_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return NextResponse.json(
      { items: data ?? [] },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const raw = (await readJson(request)) as any;
  if (!raw || typeof raw !== "object") {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }
  try {
    return NextResponse.json(await savePurchase(auth.session, raw));
  } catch (err) {
    return handleApiError(err);
  }
}
