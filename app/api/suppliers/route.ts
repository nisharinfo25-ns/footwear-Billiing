import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson } from "@/lib/api";
import { saveSupplier } from "@/lib/services/suppliers";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();

  try {
    const supabase = await createSupabaseServerClient();
    let req = supabase
      .from("suppliers")
      .select("id, name, supplier_code, gstin, pan, contact_person, phone, email, address, state, state_code, opening_balance, payment_terms, bank_name, bank_account_no, ifsc_code, notes, active")
      .eq("company_id", auth.session.companyId)
      .order("name", { ascending: true })
      .limit(100);
    if (q) {
      const clean = q.replace(/[,%()]/g, " ").trim();
      if (clean) req = req.or(`name.ilike.%${clean}%,phone.ilike.%${clean}%,gstin.ilike.%${clean}%`);
    }
    const { data, error } = await req;
    if (error) throw new Error(error.message);
    return NextResponse.json({ items: data ?? [] });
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
    return NextResponse.json(await saveSupplier(auth.session, raw));
  } catch (err) {
    return handleApiError(err);
  }
}
