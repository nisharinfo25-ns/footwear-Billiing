import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/db";
import { apiSession, handleApiError, readJson, zodError } from "@/lib/api";
import { customerInputSchema } from "@/lib/schemas";
import { saveCustomer } from "@/lib/services/customers";
import { escapeLike } from "@/lib/validation";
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
        .from("customers")
        .select("id, name, gstin, phone, email, billing_address, shipping_address, state, state_code, pin_code")
        .eq("company_id", auth.session.companyId)
        .eq("active", true)
        .order("name", { ascending: true })
        .limit(30);

      if (q) {
        const clean = q.replace(/[,%()]/g, " ").trim();
        if (clean) {
          req = req.or(`name.ilike.%${clean}%,phone.ilike.%${clean}%,gstin.ilike.%${clean}%`);
        }
      }

      const { data, error } = await req;
      if (error) throw new Error(error.message);
      return NextResponse.json({ items: data ?? [] });
    }

    const pattern = `%${escapeLike(q)}%`;
    const rows = await query(
      `select id, name, gstin, phone, email, billing_address, shipping_address, state, state_code, pin_code
         from customers
        where company_id=$1 and active=true
          and ($2 = '' or name ilike $3 or coalesce(phone,'') ilike $3 or coalesce(gstin,'') ilike $3)
        order by name asc limit 30`,
      [auth.session.companyId, q, pattern],
    );
    return NextResponse.json({ items: rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const raw = await readJson(request);
  const parsed = customerInputSchema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);
  try {
    return NextResponse.json(await saveCustomer(auth.session, parsed.data));
  } catch (err) {
    return handleApiError(err);
  }
}
